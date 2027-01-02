import { beforeEach, describe, expect, it, vi } from "vitest";

// requireEditor 本身、以及「最後一位管理員不能改成只能看」
const h = vi.hoisted(() => ({ role: "viewer", admins: 0, writes: [] as unknown[] }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "token" }) }) }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("react", () => ({ cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/db", async () => {
  const db = {
    select: (cols: Record<string, unknown>) => ({
      from: () => ({
        innerJoin: () => ({ where: () => ({ limit: async () => [{ id: 1, username: "u", displayName: "U", role: h.role }] }) }),
        where: async () => (cols.n ? [{ n: h.admins }] : []),
      }),
    }),
    transaction: async () => h.writes.push("tx"),
  };
  return { schema: await import("@/lib/db/schema"), getDb: () => db };
});

import { requireEditor } from "@/lib/auth/session";
import { updateUser } from "@/app/actions/settings";

beforeEach(() => {
  h.writes = [];
});

describe("requireEditor", () => {
  it.each([
    ["viewer", false],
    ["staff", true],
    ["admin", true],
  ])("%s 可以修改：%s", async (role, can) => {
    h.role = role;
    expect((await requireEditor()) !== null).toBe(can);
  });
});

describe("權限改成只能看", () => {
  beforeEach(() => {
    h.role = "admin";
  });

  it("沒有其他管理員時擋下", async () => {
    h.admins = 0;
    expect(await updateUser({ id: 2, displayName: "甲", role: "viewer", active: true })).toEqual({
      ok: false,
      error: "至少要保留一位可以登入的管理員",
    });
    expect(h.writes).toEqual([]);
  });

  it("自己不能改成只能看", async () => {
    expect((await updateUser({ id: 1, displayName: "甲", role: "viewer", active: true })).ok).toBe(false);
  });

  it("還有其他管理員時可以", async () => {
    h.admins = 1;
    expect((await updateUser({ id: 2, displayName: "甲", role: "viewer", active: true })).ok).toBe(true);
    expect(h.writes).toEqual(["tx"]);
  });
});
