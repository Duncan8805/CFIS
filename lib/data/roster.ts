import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { carryOverRows, isCarryable, type RosterSource } from "@/lib/grain/roster";
import { periodLabel, type Period } from "./period";

const g = schema.grainRecords;

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Db = ReturnType<typeof getDb> | Tx;

const CHUNK = 500;

async function sourceRows(db: Db, periodId: number, siteId?: number): Promise<RosterSource[]> {
  return db
    .select({
      id: g.id,
      siteId: g.siteId,
      seq: g.seq,
      farmerId: g.farmerId,
      code: g.code,
      fileNo: g.fileNo,
      name: g.name,
      phone: g.phone,
      address: g.address,
      kg: g.kg,
      fen: g.fen,
      roundingMode: g.roundingMode,
    })
    .from(g)
    .where(siteId === undefined ? eq(g.periodId, periodId) : and(eq(g.periodId, periodId), eq(g.siteId, siteId)));
}

/** 某一期裡，可以帶到下一期的有幾列（有姓名的） */
export async function countCarryable(periodId: number, siteId?: number): Promise<number> {
  return (await sourceRows(getDb(), periodId, siteId)).filter(isCarryable).length;
}

/**
 * 把 from 那一期的名單帶到 to 這一期（要在 transaction 裡呼叫）。
 * 這一期已經有資料的收購點整個跳過，所以重複按不會帶兩次。回傳帶了幾列。
 */
export async function copyRoster(tx: Tx, from: Period, to: Period, userId: number, siteId?: number): Promise<number> {
  const prev = await sourceRows(tx, from.id, siteId);
  const existing = await tx
    .select({ siteId: g.siteId, n: sql<number>`count(*)` })
    .from(g)
    .where(eq(g.periodId, to.id))
    .groupBy(g.siteId);
  const rows = carryOverRows(prev, new Set(existing.filter((e) => Number(e.n) > 0).map((e) => e.siteId)));
  if (!rows.length) return 0;

  for (let i = 0; i < rows.length; i += CHUNK) {
    await tx.insert(g).values(rows.slice(i, i + CHUNK).map((r) => ({ ...r, periodId: to.id, updatedBy: userId })));
  }
  // 每一筆公糧紀錄都要有對應的週報表紀錄（跟一筆一筆新增時一樣）
  const siteIds = [...new Set(rows.map((r) => r.siteId))];
  const inserted = await tx
    .select({ id: g.id })
    .from(g)
    .where(and(eq(g.periodId, to.id), inArray(g.siteId, siteIds)));
  for (let i = 0; i < inserted.length; i += CHUNK) {
    await tx
      .insert(schema.weeklyEntries)
      .values(inserted.slice(i, i + CHUNK).map((r) => ({ grainRecordId: r.id, updatedBy: userId })));
  }
  await tx.insert(schema.auditLogs).values({
    userId,
    entity: "roster_carry",
    entityId: to.id,
    action: "create",
    changes: { from: periodLabel(from), to: periodLabel(to), records: rows.length, sites: siteIds },
  });
  return rows.length;
}
