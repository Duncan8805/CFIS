import { describe, expect, it } from "vitest";
import { DEFAULT_MOISTURE_RATES } from "@/lib/calc";
import { buildExport, sheetName, type ExportRecord, type ExportSite } from "./build";

const site = (over: Partial<ExportSite> = {}): ExportSite => ({
  id: 1,
  name: "東石珍",
  weeklySheetName: "東石珍",
  sellTo: "東石",
  remarkMode: "farmer_phone",
  agentContact: null,
  roundingMode: "truncate",
  ...over,
});

const rec = (over: Partial<ExportRecord> = {}): ExportRecord => ({
  siteId: 1,
  code: "1",
  fileNo: "Q11101404",
  name: "王小明",
  phone: "0912345678",
  address: "嘉義縣",
  kg: 1000,
  planKg: 800,
  guideKg: 200,
  fen: 0.5,
  deposit: 5000,
  collectOverride: null,
  roundingMode: null,
  intakeDate: "2026-06-28",
  moisture: 26,
  plannedSellDate: "2026-07-05",
  sellToOverride: null,
  remarkOverride: null,
  ...over,
});

const input = (records: ExportRecord[], sites = [site()]) => ({
  sites,
  records,
  rates: { interestPerFen: 4000, freightPerKg: 0.35 },
  moistureRates: DEFAULT_MOISTURE_RATES,
});

describe("匯出 Excel 的工作表", () => {
  it("總表、公糧、週報表各一張；沒有資料的收購點不出", () => {
    const sheets = buildExport(input([rec()], [site(), site({ id: 2, name: "朴子阿財", weeklySheetName: "朴子阿財" })]));
    expect(sheets.map((s) => s.name)).toEqual(["總表", "東石珍", "週報表 東石珍"]);
  });

  it("公糧那一列的利、運費、先付、收跟公糧表的公式一樣", () => {
    const [, grain] = buildExport(input([rec()]));
    // 利 0.5×4000=2000、運費 1000×0.35=350、先付 1650、收 5000−1650=3350
    expect(grain.rows[0]).toEqual(["1", "Q11101404", "王小明", "0912345678", "嘉義縣", 800, 200, 1000, 0.5, 2000, 350, 1650, 5000, 3350, null]);
    expect(grain.totals?.slice(7)).toEqual([1000, 0.5, 2000, 350, 1650, 5000, 3350, null]);
  });

  it("每一列的欄位數跟標題一樣多", () => {
    for (const s of buildExport(input([rec(), rec({ deposit: null })]))) {
      for (const row of [...s.rows, ...(s.totals ? [s.totals] : [])]) expect(row).toHaveLength(s.columns.length);
    }
  });

  it("有扣的收是 0、扣欄寫原文字；入簿沒填（沒扣）就留空白", () => {
    const [summary, grain] = buildExport(input([rec({ collectOverride: "5/24扣" }), rec({ deposit: null }), rec()]));
    expect(grain.columns[14].header).toBe("扣");
    expect(grain.rows.map((r) => r[13])).toEqual([0, null, 3350]);
    expect(grain.rows.map((r) => r[14])).toEqual(["5/24扣", null, null]);
    expect(grain.totals?.[13]).toBe(3350);
    expect(summary.rows[0]).toEqual(["東石珍", 3, 3000, 1.5, 6000, 1050, 4950, 10000, 3350, 1]);
  });

  it("有扣、入簿空白的收也是 0", () => {
    const [, grain] = buildExport(input([rec({ collectOverride: "扣", deposit: null })]));
    expect(grain.rows[0].slice(12)).toEqual([null, 0, "扣"]);
  });

  it("不捨去的收購點保留小數，個別紀錄可以自己指定", () => {
    const [, grain] = buildExport(
      input([rec({ kg: 5, fen: 0 }), rec({ kg: 5, fen: 0, roundingMode: "truncate" })], [site({ roundingMode: "none" })]),
    );
    expect(grain.rows.map((r) => r[10])).toEqual([1.75, 1]);
  });

  it("週報表：折算率、濕穀數量照水分算，繳售業者與備註用收購點的預設或各筆的覆寫", () => {
    const sheets = buildExport(
      input(
        [rec(), rec({ moisture: null, sellToOverride: "朴子", remarkOverride: "自己來" })],
        [site({ remarkMode: "agent_contact", agentContact: "珍0910163244" })],
      ),
    );
    const weekly = sheets[2];
    expect(weekly.rows[0].slice(0, 4)).toEqual(["王小明", 1000, "2026-06-28", 26]);
    expect(weekly.rows[0][4]).toBeGreaterThan(0);
    expect(weekly.rows[0][5]).toBeGreaterThan(1000);
    expect(weekly.rows[0].slice(6)).toEqual(["2026-07-05", "東石", "珍0910163244"]);
    // 沒有水分 → 折算率、濕穀數量空白
    expect(weekly.rows[1].slice(4)).toEqual([null, null, "2026-07-05", "朴子", "自己來"]);
  });

  it("總表的合計是各收購點相加", () => {
    const sites = [site(), site({ id: 2, name: "朴子阿財", weeklySheetName: "朴子阿財" })];
    const [summary] = buildExport(input([rec(), rec({ siteId: 2, kg: 2000 })], sites));
    expect(summary.totals).toEqual(["合計", 2, 3000, 1, 4000, 1050, 2950, 10000, 7050, 0]);
  });
});

describe("工作表名稱", () => {
  it("拿掉 Excel 不允許的字元、最多 31 個字", () => {
    const used = new Set<string>();
    expect(sheetName("東石/珍[1]:A", used)).toBe("東石 珍 1  A");
    expect(sheetName("很".repeat(40), used)).toHaveLength(31);
  });

  it("重複的名稱加上編號", () => {
    const used = new Set<string>();
    expect([sheetName("東石", used), sheetName("東石", used), sheetName("東石", used)]).toEqual(["東石", "東石(2)", "東石(3)"]);
  });
});
