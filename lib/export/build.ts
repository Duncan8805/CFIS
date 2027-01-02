import {
  calcGrain,
  calcWeekly,
  effectiveRoundingMode,
  weeklyRemark,
  type GrainRates,
  type MoistureRate,
  type RemarkMode,
  type RoundingMode,
} from "@/lib/calc";

/**
 * 匯出 Excel 用：把一整期的資料排成一張張工作表（純資料，不碰 exceljs，方便測試）。
 *   總表 → 每個收購點一列
 *   每個有資料的收購點各兩張：公糧（跟公糧表同樣的欄位，利、運費、先付、收都算好）、週報表
 * 數字就是畫面上看到的數字，計算跟公糧表、週報表用同一套 lib/calc。
 */

export type ColumnType = "text" | "int" | "decimal" | "date";
export type Cell = string | number | null;

export interface ExportSheet {
  name: string;
  columns: { header: string; type: ColumnType; width: number }[];
  rows: Cell[][];
  /** 最後一列合計；沒有就不加 */
  totals?: Cell[];
}

export interface ExportSite {
  id: number;
  name: string;
  weeklySheetName: string;
  sellTo: string;
  remarkMode: RemarkMode;
  agentContact: string | null;
  roundingMode: RoundingMode;
}

export interface ExportRecord {
  siteId: number;
  code: string | null;
  fileNo: string | null;
  name: string;
  phone: string | null;
  address: string | null;
  kg: number | null;
  planKg: number | null;
  guideKg: number | null;
  fen: number | null;
  deposit: number | null;
  collectOverride: string | null;
  roundingMode: RoundingMode | null;
  intakeDate: string | null;
  moisture: number | null;
  plannedSellDate: string | null;
  sellToOverride: string | null;
  remarkOverride: string | null;
}

export interface ExportInput {
  sites: ExportSite[];
  /** 已經照收購點、列的順序排好 */
  records: ExportRecord[];
  rates: GrainRates;
  moistureRates: MoistureRate[];
}

const col = (header: string, type: ColumnType, width: number) => ({ header, type, width });

// 金額加總用整數分（×100）避免浮點誤差
const add = (a: number, b: number) => Math.round((a + b) * 100) / 100;

const FORBIDDEN = ["\\", "/", "?", "*", "[", "]", ":"];

/** Excel 工作表名稱：最多 31 個字、不能有 \ / ? * [ ] :，同一本裡不能重複 */
export function sheetName(raw: string, used: Set<string>): string {
  let clean = raw;
  for (const ch of FORBIDDEN) clean = clean.split(ch).join(" ");
  const base = clean.trim().slice(0, 31) || "工作表";
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const suffix = `(${n})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

export function buildExport(input: ExportInput): ExportSheet[] {
  const used = new Set<string>();
  const summary: ExportSheet = {
    name: sheetName("總表", used),
    columns: [
      col("收購點", "text", 14),
      col("筆數", "int", 8),
      col("公斤", "int", 12),
      col("分", "decimal", 10),
      col("利", "decimal", 12),
      col("運費", "decimal", 12),
      col("先付", "decimal", 12),
      col("入簿", "int", 12),
      col("收", "decimal", 12),
      col("入簿未填筆數", "int", 14),
    ],
    rows: [],
  };
  const sheets: ExportSheet[] = [summary];
  const grand = { count: 0, kg: 0, fen: 0, interest: 0, freight: 0, prepaid: 0, deposit: 0, collect: 0, missing: 0 };

  for (const site of input.sites) {
    const records = input.records.filter((r) => r.siteId === site.id);
    if (!records.length) continue;

    const grain: ExportSheet = {
      name: sheetName(site.name, used),
      columns: [
        col("編號", "text", 8),
        col("檔號", "text", 12),
        col("姓名", "text", 12),
        col("電話", "text", 24),
        col("地址", "text", 36),
        col("計畫收購", "int", 10),
        col("輔導收購", "int", 10),
        col("公斤", "int", 10),
        col("分", "decimal", 9),
        col("利", "decimal", 10),
        col("運費", "decimal", 10),
        col("先付", "decimal", 10),
        col("入簿", "int", 10),
        col("收", "decimal", 10),
        // 放最後面：匯入是照標題找欄位
        col("扣", "text", 10),
      ],
      rows: [],
    };
    const weekly: ExportSheet = {
      name: sheetName(`週報表 ${site.weeklySheetName}`, used),
      columns: [
        col("姓名", "text", 12),
        col("公斤", "int", 10),
        col("濕穀進儲日期", "date", 14),
        col("水分", "int", 8),
        col("折算率", "decimal", 9),
        col("濕穀數量", "decimal", 11),
        col("預定繳售日期", "date", 14),
        col("預計繳售公糧業者", "text", 18),
        col("備註", "text", 28),
      ],
      rows: [],
    };

    const t = { count: 0, kg: 0, fen: 0, interest: 0, freight: 0, prepaid: 0, deposit: 0, collect: 0, missing: 0, wet: 0 };
    for (const r of records) {
      const c = calcGrain(
        { kg: r.kg, fen: r.fen, deposit: r.deposit, collectOverride: r.collectOverride },
        input.rates,
        effectiveRoundingMode(r.roundingMode, site.roundingMode),
      );
      // 有扣的收是 0。其他入簿還沒填的「收」留空白，跟總覽、報表的算法一致（不把 −先付 當成應收）
      const collect = r.deposit === null && !c.collectText ? null : c.collect;
      grain.rows.push([
        r.code,
        r.fileNo,
        r.name,
        r.phone,
        r.address,
        r.planKg,
        r.guideKg,
        r.kg,
        r.fen,
        c.interest,
        c.freight,
        c.prepaid,
        r.deposit,
        collect,
        c.collectText,
      ]);

      const wk = calcWeekly({ kg: r.kg, moisture: r.moisture }, input.moistureRates);
      weekly.rows.push([
        r.name,
        r.kg,
        r.intakeDate,
        r.moisture,
        wk.rate || null,
        wk.wetQuantity,
        r.plannedSellDate,
        r.sellToOverride ?? site.sellTo,
        weeklyRemark({ mode: site.remarkMode, farmerPhone: r.phone, agentContact: site.agentContact, override: r.remarkOverride }),
      ]);

      t.count++;
      t.kg += r.kg ?? 0;
      t.fen = add(t.fen, r.fen ?? 0);
      t.interest = add(t.interest, c.interest);
      t.freight = add(t.freight, c.freight);
      t.prepaid = add(t.prepaid, c.prepaid);
      if (r.deposit === null) t.missing++;
      else {
        t.deposit += r.deposit;
        t.collect = add(t.collect, c.collect);
      }
      t.wet = add(t.wet, wk.wetQuantity ?? 0);
    }

    grain.totals = ["合計", null, `${t.count} 筆`, null, null, null, null, t.kg, t.fen, t.interest, t.freight, t.prepaid, t.deposit, t.collect, null];
    weekly.totals = ["合計", t.kg, null, null, null, t.wet, null, null, null];
    summary.rows.push([site.name, t.count, t.kg, t.fen, t.interest, t.freight, t.prepaid, t.deposit, t.collect, t.missing]);
    sheets.push(grain, weekly);

    grand.count += t.count;
    grand.kg += t.kg;
    grand.deposit += t.deposit;
    grand.missing += t.missing;
    for (const k of ["fen", "interest", "freight", "prepaid", "collect"] as const) grand[k] = add(grand[k], t[k]);
  }

  summary.totals = ["合計", grand.count, grand.kg, grand.fen, grand.interest, grand.freight, grand.prepaid, grand.deposit, grand.collect, grand.missing];
  return sheets;
}
