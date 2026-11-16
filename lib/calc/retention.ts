/**
 * 農民留存：上一期有來的農民，這一期有沒有回來。
 *
 * 「有來」＝那一期的公斤加起來大於 0。這一期名單上有、但公斤還沒填的另外算「還沒填」，
 * 不當成沒來（期別進行中，資料還沒打完）。
 * 同一位農民用名冊（檔號）認；沒有連到名冊的用姓名認，寫法不同會被當成兩個人。
 */

export interface FarmerRow {
  farmerId: number | null;
  name: string;
  siteId: number;
  kg: number | null;
}

export interface FarmerSummary {
  key: string;
  name: string;
  /** 公斤最多的那個收購點 */
  siteId: number;
  kg: number;
  /** 沒有連到名冊，只能用姓名比對 */
  byName: boolean;
}

export interface SiteRetention {
  siteId: number;
  prev: number;
  retained: number;
  pending: number;
  churned: number;
}

export interface Retention {
  prevCount: number;
  curCount: number;
  /** 上一期有來、這一期也有公斤 */
  retained: FarmerSummary[];
  /** 上一期有來、這一期在名單上但公斤還沒填 */
  pending: FarmerSummary[];
  /** 上一期有來、這一期不在名單上（公斤是上一期的） */
  churned: FarmerSummary[];
  /** 上一期沒來、這一期有公斤 */
  joined: FarmerSummary[];
  /** 回來的 ÷ 上一期人數；上一期沒有人時為 null */
  rate: number | null;
  prevKg: number;
  churnedKg: number;
  joinedKg: number;
  /** 回來的農民：上一期、這一期的公斤 */
  retainedPrevKg: number;
  retainedCurKg: number;
  /** 依上一期的收購點分 */
  bySite: SiteRetention[];
  /** 兩期合計有幾位只能用姓名比對 */
  byNameCount: number;
}

/** 一期裡每位農民一筆：公斤加總，收購點取公斤最多的 */
export function summarizeFarmers(rows: FarmerRow[]): Map<string, FarmerSummary> {
  const out = new Map<string, FarmerSummary>();
  const siteKg = new Map<string, Map<number, number>>();
  for (const r of rows) {
    const name = r.name.trim();
    const key = r.farmerId !== null ? `#${r.farmerId}` : name;
    if (!key) continue;
    const kg = r.kg ?? 0;
    const cur = out.get(key);
    if (cur) {
      cur.kg += kg;
      if (!cur.name && name) cur.name = name;
    } else {
      out.set(key, { key, name, siteId: r.siteId, kg, byName: r.farmerId === null });
    }
    const sites = siteKg.get(key) ?? new Map<number, number>();
    sites.set(r.siteId, (sites.get(r.siteId) ?? 0) + kg);
    siteKg.set(key, sites);
  }
  for (const [key, sites] of siteKg) {
    const summary = out.get(key)!;
    let best = -1;
    for (const [siteId, kg] of sites) {
      if (kg > best) {
        best = kg;
        summary.siteId = siteId;
      }
    }
  }
  return out;
}

const byKgDesc = (a: FarmerSummary, b: FarmerSummary) => b.kg - a.kg || a.name.localeCompare(b.name, "zh-TW");
const sumKg = (list: FarmerSummary[]) => list.reduce((n, f) => n + f.kg, 0);

export function retention(prevRows: FarmerRow[], curRows: FarmerRow[]): Retention {
  const prevAll = summarizeFarmers(prevRows);
  const curAll = summarizeFarmers(curRows);
  const prev = [...prevAll.values()].filter((f) => f.kg > 0);

  const retained: FarmerSummary[] = [];
  const pending: FarmerSummary[] = [];
  const churned: FarmerSummary[] = [];
  let retainedCurKg = 0;
  const sites = new Map<number, SiteRetention>();
  for (const f of prev) {
    const site = sites.get(f.siteId) ?? { siteId: f.siteId, prev: 0, retained: 0, pending: 0, churned: 0 };
    sites.set(f.siteId, site);
    site.prev++;
    const now = curAll.get(f.key);
    if (now && now.kg > 0) {
      retained.push(f);
      retainedCurKg += now.kg;
      site.retained++;
    } else if (now) {
      pending.push(f);
      site.pending++;
    } else {
      churned.push(f);
      site.churned++;
    }
  }

  const prevKeys = new Set(prev.map((f) => f.key));
  const curActive = [...curAll.values()].filter((f) => f.kg > 0);
  const joined = curActive.filter((f) => !prevKeys.has(f.key));

  return {
    prevCount: prev.length,
    curCount: curActive.length,
    retained: retained.sort(byKgDesc),
    pending: pending.sort(byKgDesc),
    churned: churned.sort(byKgDesc),
    joined: joined.sort(byKgDesc),
    rate: prev.length ? retained.length / prev.length : null,
    prevKg: sumKg(prev),
    churnedKg: sumKg(churned),
    joinedKg: sumKg(joined),
    retainedPrevKg: sumKg(retained),
    retainedCurKg,
    bySite: [...sites.values()].sort((a, b) => b.prev - a.prev || a.siteId - b.siteId),
    byNameCount: new Set([...prev, ...curActive].filter((f) => f.byName).map((f) => f.key)).size,
  };
}
