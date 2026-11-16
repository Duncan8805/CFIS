import { describe, expect, it } from "vitest";
import { retention, summarizeFarmers, type FarmerRow } from "./retention";

const row = (farmerId: number | null, name: string, kg: number | null, siteId = 1): FarmerRow => ({ farmerId, name, kg, siteId });

describe("每位農民一筆", () => {
  it("同一位農民好幾列的公斤加起來，收購點取公斤最多的", () => {
    const m = summarizeFarmers([row(1, "王小明", 300, 1), row(1, "王小明", 900, 2), row(1, "王小明", 100, 1)]);
    expect(m.size).toBe(1);
    expect(m.get("#1")).toMatchObject({ kg: 1300, siteId: 2, name: "王小明", byName: false });
  });

  it("沒連到名冊的用姓名認；空白姓名不算", () => {
    const m = summarizeFarmers([row(null, " 李大同 ", 500), row(null, "李大同", 200), row(null, "  ", 999)]);
    expect([...m.keys()]).toEqual(["李大同"]);
    expect(m.get("李大同")).toMatchObject({ kg: 700, byName: true });
  });
});

describe("農民留存", () => {
  const prev = [row(1, "回來的", 1000), row(2, "沒來的大戶", 5000), row(3, "沒來的小戶", 200), row(4, "還沒填", 800)];
  const cur = [row(1, "回來的", 1200), row(4, "還沒填", null), row(5, "新來的", 700)];

  it("分成回來、還沒填、沒來、新來", () => {
    const r = retention(prev, cur);
    expect(r.retained.map((f) => f.name)).toEqual(["回來的"]);
    expect(r.pending.map((f) => f.name)).toEqual(["還沒填"]);
    expect(r.churned.map((f) => f.name)).toEqual(["沒來的大戶", "沒來的小戶"]);
    expect(r.joined.map((f) => f.name)).toEqual(["新來的"]);
    expect(r).toMatchObject({ prevCount: 4, curCount: 2, rate: 0.25 });
  });

  it("公斤：沒來的算上一期的量，新來的算這一期的量", () => {
    const r = retention(prev, cur);
    expect(r).toMatchObject({ prevKg: 7000, churnedKg: 5200, joinedKg: 700, retainedPrevKg: 1000, retainedCurKg: 1200 });
  });

  it("沒來的照上一期公斤由大到小排", () => {
    expect(retention(prev, cur).churned.map((f) => f.kg)).toEqual([5000, 200]);
  });

  it("上一期公斤是 0 的不算上一期有來，這一期有公斤就算新來", () => {
    const r = retention([row(1, "上期空白列", null), row(2, "老農", 500)], [row(1, "上期空白列", 300), row(2, "老農", 500)]);
    expect(r.prevCount).toBe(1);
    expect(r.joined.map((f) => f.name)).toEqual(["上期空白列"]);
    expect(r.rate).toBe(1);
  });

  it("依上一期的收購點分開算", () => {
    const r = retention(
      [row(1, "甲", 100, 1), row(2, "乙", 100, 1), row(3, "丙", 100, 2)],
      [row(1, "甲", 100, 1), row(3, "丙", null, 2)],
    );
    expect(r.bySite).toEqual([
      { siteId: 1, prev: 2, retained: 1, pending: 0, churned: 1 },
      { siteId: 2, prev: 1, retained: 0, pending: 1, churned: 0 },
    ]);
  });

  it("換收購點繳的農民算回來，不算流失", () => {
    const r = retention([row(1, "甲", 100, 1)], [row(1, "甲", 100, 2)]);
    expect(r.retained).toHaveLength(1);
    expect(r.churned).toHaveLength(0);
  });

  it("用姓名比對的人數另外算", () => {
    const r = retention([row(null, "沒檔號", 100), row(1, "有檔號", 100)], [row(null, "沒檔號", 100), row(null, "新的沒檔號", 50)]);
    expect(r.byNameCount).toBe(2);
    expect(r.retained.map((f) => f.name)).toEqual(["沒檔號"]);
  });

  it("上一期沒有人時，留存率是空的", () => {
    expect(retention([], [row(1, "甲", 100)]).rate).toBeNull();
  });
});
