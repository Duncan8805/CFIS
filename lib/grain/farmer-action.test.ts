import { beforeEach, describe, expect, it, vi } from "vitest";

// 農民名冊的新增、修改（app/actions/farmers.ts）：資料庫和登入都是假的，只看檔號驗證與寫入的值
const h = vi.hoisted(() => ({ writes: [] as Record<string, unknown>[], db: {} as Record<string, unknown> }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: 7 }), requireEditor: async () => ({ id: 7 }) }));
vi.mock("@/lib/data/settings", () => ({ getCalcSettings: async () => ({}) }));
vi.mock("@/lib/data/farmers", () => ({ farmerHistory: async () => [] }));
vi.mock("@/lib/data/period", () => ({ getLatestPeriod: async () => ({ id: 1, closedAt: null }) }));
vi.mock("@/lib/db", async () => ({ schema: await import("@/lib/db/schema"), getDb: () => h.db }));

import { createFarmer, updateFarmer } from "@/app/actions/farmers";

const input = (fileNo: string) => ({ fileNo, name: "王測試", phone: "", address: "" });

beforeEach(() => {
  h.writes = [];
  const before = { id: 5, fileNo: null, name: "王測試", phone: null, address: null };
  const db = {
    insert: () => ({ values: (v: Record<string, unknown>) => (h.writes.push(v), { $returningId: async () => [{ id: 5 }] }) }),
    update: () => ({ set: (v: Record<string, unknown>) => (h.writes.push(v), { where: async () => {} }) }),
    select: (cols?: unknown) => ({
      from: () => ({ where: () => (cols ? Promise.resolve([{ n: 1 }]) : { limit: async () => [before] }) }),
    }),
    transaction: async (run: (tx: unknown) => Promise<void>) => run(db),
  };
  h.db = db;
});

describe("農民名冊存檔號", () => {
  it.each([
    ["Q11101404", "Q11101404"],
    ["q020000an", "Q020000AN"],
    ["ｑ０２００００ＡＮ ", "Q020000AN"],
    ["Q0200000AN", "Q0200000AN"],
    ["", null],
  ])("「%s」新增和修改都可以存", async (typed, stored) => {
    expect(await createFarmer(input(typed))).toEqual({ ok: true, data: { id: 5 } });
    expect(h.writes[0]).toMatchObject({ fileNo: stored });
    h.writes = [];
    expect((await updateFarmer(5, input(typed), false)).ok).toBe(true);
    if (stored) expect(h.writes[0]).toEqual({ fileNo: stored });
  });

  it.each(["Q020000A", "Q02000000AN", "1020000AN", "Q020000-N"])("「%s」擋下，不寫入", async (typed) => {
    const error = "檔號是 1 個英文字母，後面接 8 或 9 碼英文或數字，例如 Q11101404";
    expect(await createFarmer(input(typed))).toEqual({ ok: false, error });
    expect(await updateFarmer(5, input(typed), false)).toEqual({ ok: false, error });
    expect(h.writes).toEqual([]);
  });
});

describe("地主電話", () => {
  const withLandlord = (landlordPhone: string, over = {}) => ({ ...input(""), landlordPhone, ...over });

  it("全形轉半形、好幾支用 /；空白存 null", async () => {
    await createFarmer(withLandlord(" ０９１２３４５６７８/０５２３７０００００ "));
    expect(h.writes[0]).toMatchObject({ landlordPhone: "0912345678/0523700000" });
    h.writes = [];
    await createFarmer(withLandlord("  "));
    expect(h.writes[0]).toMatchObject({ landlordPhone: null });
  });

  it("超過 100 字擋下", async () => {
    expect((await createFarmer(withLandlord("1".repeat(101)))).ok).toBe(false);
    expect(h.writes).toEqual([]);
  });

  it("只改地主電話：就算要求更新本期，也不寫公糧紀錄；稽核有記", async () => {
    expect(await updateFarmer(5, withLandlord("0911"), true, 1)).toEqual({ ok: true, data: { updatedRecords: 0 } });
    expect(h.writes).toEqual([
      { landlordPhone: "0911" },
      expect.objectContaining({ action: "update", changes: { landlordPhone: { from: undefined, to: "0911" }, appliedToRecords: 0 } }),
    ]);
  });
});

describe("改名冊同時更新本期紀錄", () => {
  it("公糧紀錄不會收到地主電話", async () => {
    await updateFarmer(5, { ...input(""), phone: "0922", landlordPhone: "0911" }, true, 1);
    expect(h.writes[0]).toEqual({ phone: "0922", landlordPhone: "0911" });
    expect(h.writes[1]).toEqual({ phone: "0922", updatedBy: 7 });
  });

  it.each([2, undefined])("確認框上的期別（%s）跟作業中的不同：拒絕，名冊也不改", async (periodId) => {
    const r = await updateFarmer(5, { ...input(""), phone: "0922" }, true, periodId);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("重新整理") });
    expect(h.writes).toEqual([]);
  });
});
