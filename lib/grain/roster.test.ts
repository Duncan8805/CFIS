import { describe, expect, it } from "vitest";
import { carryOverRows, previousPeriod, type RosterSource } from "./roster";

const src = (over: Partial<RosterSource>): RosterSource => ({
  id: 1,
  siteId: 1,
  seq: 1,
  farmerId: 10,
  code: "1",
  fileNo: "Q11101404",
  name: "王小明",
  phone: "0912345678",
  address: "嘉義縣",
  kg: 1000,
  fen: 0.5,
  roundingMode: null,
  ...over,
});

describe("上一期是哪一期", () => {
  const periods = [
    { id: 3, rocYear: 115, term: 2 },
    { id: 2, rocYear: 115, term: 1 },
    { id: 1, rocYear: 114, term: 2 },
  ];

  it("同一年第 2 期的上一期是第 1 期；第 1 期的上一期是前一年第 2 期", () => {
    expect(previousPeriod({ rocYear: 115, term: 2 }, periods)?.id).toBe(2);
    expect(previousPeriod({ rocYear: 115, term: 1 }, periods)?.id).toBe(1);
  });

  it("中間缺期別時，取前面最近的一期", () => {
    expect(previousPeriod({ rocYear: 117, term: 1 }, periods)?.id).toBe(3);
  });

  it("最早的一期沒有上一期", () => {
    expect(previousPeriod({ rocYear: 114, term: 2 }, periods)).toBeNull();
    expect(previousPeriod({ rocYear: 115, term: 1 }, [])).toBeNull();
  });
});

describe("帶入上一期名單", () => {
  it("帶姓名、檔號、電話、地址；公斤、面積、入簿不帶", () => {
    const [row] = carryOverRows([src({})]);
    expect(row).toEqual({
      siteId: 1,
      seq: 1,
      farmerId: 10,
      code: "1",
      fileNo: "Q11101404",
      name: "王小明",
      phone: "0912345678",
      address: "嘉義縣",
      roundingMode: null,
    });
    expect(row).not.toHaveProperty("kg");
    expect(row).not.toHaveProperty("fen");
    expect(row).not.toHaveProperty("deposit");
  });

  it("上一期沒來的（沒有公斤也沒有面積）、沒有姓名的不帶", () => {
    const rows = carryOverRows([
      src({ id: 1, name: "有公斤", kg: 500, fen: null }),
      src({ id: 2, seq: 2, name: "只有面積", kg: null, fen: 0.3 }),
      src({ id: 3, seq: 3, name: "都沒有", kg: null, fen: null }),
      src({ id: 4, seq: 4, name: "都是零", kg: 0, fen: 0 }),
      src({ id: 5, seq: 5, name: "  ", kg: 900 }),
    ]);
    expect(rows.map((r) => r.name)).toEqual(["有公斤", "只有面積"]);
  });

  it("各收購點照原本的順序，列號從 1 重新編", () => {
    const rows = carryOverRows([
      src({ id: 3, siteId: 2, seq: 7, name: "乙2" }),
      src({ id: 1, siteId: 1, seq: 5, name: "甲2" }),
      src({ id: 2, siteId: 1, seq: 2, name: "甲1" }),
      src({ id: 9, siteId: 1, seq: 3, name: "沒來", kg: null, fen: null }),
      src({ id: 4, siteId: 2, seq: 1, name: "乙1" }),
    ]);
    expect(rows.map((r) => [r.siteId, r.seq, r.name])).toEqual([
      [1, 1, "甲1"],
      [1, 2, "甲2"],
      [2, 1, "乙1"],
      [2, 2, "乙2"],
    ]);
  });

  it("這一期已經有資料的收購點跳過，不會重複帶", () => {
    const rows = carryOverRows([src({ siteId: 1 }), src({ id: 2, siteId: 2 })], new Set([1]));
    expect(rows.map((r) => r.siteId)).toEqual([2]);
  });

  it("個別紀錄的捨入方式跟著人走", () => {
    expect(carryOverRows([src({ roundingMode: "none" })])[0].roundingMode).toBe("none");
  });
});
