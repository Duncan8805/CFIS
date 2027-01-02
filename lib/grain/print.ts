import { paginate, ROWS_PER_PAGE } from "@/lib/calc";

// 公糧表列印：每 26 筆一頁，每頁加「本頁小計」，最後一頁再加「總合計」（照 Excel 的分頁加總巨集）。
// Excel 只加公斤；這裡金額欄也一起加，對帳比較方便。

export interface PrintAmounts {
  kg: number | null;
  interest: number;
  freight: number;
  prepaid: number;
  deposit: number | null;
  /** 收；有「扣」是 0；沒扣而入簿還沒填時為 null（不算進合計，跟畫面上一樣） */
  collect: number | null;
}

export type PrintSums = { [K in keyof PrintAmounts]: number };

const ZERO: PrintSums = { kg: 0, interest: 0, freight: 0, prepaid: 0, deposit: 0, collect: 0 };
const KEYS = Object.keys(ZERO) as (keyof PrintAmounts)[];

/** 金額加總用整數分（×100）避免浮點誤差（不捨去的收購點會有小數） */
function sum(rows: PrintAmounts[]): PrintSums {
  const out = { ...ZERO };
  for (const r of rows) for (const k of KEYS) out[k] = Math.round((out[k] + (r[k] ?? 0)) * 100) / 100;
  return out;
}

export function grainPrintPages<T>(
  rows: T[],
  amountsOf: (row: T) => PrintAmounts,
  perPage: number = ROWS_PER_PAGE,
): { pages: { rows: T[]; subtotal: PrintSums }[]; total: PrintSums } {
  const { pages } = paginate(rows, () => null, perPage);
  return {
    pages: pages.map((p) => ({ rows: p.rows, subtotal: sum(p.rows.map(amountsOf)) })),
    total: sum(rows.map(amountsOf)),
  };
}
