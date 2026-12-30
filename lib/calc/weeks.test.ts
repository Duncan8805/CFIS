import { describe, expect, it } from "vitest";
import { weeklyTotals } from "./weeks";

describe("weeklyTotals", () => {
  it("同一週（週一到週日）加在一起，依時間排序", () => {
    expect(
      weeklyTotals([
        { intakeDate: "2026-06-29", kg: 300 }, // 週一
        { intakeDate: "2026-06-28", kg: 200 }, // 週日，算前一週
        { intakeDate: "2026-06-22", kg: 100 },
      ]),
    ).toEqual([
      { label: "6/22", kg: 300 },
      { label: "6/29", kg: 300 },
    ]);
  });
  it("跨年照時間排，不照月份排", () => {
    expect(weeklyTotals([{ intakeDate: "2027-01-05", kg: 1 }, { intakeDate: "2026-12-22", kg: 2 }]).map((w) => w.label)).toEqual(["12/21", "1/4"]);
  });
  it("沒有日期或公斤的不算", () => {
    expect(weeklyTotals([{ intakeDate: null, kg: 5 }, { intakeDate: "2026-06-22", kg: null }])).toEqual([]);
  });
});
