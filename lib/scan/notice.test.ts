import { describe, expect, it } from "vitest";
import { checkPatch, NoticeSchema, reviewNotice, type NoticeExtraction } from "./notice";

// 照使用者提供的那張範例單子（陳蔡彩鳳，115 年 2 期）
const sample = (over: Partial<NoticeExtraction> = {}): NoticeExtraction => ({
  isNotice: true,
  period: "115年2期",
  name: "陳蔡彩鳳",
  address: "嘉義縣鹿草鄉碧潭村１４鄰１２７－３號",
  fileNo: "Q11101404",
  rosterNo: "343",
  areaJaponica: 0.7347,
  areaIndica: 0,
  areaGlutinous: 0,
  planKg: 1837,
  guideKg: 1396,
  otherVarietyKg: 0,
  planKgPerHa: 2500,
  guideKgPerHa: 1900,
  phoneHandwritten: "3651088 / 0963514088",
  unclear: [],
  ...over,
});
const period = { planKgPerHa: 2500, guideKgPerHa: 1900 };
const perHa = { plan: 2500, guide: 1900 };

/** 辨識完、使用者還沒改之前畫面上會看到的所有提醒 */
const allChecks = (x: NoticeExtraction) => {
  const r = reviewNotice(x, period);
  return [...r.photoChecks, ...checkPatch(r.patch, r.perHa)];
};

describe("核定通知單辨識結果", () => {
  it("轉成一筆公糧資料：地址轉半形、電話整理成「/」分開", () => {
    const { patch, perHa } = reviewNotice(sample(), period);
    expect(patch).toEqual({
      name: "陳蔡彩鳳",
      fileNo: "Q11101404",
      code: "343",
      address: "嘉義縣鹿草鄉碧潭村14鄰127-3號",
      phone: "3651088/0963514088",
      fen: 0.7347,
      planKg: 1837,
      guideKg: 1396,
    });
    expect(perHa).toEqual({ plan: 2500, guide: 1900 });
  });

  it("數字都對得上時，只提醒電話是手寫的", () => {
    expect(allChecks(sample())).toEqual([{ severity: "warn", message: "電話是手寫辨識的，請特別對一下號碼。" }]);
  });

  it("檔號先整理大小寫和空白；格式還是不對就保留讀到的字，標成錯誤讓人改", () => {
    expect(reviewNotice(sample({ fileNo: "q 1110 1404" }), period).patch.fileNo).toBe("Q11101404");
    const r = reviewNotice(sample({ fileNo: "Q1110140" }), period);
    expect(r.patch.fileNo).toBe("Q1110140");
    expect(checkPatch(r.patch, r.perHa)[0]).toMatchObject({ severity: "error" });
  });

  it("10 碼檔號提醒確認不是身分證號，9 碼不提醒", () => {
    const warn = { severity: "warn", message: "檔號是 10 碼，請確認不是身分證號。" };
    expect(allChecks(sample({ fileNo: "Q100000001" }))).toContainEqual(warn);
    expect(allChecks(sample({ fileNo: "Q020000AN" }))).not.toContainEqual(warn);
  });

  it("單子上的每公頃數量跟這一期設定不同時提醒（可能是別期的單子）", () => {
    const { photoChecks } = reviewNotice(sample({ planKgPerHa: 2300, planKg: 1690 }), period);
    expect(photoChecks.some((c) => c.message.includes("是不是別一期的單子"))).toBe(true);
  });

  it("驗算用單子上印的每公頃數量；沒讀到才用這一期的設定", () => {
    expect(reviewNotice(sample({ planKgPerHa: 2300 }), period).perHa.plan).toBe(2300);
    expect(reviewNotice(sample({ planKgPerHa: null }), period).perHa.plan).toBe(2500);
  });

  it("秈、糯有數量時提醒", () => {
    const { photoChecks } = reviewNotice(sample({ areaIndica: 0.1, otherVarietyKg: 440 }), period);
    expect(photoChecks.some((c) => c.message.includes("秈或糯"))).toBe(true);
  });

  it("看不清楚的地方列出來", () => {
    expect(allChecks(sample({ unclear: ["檔號被橡皮筋壓到"] })).map((c) => c.message)).toContain("照片看不清楚：檔號被橡皮筋壓到");
  });

  it("不是核定通知單就不填任何欄位", () => {
    const r = reviewNotice(sample({ isNotice: false }), period);
    expect(r.patch).toEqual({});
    expect(r.photoChecks[0].severity).toBe("error");
  });

  it("電話太短的片段不要（手寫雜訊）", () => {
    expect(reviewNotice(sample({ phoneHandwritten: "10/24 0963514088" }), period).patch.phone).toBe("0963514088");
  });

  it("AI 回傳的格式照 schema 檢查", () => {
    expect(NoticeSchema.safeParse(sample()).success).toBe(true);
    expect(NoticeSchema.safeParse({ ...sample(), planKg: "1837" }).success).toBe(false);
  });
});

describe("檢查要新增的資料（使用者改過也會再檢查）", () => {
  const ok = { name: "陳蔡彩鳳", fileNo: "Q11101404", fen: 0.7347, planKg: 1837, guideKg: 1396 };

  it("都對得上就沒有提醒", () => {
    expect(checkPatch(ok, perHa)).toEqual([]);
  });

  it("面積和數量對不上時標成錯誤（例如把 0.7347 的 3 看成 8）", () => {
    const errors = checkPatch({ ...ok, fen: 0.7847 }, perHa).filter((c) => c.severity === "error");
    expect(errors.map((c) => c.message.slice(0, 4))).toEqual(["計畫收購", "輔導收購"]);
  });

  it("四捨五入差 1 公斤不算錯", () => {
    expect(checkPatch({ ...ok, planKg: 1836 }, perHa)).toEqual([]);
  });

  it("把讀錯的面積改回來，錯誤就消失", () => {
    expect(checkPatch({ ...ok, fen: 0.7847 }, perHa).length).toBeGreaterThan(0);
    expect(checkPatch({ ...ok, fen: 0.7347 }, perHa)).toEqual([]);
  });

  it("數量空白時，提醒照面積算應該是多少", () => {
    expect(checkPatch({ ...ok, guideKg: null }, perHa).map((c) => c.message)).toEqual(["沒有輔導收購；照面積算應該是 1,396。"]);
  });

  it("沒有姓名、面積是錯誤；沒有檔號只提醒", () => {
    const checks = checkPatch({ name: "", fileNo: null, fen: null }, perHa);
    expect(checks).toEqual([
      { severity: "error", message: "沒有姓名。" },
      { severity: "warn", message: "沒有檔號。" },
      { severity: "error", message: "沒有核定面積（稉）。" },
    ]);
  });

  it("這一期沒設定每公頃收購量時，不驗算數量", () => {
    expect(checkPatch({ ...ok, planKg: 1 }, { plan: null, guide: null })).toEqual([]);
  });
});
