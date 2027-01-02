import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DEFAULT_MOISTURE_RATES } from "@/lib/calc";
import { buildExport } from "@/lib/export/build";
import { toXlsx } from "@/lib/export/xlsx";
import { parseGrainWorkbook } from "./excel";

const parse = (headers: string[], ...rows: (string | number | null)[][]) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("東石珍");
  ws.addRow(headers);
  for (const row of rows) ws.addRow(row);
  return parseGrainWorkbook(wb).rows.map((r) => [r.collectOverride, r.excel.collect]);
};

describe("匯入的「扣」", () => {
  it("原本的 Excel：收欄寫扣照舊", () => {
    expect(parse(["編號", "姓名", "公斤", "收"], [1, "甲", 10, "5/24扣"], [2, "乙", 10, 300])).toEqual([
      ["5/24扣", null],
      [null, 300],
    ]);
  });

  it("系統匯出的 Excel：收是 0、扣在另一欄", () => {
    expect(parse(["編號", "姓名", "公斤", "收", "扣"], [1, "甲", 10, 0, "5/24扣"], [2, "乙", 10, 300, null])).toEqual([
      ["5/24扣", 0],
      [null, 300],
    ]);
  });
});

describe("匯出再匯入", () => {
  it("含合計列的真實匯出檔，讀回來只有原本那幾筆，扣還在", async () => {
    const rec = {
      siteId: 1, code: "1", fileNo: null, name: "王小明", phone: null, address: null, kg: 1000, planKg: null, guideKg: null,
      fen: 0.5, deposit: 5000, collectOverride: null, roundingMode: null, intakeDate: null, moisture: null,
      plannedSellDate: null, sellToOverride: null, remarkOverride: null,
    };
    const sheets = buildExport({
      sites: [{ id: 1, name: "東石珍", weeklySheetName: "東石珍", sellTo: "東石", remarkMode: "farmer_phone", agentContact: null, roundingMode: "truncate" }],
      records: [rec, { ...rec, code: null, name: "陳大華", collectOverride: "5/24扣" }],
      rates: { interestPerFen: 4000, freightPerKg: 0.35 },
      moistureRates: DEFAULT_MOISTURE_RATES,
    });
    expect(sheets[1].totals?.[0]).toBe("合計");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await toXlsx(sheets));
    const { rows, sheets: read } = parseGrainWorkbook(wb);
    expect(read).toEqual(["東石珍"]);
    expect(rows.map((r) => [r.name, r.collectOverride, r.deposit])).toEqual([
      ["王小明", null, 5000],
      ["陳大華", "5/24扣", 5000],
    ]);
  });
});
