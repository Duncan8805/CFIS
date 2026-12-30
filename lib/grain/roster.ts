import type { RoundingMode } from "@/lib/calc";

// 新的一期帶入上一期的農民名單：哪些列要帶、帶哪些欄位（純函式，方便測試）

/** 兩個期別的先後：負數表示 a 比較早 */
export function comparePeriods(a: { rocYear: number; term: number }, b: { rocYear: number; term: number }): number {
  return a.rocYear - b.rocYear || a.term - b.term;
}

/** 緊接在 target 前面的那一期；沒有更早的期別就是 null */
export function previousPeriod<T extends { rocYear: number; term: number }>(
  target: { rocYear: number; term: number },
  periods: T[],
): T | null {
  let best: T | null = null;
  for (const p of periods) {
    if (comparePeriods(p, target) >= 0) continue;
    if (!best || comparePeriods(p, best) > 0) best = p;
  }
  return best;
}

export interface RosterSource {
  id: number;
  siteId: number;
  seq: number;
  farmerId: number | null;
  code: string | null;
  fileNo: string | null;
  name: string;
  phone: string | null;
  address: string | null;
  kg: number | null;
  fen: number | null;
  roundingMode: RoundingMode | null;
}

export interface RosterRow {
  siteId: number;
  seq: number;
  farmerId: number | null;
  code: string | null;
  fileNo: string | null;
  name: string;
  phone: string | null;
  address: string | null;
  roundingMode: RoundingMode | null;
}

/** 上一期這一列要不要帶：有姓名就帶（公斤、面積還沒填也帶） */
export function isCarryable(r: Pick<RosterSource, "name">): boolean {
  return r.name.trim() !== "";
}

/**
 * 要帶到新一期的列：
 * - 有姓名就帶，不管上一期有沒有填公斤、面積；沒有姓名的列不帶
 * - 帶姓名、檔號、電話、地址、編號、捨入方式；面積、公斤、入簿、收 都留空白，這一期重新填
 * - 各收購點照原本的順序，從 1 重新編列號
 */
export function carryOverRows(prev: RosterSource[], skipSites: ReadonlySet<number> = new Set()): RosterRow[] {
  const sorted = [...prev].sort((a, b) => a.siteId - b.siteId || a.seq - b.seq || a.id - b.id);
  const nextSeq = new Map<number, number>();
  const rows: RosterRow[] = [];
  for (const r of sorted) {
    if (skipSites.has(r.siteId) || !isCarryable(r)) continue;
    const seq = (nextSeq.get(r.siteId) ?? 0) + 1;
    nextSeq.set(r.siteId, seq);
    rows.push({
      siteId: r.siteId,
      seq,
      farmerId: r.farmerId,
      code: r.code,
      fileNo: r.fileNo,
      name: r.name,
      phone: r.phone,
      address: r.address,
      roundingMode: r.roundingMode,
    });
  }
  return rows;
}
