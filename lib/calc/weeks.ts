export interface WeekTotal {
  /** 那一週星期一，M/D */
  label: string;
  kg: number;
}

/** 週報表的進倉日期 → 那一週的星期一（M/D） */
function weekOf(date: string): { key: string; label: string } {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return { key: d.toISOString().slice(0, 10), label: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` };
}

/** 每週進倉公斤（依濕穀進儲日期），從最早的一週排到最晚；沒有日期或公斤的不算 */
export function weeklyTotals(points: { intakeDate: string | null; kg: number | null }[]): WeekTotal[] {
  const weeks = new Map<string, WeekTotal>();
  for (const p of points) {
    if (!p.intakeDate || !p.kg) continue;
    const { key, label } = weekOf(p.intakeDate);
    weeks.set(key, { label, kg: (weeks.get(key)?.kg ?? 0) + p.kg });
  }
  return [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
}
