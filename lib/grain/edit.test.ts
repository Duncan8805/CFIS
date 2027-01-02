import { describe, expect, it } from "vitest";
import type { FarmerDto } from "@/lib/data/farmers";
import { autoFill, markUnsure } from "./edit";
import { totalKg, type EditableField, type GrainRecordDto } from "./fields";

const farmer: FarmerDto = { id: 1, fileNo: "Q11101404", name: "王小明", phone: "0912", address: "嘉義縣" };
const sources = {
  byFileNo: new Map([[farmer.fileNo!, farmer]]),
  byName: new Map([[farmer.name, farmer]]),
  planKgPerHa: 4000,
  guideKgPerHa: 2000,
};
/** 舊資料：只有公斤，計畫、輔導空白 */
const record: GrainRecordDto = {
  id: 1, seq: 1, farmerId: 1, fileNo: "Q11101404", code: null, name: "王小明", phone: null, address: null,
  kg: 1234, planKg: null, guideKg: null, fen: 0.5, deposit: null, collectOverride: null, roundingMode: null,
};

describe("自動帶入只在值真的改變時", () => {
  it("分原值重送：不產生計畫、輔導，公斤不變", () => {
    const { patch } = autoFill(record, { fen: 0.5 }, sources);
    expect(patch).toEqual({ fen: 0.5 });
    const after = { ...record, ...patch };
    expect(totalKg(after.planKg, after.guideKg, after.kg)).toBe(1234);
  });

  it("姓名、檔號原值重送：不帶入電話、地址", () => {
    expect(autoFill(record, { name: "王小明" }, sources).patch).toEqual({ name: "王小明" });
    expect(autoFill(record, { fileNo: "Q11101404" }, sources)).toEqual({ patch: { fileNo: "Q11101404" }, message: null });
  });

  it("真的改了照舊帶入", () => {
    expect(autoFill(record, { fen: 1 }, sources).patch).toEqual({ fen: 1, planKg: 4000, guideKg: 2000 });
    expect(autoFill({ ...record, name: "" }, { name: "王小明" }, sources).patch).toEqual({ name: "王小明", phone: "0912", address: "嘉義縣" });
    expect(autoFill({ ...record, fileNo: null }, { fileNo: "Q11101404" }, sources).patch).toMatchObject({ phone: "0912" });
  });
});

describe("手機版下次要再送的欄位", () => {
  const initial = { fen: "0.5", name: "王小明" } as Record<EditableField, string>;

  it("不知道有沒有存到才記", () => {
    const unsure = new Set<EditableField>();
    markUnsure(unsure, [["fen", "abc"]], initial, false);
    expect([...unsure]).toEqual([]);
    markUnsure(unsure, [["fen", "1"]], initial, true);
    expect([...unsure]).toEqual(["fen"]);
  });

  it("改回原值後被明確拒絕：不再送", () => {
    const unsure = new Set<EditableField>(["fen"]);
    markUnsure(unsure, [["fen", "0.5"]], initial, false);
    expect([...unsure]).toEqual([]);
  });
});
