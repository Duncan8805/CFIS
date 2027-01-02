"use server";

import { and, asc, count, eq, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth/session";
import { CLOSED_ERROR, getCurrentPeriod, getPeriodForWrite, PERIOD_CHANGED_ERROR, getLatestPeriod, periodLabel, periodShort, PERIOD_COOKIE } from "@/lib/data/period";
import { getCalcSettings } from "@/lib/data/settings";
import { archivePeriodRecordsSql } from "@/lib/data/period-delete";
import { normalizeConfirm } from "@/lib/grain/period-confirm";
import { comparePeriods } from "@/lib/grain/roster";
import { logError } from "@/lib/log";
import type { ActionResult } from "./grain";

async function rememberPeriod(id: number, latestId: number) {
  const store = await cookies();
  // 看最新一期時不用記，之後新增期別會自動切過去
  if (id === latestId) store.delete(PERIOD_COOKIE);
  else store.set(PERIOD_COOKIE, String(id), { httpOnly: true, secure: true, sameSite: "lax", path: "/" });
}

/** 切換正在看的期別（每個人自己的，不影響別人） */
export async function switchPeriod(id: number): Promise<ActionResult<null>> {
  await requireUser();
  if (!Number.isInteger(id)) return { ok: false, error: "資料格式不正確" };
  const [period] = await getDb().select({ id: schema.periods.id }).from(schema.periods).where(eq(schema.periods.id, id)).limit(1);
  if (!period) return { ok: false, error: "找不到這個期別" };
  await rememberPeriod(id, (await getLatestPeriod()).id);
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}

const NewPeriodSchema = z.object({
  rocYear: z.number().int().min(100, "年度要填民國年").max(200),
  term: z.union([z.literal(1), z.literal(2)]),
  interestPerFen: z.number().positive("每分利要大於 0").max(1_000_000),
  freightPerKg: z.number().min(0, "運費不能是負數").max(1000),
  planKgPerHa: z.number().int().min(0).max(100_000).nullable(),
  guideKgPerHa: z.number().int().min(0).max(100_000).nullable(),
});
export type NewPeriodInput = z.infer<typeof NewPeriodSchema>;

/** 這一期的計算參數（新增期別時預先帶入：從正在看的那一期複製） */
export async function getNewPeriodDefaults() {
  await requireAdmin();
  const latest = await getLatestPeriod();
  const settings = await getCalcSettings(latest);
  const next = latest.term === 1 ? { rocYear: latest.rocYear, term: 2 as const } : { rocYear: latest.rocYear + 1, term: 1 as const };
  return {
    from: periodLabel(latest),
    ...next,
    interestPerFen: settings.rates.interestPerFen,
    freightPerKg: settings.rates.freightPerKg,
    planKgPerHa: settings.planKgPerHa,
    guideKgPerHa: settings.guideKgPerHa,
    moistureCount: settings.moistureRates.length,
  };
}

/**
 * 新增期別：計算參數存在新的一期，水分折算率從最新一期複製；建好後切換過去。
 * 不帶農民名單：收購點沿用，裡面是空的（要帶的話在公糧頁各收購點按「帶入名單」）。
 */
export async function createPeriod(input: NewPeriodInput): Promise<ActionResult<{ id: number }>> {
  const user = await requireAdmin();
  const parsed = NewPeriodSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "資料格式不正確" };
  const d = parsed.data;
  const db = getDb();
  try {
    const [exists] = await db
      .select({ id: schema.periods.id })
      .from(schema.periods)
      .where(and(eq(schema.periods.rocYear, d.rocYear), eq(schema.periods.term, d.term)))
      .limit(1);
    if (exists) return { ok: false, error: `${periodLabel(d)}已經有了，可以從「目前期別」切過去` };

    const sourcePeriod = await getLatestPeriod();
    const source = await getCalcSettings(sourcePeriod);
    const [{ id }] = await db
      .insert(schema.periods)
      .values({ ...d, moistureRates: source.moistureRates })
      .$returningId();
    await db.insert(schema.auditLogs).values({ userId: user.id, entity: "period", entityId: id, action: "create", changes: d });

    // 新的一期比原本最新的還新 → 它就是最新的；補建較早的期別時，最新的還是原本那一期
    const latestId = comparePeriods(d, sourcePeriod) > 0 ? Number(id) : sourcePeriod.id;
    await rememberPeriod(Number(id), latestId);
    revalidatePath("/", "layout");
    return { ok: true, data: { id: Number(id) } };
  } catch (err) {
    logError("createPeriod", err);
    return { ok: false, error: "建立失敗，請再試一次" };
  }
}

const CalcSchema = z.object({
  interestPerFen: z.number().positive("每分利要大於 0").max(1_000_000),
  freightPerKg: z.number().min(0, "運費不能是負數").max(1000),
  planKgPerHa: z.number().int().min(0).max(100_000).nullable(),
  guideKgPerHa: z.number().int().min(0).max(100_000).nullable(),
});

/** 改正在看的那一期的計算參數；其他期別不受影響 */
export async function savePeriodCalc(periodId: number, input: z.infer<typeof CalcSchema>): Promise<ActionResult<null>> {
  const user = await requireAdmin();
  const parsed = CalcSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "資料格式不正確" };
  const period = await getPeriodForWrite(periodId);
  if (!period) return { ok: false, error: PERIOD_CHANGED_ERROR };
  if (period.closedAt) return { ok: false, error: CLOSED_ERROR };
  try {
    await getDb().transaction(async (tx) => {
      await tx.update(schema.periods).set(parsed.data).where(eq(schema.periods.id, period.id));
      await tx
        .insert(schema.auditLogs)
        .values({ userId: user.id, entity: "period", entityId: period.id, action: "update", changes: parsed.data });
    });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (err) {
    logError("savePeriodCalc", err);
    return { ok: false, error: "儲存失敗，請再試一次" };
  }
}

const MoistureSchema = z
  .array(
    z.object({
      moisture: z.number().int().min(0).max(100),
      rate: z.number().gt(0, "折算率要大於 0").max(1, "折算率不能大於 1"),
    }),
  )
  .min(1, "至少要有一列")
  .max(100)
  .refine((rows) => new Set(rows.map((r) => r.moisture)).size === rows.length, "水分有重複");

/** 整張水分折算率表一起取代（只改正在看的那一期） */
export async function savePeriodMoisture(periodId: number, rows: { moisture: number; rate: number }[]): Promise<ActionResult<null>> {
  const user = await requireAdmin();
  const parsed = MoistureSchema.safeParse(rows);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "資料格式不正確" };
  const period = await getPeriodForWrite(periodId);
  if (!period) return { ok: false, error: PERIOD_CHANGED_ERROR };
  if (period.closedAt) return { ok: false, error: CLOSED_ERROR };
  const sorted = [...parsed.data].sort((a, b) => a.moisture - b.moisture);
  try {
    await getDb().transaction(async (tx) => {
      await tx.update(schema.periods).set({ moistureRates: sorted }).where(eq(schema.periods.id, period.id));
      await tx
        .insert(schema.auditLogs)
        .values({ userId: user.id, entity: "moisture_rates", entityId: period.id, action: "update", changes: sorted });
    });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (err) {
    logError("savePeriodMoisture", err);
    return { ok: false, error: "儲存失敗，請再試一次" };
  }
}

/**
 * 結案／解鎖一個期別。結案後這一期的公糧、週報表、匯入、計算參數都不能改，
 * 避免切到舊期別時不小心改到已經對完的帳；要改時管理員可以解鎖。
 */
export async function setPeriodClosed(id: number, closed: boolean): Promise<ActionResult<null>> {
  const user = await requireAdmin();
  if (!Number.isInteger(id) || typeof closed !== "boolean") return { ok: false, error: "資料格式不正確" };
  try {
    const [period] = await getDb().select().from(schema.periods).where(eq(schema.periods.id, id)).limit(1);
    if (!period) return { ok: false, error: "找不到這個期別" };
    if (!!period.closedAt === closed) return { ok: true, data: null };
    await getDb().transaction(async (tx) => {
      await tx
        .update(schema.periods)
        .set({ closedAt: closed ? new Date() : null })
        .where(eq(schema.periods.id, id));
      await tx.insert(schema.auditLogs).values({
        userId: user.id,
        entity: "period",
        entityId: id,
        action: "update",
        changes: { closed: { from: !closed, to: closed } },
      });
    });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (err) {
    logError("setPeriodClosed", err);
    return { ok: false, error: closed ? "結案失敗，請再試一次" : "解鎖失敗，請再試一次" };
  }
}

/** 交易裡決定不刪：丟出去讓交易 rollback，訊息給使用者看 */
class Refused extends Error {}

/**
 * 刪除整個期別：公糧紀錄、週報表、期別本身，刪掉的內容寫進修改紀錄。
 * 農民名冊、收購點、其他期別不動。
 * expectedRecords 是畫面上看到的筆數；confirmText 在有資料時要打「115-1」這樣的期別。
 */
export async function deletePeriod(id: number, expectedRecords: number, confirmText: string): Promise<ActionResult<null>> {
  const user = await requireAdmin();
  if (!Number.isInteger(id) || !Number.isInteger(expectedRecords) || expectedRecords < 0 || typeof confirmText !== "string") {
    return { ok: false, error: "資料格式不正確" };
  }
  /** 交易裡的事都做完、只差 COMMIT：之後才出錯的話，不知道有沒有刪掉 */
  let reachedCommit = false;
  try {
    await getDb().transaction(async (tx) => {
      // 鎖住全部期別（固定依 id 排序，避免互卡）：兩個人同時刪最後兩期，也不會刪光
      const periods = await tx.select().from(schema.periods).orderBy(asc(schema.periods.id)).for("update");
      const period = periods.find((p) => p.id === id);
      if (!period) throw new Refused("找不到這個期別，可能已經刪掉了。請重新整理這一頁。");
      if (periods.length <= 1) throw new Refused("至少要保留一期，不能刪除。");
      if (period.closedAt) throw new Refused("這一期已經結案，不能刪除。請先按「解鎖」。");

      // for update：要讀到最新的筆數（不是交易開始時的），順便鎖住這些紀錄
      const [{ n }] = await tx.select({ n: count() }).from(schema.grainRecords).where(eq(schema.grainRecords.periodId, id)).for("update");
      if (n !== expectedRecords) throw new Refused(`這一期的筆數剛剛有變（現在 ${n} 筆），請重新整理這一頁再確認。`);
      if (n > 0 && normalizeConfirm(confirmText) !== periodShort(period)) {
        throw new Refused(`請輸入「${periodShort(period)}」確認要刪除。`);
      }

      await tx.execute(archivePeriodRecordsSql(id, user.id));
      await tx
        .insert(schema.auditLogs)
        .values({ userId: user.id, entity: "period", entityId: id, action: "delete", changes: { ...period, records: n } });
      // 週報表沒有期別欄位，用公糧紀錄找
      await tx
        .delete(schema.weeklyEntries)
        .where(
          inArray(
            schema.weeklyEntries.grainRecordId,
            tx.select({ id: schema.grainRecords.id }).from(schema.grainRecords).where(eq(schema.grainRecords.periodId, id)),
          ),
        );
      await tx.delete(schema.grainRecords).where(eq(schema.grainRecords.periodId, id));
      await tx.delete(schema.periods).where(eq(schema.periods.id, id));
      reachedCommit = true;
    });
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.message };
    logError("deletePeriod", err);
    if (reachedCommit) {
      // 可能已經刪掉了（只是沒收到回覆），畫面要重新讀；記住的期別不用清，讀不到會退回最新一期
      revalidatePath("/", "layout");
      return { ok: false, error: "不確定有沒有刪掉，請重新整理這一頁確認。" };
    }
    return { ok: false, error: "刪除失敗，資料沒有變動，請再試一次" };
  }

  // 記住的期別被刪掉了 → 回到最新一期
  const store = await cookies();
  if (store.get(PERIOD_COOKIE)?.value === String(id)) store.delete(PERIOD_COOKIE);
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}
