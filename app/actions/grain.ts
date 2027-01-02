"use server";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { requireEditor, VIEWER_ERROR } from "@/lib/auth/session";
import { CLOSED_ERROR, PERIOD_CHANGED_ERROR, getPeriodForWrite } from "@/lib/data/period";
import { grainColumns } from "@/lib/data/grain";
import { resolveFarmer } from "@/lib/data/farmers";
import { logError, safely } from "@/lib/log";
import { FILE_NO_PATTERN, totalKg, type GrainPatch, type GrainRecordDto } from "@/lib/grain/fields";

const g = schema.grainRecords;

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

const text = (max: number) => z.string().trim().max(max).nullable();
const kgSchema = z.number().int().min(0).max(10_000_000).nullable();
const PatchSchema = z
  .object({
    fileNo: z.string().regex(FILE_NO_PATTERN).nullable(),
    code: text(20),
    name: z.string().trim().max(32),
    phone: text(100),
    address: text(200),
    planKg: kgSchema,
    guideKg: kgSchema,
    fen: z.number().min(0).max(9999).nullable(),
    deposit: z.number().int().min(-100_000_000).max(100_000_000).nullable(),
    collectOverride: text(20),
  })
  .partial()
  .strict();

/** 讀一筆，順便帶出它那一期有沒有結案（一次查完，不另外查期別） */
async function fetchRecord(id: number): Promise<{ record: GrainRecordDto; closed: boolean } | null> {
  const [row] = await getDb()
    .select({ ...grainColumns, closedAt: schema.periods.closedAt })
    .from(g)
    .innerJoin(schema.periods, eq(g.periodId, schema.periods.id))
    .where(eq(g.id, id))
    .limit(1);
  if (!row) return null;
  const { closedAt, ...record } = row;
  return { record, closed: closedAt !== null };
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * 存檔前補上衍生的欄位：
 * - 公斤 = 計畫 + 輔導（兩欄都空白時保留原本的公斤）
 * - 檔號、姓名改了 → 重新對應農民名冊（名冊沒有的檔號自動加進去）
 */
async function withDerived(tx: Tx, before: GrainRecordDto | null, patch: GrainPatch) {
  const merged = { ...(before ?? emptyRecord), ...patch };
  const values: GrainPatch & { kg?: number | null; farmerId?: number | null } = { ...patch };
  if ("planKg" in patch || "guideKg" in patch) values.kg = totalKg(merged.planKg, merged.guideKg, before?.kg ?? null);
  // 電話、地址也要：名冊上還空著的欄位用這一筆補上（不會蓋掉名冊已經有的）
  if ("fileNo" in patch || "name" in patch || "phone" in patch || "address" in patch || !before) {
    // 檔號換了，原本連到的農民就不一定對；讓 resolveFarmer 依新檔號重新找
    const farmerId = "fileNo" in patch && before?.fileNo && before.fileNo !== patch.fileNo ? null : merged.farmerId;
    values.farmerId = await resolveFarmer(tx, { ...merged, farmerId });
  }
  return values;
}

const emptyRecord: GrainRecordDto = {
  id: 0, seq: 0, farmerId: null, fileNo: null, code: null, name: "", phone: null, address: null,
  kg: null, planKg: null, guideKg: null, fen: null, deposit: null, collectOverride: null, roundingMode: null,
};

/** 新增一筆（排在最後），週報表同時建立對應的一筆 */
export async function createGrainRecord(
  periodId: number,
  siteId: number,
  initial: GrainPatch = {},
): Promise<ActionResult<GrainRecordDto>> {
  const patch = PatchSchema.safeParse(initial);
  // 登入身分和期別一起查，少等一趟
  const [user, period] = await Promise.all([requireEditor(), getPeriodForWrite(periodId)]);
  if (!user) return { ok: false, error: VIEWER_ERROR };
  if (!patch.success || !Number.isInteger(siteId)) return { ok: false, error: "資料格式不正確" };
  if (!period) return { ok: false, error: PERIOD_CHANGED_ERROR };
  if (period.closedAt) return { ok: false, error: CLOSED_ERROR };
  const db = getDb();

  try {
    const record = await db.transaction(async (tx) => {
      const [{ maxSeq }] = await tx
        .select({ maxSeq: sql<number>`coalesce(max(${g.seq}), 0)` })
        .from(g)
        .where(and(eq(g.periodId, period.id), eq(g.siteId, siteId)));
      const values = { seq: Number(maxSeq) + 1, name: "", ...(await withDerived(tx, null, patch.data)) };
      const [{ id: newId }] = await tx
        .insert(g)
        .values({ periodId: period.id, siteId, ...values, updatedBy: user.id })
        .$returningId();
      await tx.insert(schema.weeklyEntries).values({ grainRecordId: newId, updatedBy: user.id });
      await tx.insert(schema.auditLogs).values({
        userId: user.id,
        entity: "grain_record",
        entityId: newId,
        action: "create",
        changes: patch.data,
      });
      // 剛寫進去的內容就是這一筆，不用再讀一次
      return { ...emptyRecord, ...values, id: Number(newId) } satisfies GrainRecordDto;
    });
    return { ok: true, data: record };
  } catch (err) {
    logError("createGrainRecord", err);
    return { ok: false, error: "新增失敗，請再試一次" };
  }
}

/** 修改一筆的部分欄位；修改紀錄存「改之前 → 改之後」 */
export async function updateGrainRecord(id: number, input: GrainPatch): Promise<ActionResult<GrainRecordDto>> {
  const patch = PatchSchema.safeParse(input);
  // 登入身分和原本的資料一起查，少等一趟（沒登入時 requireEditor 會直接導去登入頁）
  const [user, found] = await Promise.all([requireEditor(), Number.isInteger(id) ? safely("fetchRecord", fetchRecord(id)) : null]);
  if (!user) return { ok: false, error: VIEWER_ERROR };
  if (!patch.success || !Number.isInteger(id)) return { ok: false, error: "資料格式不正確" };
  if (found === undefined) return { ok: false, error: "儲存失敗，請再試一次" };
  if (!Object.keys(patch.data).length) {
    return found ? { ok: true, data: found.record } : { ok: false, error: "找不到這筆資料" };
  }

  const db = getDb();
  try {
    if (!found) return { ok: false, error: "找不到這筆資料，可能已被刪除" };
    if (found.closed) return { ok: false, error: CLOSED_ERROR };
    const before = found.record;
    const changes = Object.fromEntries(
      Object.entries(patch.data)
        .filter(([k, v]) => before[k as keyof GrainRecordDto] !== v)
        .map(([k, v]) => [k, { from: before[k as keyof GrainRecordDto], to: v }]),
    );
    if (!Object.keys(changes).length) return { ok: true, data: before };

    const after = await db.transaction(async (tx) => {
      const values = await withDerived(tx, before, patch.data);
      await tx.update(g).set({ ...values, updatedBy: user.id }).where(eq(g.id, id));
      await tx.insert(schema.auditLogs).values({ userId: user.id, entity: "grain_record", entityId: id, action: "update", changes });
      // 原本的資料加上這次寫進去的欄位，就是存好之後的樣子，不用再讀一次
      return { ...before, ...values } satisfies GrainRecordDto;
    });
    return { ok: true, data: after };
  } catch (err) {
    logError("updateGrainRecord", err);
    return { ok: false, error: "儲存失敗，請再試一次" };
  }
}

/** 刪除一筆；週報表那一筆會跟著刪除 */
export async function deleteGrainRecord(id: number): Promise<ActionResult<null>> {
  const [user, found] = await Promise.all([requireEditor(), Number.isInteger(id) ? safely("fetchRecord", fetchRecord(id)) : null]);
  if (!user) return { ok: false, error: VIEWER_ERROR };
  if (!Number.isInteger(id)) return { ok: false, error: "資料格式不正確" };
  if (found === undefined) return { ok: false, error: "刪除失敗，請再試一次" };
  const db = getDb();
  try {
    if (!found) return { ok: true, data: null };
    if (found.closed) return { ok: false, error: CLOSED_ERROR };
    const before = found.record;
    await db.transaction(async (tx) => {
      await tx.delete(g).where(eq(g.id, id));
      await tx.insert(schema.auditLogs).values({ userId: user.id, entity: "grain_record", entityId: id, action: "delete", changes: before });
    });
    return { ok: true, data: null };
  } catch (err) {
    logError("deleteGrainRecord", err);
    return { ok: false, error: "刪除失敗，請再試一次" };
  }
}
