"use server";

import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { requireEditor, VIEWER_ERROR } from "@/lib/auth/session";
import { weeklyColumns } from "@/lib/data/weekly";
import type { WeeklyPatch, WeeklyRowDto } from "@/lib/weekly/fields";
import { logError, safely } from "@/lib/log";
import { anyWeeklyClosed, CLOSED_ERROR } from "@/lib/data/period";
import type { ActionResult } from "./grain";

const w = schema.weeklyEntries;
const g = schema.grainRecords;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();
const PatchSchema = z
  .object({
    intakeDate: isoDate,
    moisture: z.number().int().min(0).max(100).nullable(),
    plannedSellDate: isoDate,
    sellToOverride: z.string().trim().max(32).nullable(),
    remarkOverride: z.string().trim().max(100).nullable(),
  })
  .partial()
  .strict();

/** 讀一筆，順便帶出它那一期有沒有結案（一次查完） */
async function fetchRow(entryId: number): Promise<{ row: WeeklyRowDto; closed: boolean } | null> {
  const [found] = await getDb()
    .select({ ...weeklyColumns, closedAt: schema.periods.closedAt })
    .from(w)
    .innerJoin(g, eq(w.grainRecordId, g.id))
    .innerJoin(schema.periods, eq(g.periodId, schema.periods.id))
    .where(eq(w.id, entryId))
    .limit(1);
  if (!found) return null;
  const { closedAt, ...row } = found;
  return { row, closed: closedAt !== null };
}

export async function updateWeeklyEntry(entryId: number, input: WeeklyPatch): Promise<ActionResult<WeeklyRowDto>> {
  const patch = PatchSchema.safeParse(input);
  // 登入身分和原本的資料一起查，少等一趟
  const [user, found] = await Promise.all([requireEditor(), Number.isInteger(entryId) ? safely("fetchRow", fetchRow(entryId)) : null]);
  if (!user) return { ok: false, error: VIEWER_ERROR };
  if (!patch.success || !Number.isInteger(entryId)) return { ok: false, error: "資料格式不正確" };
  if (found === undefined) return { ok: false, error: "儲存失敗，請再試一次" };

  try {
    if (!found) return { ok: false, error: "找不到這筆資料，可能已被刪除" };
    if (found.closed) return { ok: false, error: CLOSED_ERROR };
    const before = found.row;
    const changes = Object.fromEntries(
      Object.entries(patch.data)
        .filter(([k, v]) => before[k as keyof WeeklyRowDto] !== v)
        .map(([k, v]) => [k, { from: before[k as keyof WeeklyRowDto], to: v }]),
    );
    if (!Object.keys(changes).length) return { ok: true, data: before };

    await getDb().transaction(async (tx) => {
      await tx.update(w).set({ ...patch.data, updatedBy: user.id }).where(eq(w.id, entryId));
      await tx.insert(schema.auditLogs).values({ userId: user.id, entity: "weekly_entry", entityId: entryId, action: "update", changes });
    });
    // 原本的資料加上這次寫進去的欄位，就是存好之後的樣子，不用再讀一次
    return { ok: true, data: { ...before, ...patch.data } };
  } catch (err) {
    logError("updateWeeklyEntry", err);
    return { ok: false, error: "儲存失敗，請再試一次" };
  }
}

const MoistureSchema = z
  .array(z.object({ entryId: z.number().int().positive(), moisture: z.number().int().min(0).max(100) }))
  .min(1)
  .max(2000);

/** 一次寫入多筆水分（隨機產生水分用） */
export async function setMoistures(
  items: { entryId: number; moisture: number }[],
): Promise<ActionResult<{ entryId: number; moisture: number }[]>> {
  const parsed = MoistureSchema.safeParse(items);
  const [user, closed] = await Promise.all([
    requireEditor(),
    parsed.success ? safely("anyWeeklyClosed", anyWeeklyClosed(parsed.data.map((i) => i.entryId))) : false,
  ]);
  if (!user) return { ok: false, error: VIEWER_ERROR };
  if (!parsed.success) return { ok: false, error: "資料格式不正確" };
  if (closed === undefined) return { ok: false, error: "水分寫入失敗，資料沒有變動" };

  try {
    if (closed) return { ok: false, error: CLOSED_ERROR };
    await getDb().transaction(async (tx) => {
      // 依水分值分組，每組一個 UPDATE，避免逐筆往返資料庫
      const byValue = new Map<number, number[]>();
      for (const { entryId, moisture } of parsed.data) byValue.set(moisture, [...(byValue.get(moisture) ?? []), entryId]);
      for (const [moisture, ids] of byValue) {
        await tx.update(w).set({ moisture, updatedBy: user.id }).where(inArray(w.id, ids));
      }
      await tx.insert(schema.auditLogs).values({
        userId: user.id,
        entity: "weekly_moisture",
        entityId: parsed.data[0].entryId,
        action: "update",
        changes: { random: parsed.data },
      });
    });
    return { ok: true, data: parsed.data };
  } catch (err) {
    logError("setMoistures", err);
    return { ok: false, error: "水分寫入失敗，資料沒有變動" };
  }
}
