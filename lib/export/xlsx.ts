import type { ExportSheet } from "./build";

const NUM_FMT = { int: "#,##0", decimal: "#,##0.####", date: "yyyy/m/d", text: "@" } as const;

/** 把整理好的工作表資料做成 .xlsx 的內容（exceljs 用到時才載入，不拖慢其他頁面） */
export async function toXlsx(sheets: ExportSheet[]): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = sheet.columns.map((c) => ({ header: c.header, width: c.width, style: { numFmt: NUM_FMT[c.type] } }));
    ws.getRow(1).font = { bold: true };
    const toCell = (value: string | number | null, i: number) =>
      // Excel 日期沒有時區；exceljs 用 UTC 午夜表示那一天
      sheet.columns[i].type === "date" && typeof value === "string" ? new Date(`${value}T00:00:00Z`) : value;
    for (const row of sheet.rows) ws.addRow(row.map(toCell));
    if (sheet.totals) {
      const total = ws.addRow(sheet.totals.map(toCell));
      total.font = { bold: true };
      total.eachCell({ includeEmpty: true }, (cell) => {
        cell.border = { top: { style: "thin" } };
      });
    }
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
