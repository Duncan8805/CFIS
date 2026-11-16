import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { ExportSheet } from "./build";
import { toXlsx } from "./xlsx";

describe("產生 .xlsx", () => {
  it("寫出來的檔案用 Excel 格式讀回來，內容一樣", async () => {
    const sheets: ExportSheet[] = [
      {
        name: "東石珍",
        columns: [
          { header: "姓名", type: "text", width: 12 },
          { header: "公斤", type: "int", width: 10 },
          { header: "運費", type: "decimal", width: 10 },
          { header: "進儲日期", type: "date", width: 14 },
        ],
        rows: [
          ["王小明", 1000, 350.5, "2026-06-28"],
          ["電話開頭是零", null, null, null],
        ],
        totals: ["合計", 1000, 350.5, null],
      },
      { name: "週報表 東石珍", columns: [{ header: "備註", type: "text", width: 20 }], rows: [["0912345678"]] },
    ];

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await toXlsx(sheets));

    expect(wb.worksheets.map((w) => w.name)).toEqual(["東石珍", "週報表 東石珍"]);
    const ws = wb.getWorksheet("東石珍")!;
    expect(ws.getRow(1).values).toEqual([undefined, "姓名", "公斤", "運費", "進儲日期"]);
    expect(ws.getCell("A2").value).toBe("王小明");
    expect(ws.getCell("B2").value).toBe(1000);
    expect(ws.getCell("C2").value).toBe(350.5);
    // 日期是真的 Excel 日期（不是文字），而且是當天
    expect((ws.getCell("D2").value as Date).toISOString()).toBe("2026-06-28T00:00:00.000Z");
    expect(ws.getCell("B3").value).toBeNull();
    expect(ws.getCell("A4").value).toBe("合計");
    expect(ws.rowCount).toBe(4);
    // 電話是文字，開頭的 0 不會不見
    expect(wb.getWorksheet("週報表 東石珍")!.getCell("A2").value).toBe("0912345678");
  });
});
