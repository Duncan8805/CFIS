import { describe, expect, it } from "vitest";
import { grainPrintPages, type PrintAmounts } from "./print";

const row = (over: Partial<PrintAmounts> = {}): PrintAmounts => ({
  kg: 1000,
  interest: 2000,
  freight: 350,
  prepaid: 1650,
  deposit: 5000,
  collect: 3350,
  ...over,
});

describe("公糧表列印分頁", () => {
  it("每 26 筆一頁", () => {
    const { pages } = grainPrintPages(Array.from({ length: 60 }, () => row()), (r) => r);
    expect(pages.map((p) => p.rows.length)).toEqual([26, 26, 8]);
  });

  it("不到 26 筆就一頁", () => {
    expect(grainPrintPages([row(), row()], (r) => r).pages).toHaveLength(1);
  });

  it("本頁小計只加這一頁，總合計加全部", () => {
    const rows = Array.from({ length: 27 }, (_, i) => row({ kg: i + 1 }));
    const { pages, total } = grainPrintPages(rows, (r) => r);
    expect(pages[0].subtotal.kg).toBe((26 * 27) / 2);
    expect(pages[1].subtotal.kg).toBe(27);
    expect(total.kg).toBe((27 * 28) / 2);
    expect(total.deposit).toBe(27 * 5000);
  });

  it("有扣、入簿沒填的收是空的，不算進合計", () => {
    const { total } = grainPrintPages([row(), row({ collect: null }), row({ deposit: null, collect: null })], (r) => r);
    expect(total).toEqual({ kg: 3000, interest: 6000, freight: 1050, prepaid: 4950, deposit: 10000, collect: 3350 });
  });

  it("不捨去的收購點有小數，加總不會出現浮點誤差", () => {
    const rows = [row({ freight: 0.1 }), row({ freight: 0.2 })];
    expect(grainPrintPages(rows, (r) => r).total.freight).toBe(0.3);
  });

  it("沒有資料就沒有頁", () => {
    expect(grainPrintPages([], (r: PrintAmounts) => r).pages).toEqual([]);
  });
});
