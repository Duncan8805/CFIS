import { describe, expect, it, vi } from "vitest";

// 新增期別不帶農民名單（就算舊畫面送了 carryRoster 也一樣）
const h = vi.hoisted(() => ({ inserts: [] as { table: unknown; values: Record<string, unknown> }[] }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: () => {}, set: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({ requireAdmin: async () => ({ id: 7 }), requireUser: async () => ({ id: 7 }) }));
vi.mock("@/lib/data/settings", () => ({ getCalcSettings: async () => ({ moistureRates: [] }) }));
vi.mock("@/lib/data/period", () => ({
  PERIOD_COOKIE: "cfis_period",
  getLatestPeriod: async () => ({ id: 1, rocYear: 115, term: 1 }),
  periodLabel: () => "",
}));
vi.mock("@/lib/db", async () => ({
  schema: await import("@/lib/db/schema"),
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => (h.inserts.push({ table, values }), { $returningId: async () => [{ id: 2 }] }),
    }),
  }),
}));

import { createPeriod } from "@/app/actions/periods";
import { auditLogs, periods } from "@/lib/db/schema";

describe("新增期別", () => {
  it("只寫期別和修改紀錄，不寫公糧、週報表", async () => {
    const input = { rocYear: 115, term: 2 as const, interestPerFen: 4000, freightPerKg: 0.35, planKgPerHa: null, guideKgPerHa: null };
    expect(await createPeriod({ ...input, carryRoster: true } as never)).toEqual({ ok: true, data: { id: 2 } });
    expect(h.inserts.map((i) => i.table)).toEqual([periods, auditLogs]);
    expect(h.inserts[0].values).not.toHaveProperty("carryRoster");
  });
});
