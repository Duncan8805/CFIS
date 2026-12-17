import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { cache } from "react";
import { cookies } from "next/headers";
import { getDb, schema } from "@/lib/db";

/** 正在看哪一期（切回舊期別時用）；沒有設定就是最新的一期 */
export const PERIOD_COOKIE = "cfis_period";

export type Period = typeof schema.periods.$inferSelect;

/**
 * 全部期別，新的在前。期別表很小（一年兩筆），版面、頁面、各個函式都要用，
 * 所以同一個請求只查一次資料庫（每次查詢都要來回資料庫一趟）。
 * 注意：同一個請求裡新增／修改期別之後，這裡拿到的還是改之前的。
 */
export const listPeriods = cache(async (): Promise<Period[]> => {
  return getDb().select().from(schema.periods).orderBy(desc(schema.periods.rocYear), desc(schema.periods.term));
});

/** 目前作業中的期別：最新的一期 */
export async function getLatestPeriod(): Promise<Period> {
  const [period] = await listPeriods();
  if (!period) throw new Error("資料庫沒有任何期別");
  return period;
}

/** 正在看的期別：使用者從「目前期別」選單切換的那一期，沒切換過就是最新的一期 */
export async function getCurrentPeriod(): Promise<Period> {
  const id = Number((await cookies()).get(PERIOD_COOKIE)?.value);
  // 從已經查好的期別表裡找，不另外查一次
  const periods = await listPeriods();
  const period = (Number.isInteger(id) && id > 0 && periods.find((p) => p.id === id)) || periods[0];
  if (!period) throw new Error("資料庫沒有任何期別");
  return period;
}

/** 外框用：正在看的期別、作業中的期別、全部期別 */
export async function getPeriodContext() {
  const [periods, current] = await Promise.all([listPeriods(), getCurrentPeriod()]);
  const latest = periods[0] ?? current;
  return { periods, current, latest, isPast: current.id !== latest.id };
}

/** 已結案的期別不能改時回給使用者的訊息 */
/** 這個分頁畫面上的期別，跟伺服器記住的期別（別的分頁切換過）不一樣 */
export const PERIOD_CHANGED_ERROR = "期別已經在別的分頁換過了。請重新整理這一頁（按 F5）再操作，免得改到別的期別。";

/**
 * 寫入前用：確認畫面上的期別就是伺服器現在的期別，不一樣就回傳 null。
 * 期別存在 cookie，同一個瀏覽器的分頁共用；分頁 A 停在舊的期別、分頁 B 換了期別後，
 * 分頁 A 送出的新增如果只看 cookie，會寫進分頁 B 的期別。
 */
export async function getPeriodForWrite(expectedId: number): Promise<Period | null> {
  const period = await getCurrentPeriod();
  return Number.isInteger(expectedId) && period.id === expectedId ? period : null;
}

export const CLOSED_ERROR = "這一期已經結案，不能修改。要改的話，請管理員到「設定 → 期別結案」解鎖。";

/** 這些公糧紀錄裡，有沒有屬於已結案期別的（存檔、刪除前檢查） */
export async function anyRecordClosed(recordIds: number[]): Promise<boolean> {
  if (!recordIds.length) return false;
  const [row] = await getDb()
    .select({ id: schema.grainRecords.id })
    .from(schema.grainRecords)
    .innerJoin(schema.periods, eq(schema.grainRecords.periodId, schema.periods.id))
    .where(and(inArray(schema.grainRecords.id, recordIds), isNotNull(schema.periods.closedAt)))
    .limit(1);
  return !!row;
}

/** 這些週報表紀錄裡，有沒有屬於已結案期別的 */
export async function anyWeeklyClosed(entryIds: number[]): Promise<boolean> {
  if (!entryIds.length) return false;
  const [row] = await getDb()
    .select({ id: schema.weeklyEntries.id })
    .from(schema.weeklyEntries)
    .innerJoin(schema.grainRecords, eq(schema.weeklyEntries.grainRecordId, schema.grainRecords.id))
    .innerJoin(schema.periods, eq(schema.grainRecords.periodId, schema.periods.id))
    .where(and(inArray(schema.weeklyEntries.id, entryIds), isNotNull(schema.periods.closedAt)))
    .limit(1);
  return !!row;
}

export const periodLabel = (p: { rocYear: number; term: number }) => `${p.rocYear} 年第 ${p.term} 期`;
export const periodShort = (p: { rocYear: number; term: number }) => `${p.rocYear}-${p.term}`;
