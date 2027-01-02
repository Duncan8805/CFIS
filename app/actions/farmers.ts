"use server";

import { and, count, eq, inArray } from "drizzle-orm";
import { calcGrain, effectiveRoundingMode } from "@/lib/calc";
import { getCalcSettings } from "@/lib/data/settings";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { requireEditor, requireUser, VIEWER_ERROR } from "@/lib/auth/session";
import { farmerHistory, type FarmerHistoryRow } from "@/lib/data/farmers";
import { getLatestPeriod } from "@/lib/data/period";
import { FILE_NO_PATTERN } from "@/lib/grain/fields";
import { toHalfWidth } from "@/lib/text/halfwidth";
import { logError } from "@/lib/log";
import type { ActionResult } from "./grain";

const f = schema.farmers;
const g = schema.grainRecords;

const FarmerSchema = z.object({
  fileNo: z
    .string()
    .transform((s) => toHalfWidth(s).replace(/\s/g, "").toUpperCase())
    .refine((s) => s === "" || FILE_NO_PATTERN.test(s), "檔號是 1 個英文字母，後面接 8 或 9 碼英文或數字，例如 Q11101404")
    .transform((s) => s || null),
  name: z.string().trim().min(1, "請填姓名").max(32, "姓名太長，最多 32 個字"),
  // 全形數字轉半形，跟公糧那邊存的一致
  phone: z
    .string()
    .transform((s) => toHalfWidth(s).trim())
    .pipe(z.string().max(100, "電話太長，最多 100 個字"))
    .transform((s) => s || null),
  // 規則同電話。沒送這一欄（舊畫面）就不動名冊上原本的值
  landlordPhone: z
    .string()
    .transform((s) => toHalfWidth(s).trim())
    .pipe(z.string().max(100, "電話太長，最多 100 個字"))
    .transform((s) => s || null)
    .optional(),
  address: z
    .string()
    .transform((s) => toHalfWidth(s).trim())
    .pipe(z.string().max(200, "地址太長，最多 200 個字"))
    .transform((s) => s || null),
});
export type FarmerInput = z.input<typeof FarmerSchema>;

function isDuplicate(err: unknown): boolean {
  for (let e = err as { message?: string; cause?: unknown } | undefined, depth = 0; e && depth < 5; depth++) {
    if (String(e.message ?? e).includes("Duplicate entry")) return true;
    e = e.cause as typeof e;
  }
  return false;
}

export async function createFarmer(input: FarmerInput): Promise<ActionResult<{ id: number }>> {
  const user = await requireEditor();
  if (!user) return { ok: false, error: VIEWER_ERROR };
  const parsed = FarmerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "資料格式不正確" };
  try {
    const [{ id }] = await getDb().insert(f).values(parsed.data).$returningId();
    await getDb().insert(schema.auditLogs).values({ userId: user.id, entity: "farmer", entityId: id, action: "create", changes: parsed.data });
    revalidatePath("/farmers");
    return { ok: true, data: { id: Number(id) } };
  } catch (err) {
    if (isDuplicate(err)) return { ok: false, error: `檔號 ${parsed.data.fileNo} 已經在名冊裡了` };
    logError("createFarmer", err);
    return { ok: false, error: "新增失敗，請再試一次" };
  }
}

/** 作業中那一期有幾筆公糧紀錄用到這位農民（改電話時問要不要一起更新） */
export async function countCurrentRecords(farmerId: number): Promise<ActionResult<{ n: number; periodId: number; period: string; sites: string[] }>> {
  await requireUser();
  if (!Number.isInteger(farmerId)) return { ok: false, error: "資料格式不正確" };
  const latest = await getLatestPeriod();
  const rows = await getDb()
    .select({ site: schema.sites.name })
    .from(g)
    .innerJoin(schema.sites, eq(g.siteId, schema.sites.id))
    .where(and(eq(g.farmerId, farmerId), eq(g.periodId, latest.id)));
  return {
    ok: true,
    data: { n: rows.length, periodId: latest.id, period: `${latest.rocYear} 年第 ${latest.term} 期`, sites: [...new Set(rows.map((r) => r.site))] },
  };
}

/**
 * 修改名冊上的農民。applyToCurrent = true 時，作業中那一期用到這位農民的公糧紀錄也一起改
 * （週報表備註、收款單會用新資料）；過去期別保留當時的值，因為收款單已經印出去了。
 * periodId 是確認框上問的那一期（countCurrentRecords 回傳的）；作業中的期別換了就整個不存。
 */
export async function updateFarmer(
  id: number,
  input: FarmerInput,
  applyToCurrent: boolean,
  periodId?: number,
): Promise<ActionResult<{ updatedRecords: number }>> {
  const user = await requireEditor();
  if (!user) return { ok: false, error: VIEWER_ERROR };
  const parsed = FarmerSchema.safeParse(input);
  if (!parsed.success || !Number.isInteger(id)) {
    return { ok: false, error: parsed.success ? "資料格式不正確" : (parsed.error.issues[0]?.message ?? "資料格式不正確") };
  }
  const db = getDb();
  try {
    const [before] = await db.select().from(f).where(eq(f.id, id)).limit(1);
    if (!before) return { ok: false, error: "找不到這位農民，可能已被刪除" };
    const changed = Object.fromEntries(
      Object.entries(parsed.data).filter(([k, v]) => before[k as keyof typeof before] !== v),
    ) as Partial<typeof parsed.data>;
    if (!Object.keys(changed).length) return { ok: true, data: { updatedRecords: 0 } };

    const latest = await getLatestPeriod();
    // 確認框開著時期別被新增或刪除：不能改到使用者沒同意的那一期，名冊也先不改
    if (applyToCurrent && periodId !== latest.id) {
      return { ok: false, error: "作業中的期別剛剛換過了，資料沒有儲存。請重新整理這一頁（按 F5）後再試。" };
    }
    let updatedRecords = 0;
    await db.transaction(async (tx) => {
      await tx.update(f).set(changed).where(eq(f.id, id));
      // 作業中那一期已經結案的話，紀錄保留當時的值（跟過去期別一樣）
      // 地主電話只存在名冊，公糧紀錄沒有這欄
      const { landlordPhone: _rosterOnly, ...forRecords } = changed;
      if (applyToCurrent && !latest.closedAt && Object.keys(forRecords).length) {
        const scope = and(eq(g.farmerId, id), eq(g.periodId, latest.id));
        const [{ n }] = await tx.select({ n: count() }).from(g).where(scope);
        updatedRecords = n;
        if (n) await tx.update(g).set({ ...forRecords, updatedBy: user.id }).where(scope);
      }
      await tx.insert(schema.auditLogs).values({
        userId: user.id,
        entity: "farmer",
        entityId: id,
        action: "update",
        changes: {
          ...Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, { from: before[k as keyof typeof before], to: v }])),
          appliedToRecords: updatedRecords,
        },
      });
    });
    revalidatePath("/", "layout");
    return { ok: true, data: { updatedRecords } };
  } catch (err) {
    if (isDuplicate(err)) return { ok: false, error: `檔號 ${parsed.data.fileNo} 已經是名冊上另一位農民的` };
    logError("updateFarmer", err);
    return { ok: false, error: "儲存失敗，請再試一次" };
  }
}

export interface FarmerHistoryItem {
  recordId: number;
  period: string;
  site: string;
  kg: number | null;
  /** 收：計算值（有打勾「扣」是 0；入簿還沒填是空字串） */
  collect: string;
}

/** 某位農民歷期的繳穀紀錄；收 用各期自己的計算參數算 */
export async function getFarmerHistory(farmerId: number): Promise<ActionResult<FarmerHistoryItem[]>> {
  await requireUser();
  if (!Number.isInteger(farmerId)) return { ok: false, error: "資料格式不正確" };
  try {
    const rows: FarmerHistoryRow[] = await farmerHistory(farmerId);
    const periodIds = [...new Set(rows.map((r) => r.periodId))];
    const periods = periodIds.length
      ? await getDb().select().from(schema.periods).where(inArray(schema.periods.id, periodIds))
      : [];
    const settings = new Map(
      await Promise.all(periods.map(async (p) => [p.id, await getCalcSettings(p)] as const)),
    );
    return {
      ok: true,
      data: rows.map((r) => {
        const c = calcGrain(
          { kg: r.kg, fen: r.fen, deposit: r.deposit, collectOverride: r.collectOverride },
          settings.get(r.periodId)?.rates,
          effectiveRoundingMode(r.roundingMode, r.siteRoundingMode),
        );
        return {
          recordId: r.recordId,
          period: `${r.rocYear}-${r.term}`,
          site: r.site,
          kg: r.kg,
          collect: r.deposit === null && !c.collectText ? "" : c.collect.toLocaleString("zh-TW", { maximumFractionDigits: 2 }),
        };
      }),
    };
  } catch (err) {
    logError("getFarmerHistory", err);
    return { ok: false, error: "讀取繳穀紀錄失敗" };
  }
}
