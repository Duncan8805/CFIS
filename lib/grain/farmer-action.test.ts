import { beforeEach, describe, expect, it, vi } from "vitest";

// 農民名冊的新增、修改（app/actions/farmers.ts）：資料庫和登入都是假的，只看檔號驗證與寫入的值
const h = vi.hoisted(() => ({ writes: [] as Record<string, unknown>[], db: {} as Record<string, unknown> }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: 7 }) }));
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
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [before] }) }) }),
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
