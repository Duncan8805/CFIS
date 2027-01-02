import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/tidb-serverless";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 刪除期別：用真的 drizzle 產生 SQL，只把資料庫連線換成假的，記下每一句與交易結果
const h = vi.hoisted(() => ({
  log: [] as { sql: string; params: unknown[]; inTx: boolean }[],
  events: [] as string[],
  periods: [] as unknown[][],
  records: 0,
  fail: null as RegExp | null,
  failCommit: false,
  admin: true,
  cookie: undefined as string | undefined,
  cookieDeleted: false,
}));

const run = (inTx: boolean) => async (text: string, params: unknown[]) => {
  h.log.push({ sql: text, params, inTx });
  if (h.fail?.test(text)) throw new Error("foreign key constraint fails");
  if (/^select count/i.test(text)) return [[h.records]];
  if (/^select .* from `periods`/i.test(text)) return h.periods;
  return { rowsAffected: 1 };
};

vi.mock("next/cache", () => ({ revalidatePath: () => h.events.push("revalidate") }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (h.cookie === undefined ? undefined : { value: h.cookie }),
    delete: () => (h.cookieDeleted = true),
    set: () => {},
  }),
}));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => {
    if (!h.admin) throw new Error("只有管理員可以做這件事");
    return { id: 7 };
  },
  requireUser: async () => ({ id: 7 }),
}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const client = {
    execute: (t: string, p: unknown[]) => run(false)(t, p),
    begin: async () => ({
      execute: (t: string, p: unknown[]) => run(true)(t, p),
      commit: async () => {
        if (h.failCommit) throw new Error("fetch failed");
        h.events.push("commit");
      },
      rollback: async () => h.events.push("rollback"),
    }),
  };
  return { schema, getDb: () => drizzle({ client: client as never, schema }) };
});

import { deletePeriod } from "@/app/actions/periods";
import { periods } from "@/lib/db/schema";

const row = (id: number, term: number, closedAt: string | null = null) => {
  const values: Record<string, unknown> = { id, rocYear: 115, term, closedAt, createdAt: "2026-01-01 00:00:00", updatedAt: "2026-01-01 00:00:00" };
  return Object.keys(getTableColumns(periods)).map((k) => values[k] ?? null);
};
const writes = () => h.log.filter((q) => /^(insert|update|delete)/i.test(q.sql));

beforeEach(() => {
  Object.assign(h, { log: [], events: [], periods: [row(1, 1), row(2, 2)], records: 3, fail: null, failCommit: false, admin: true, cookie: undefined, cookieDeleted: false });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const refused = async (promise: ReturnType<typeof deletePeriod>, message: string) => {
  await expect(promise).resolves.toEqual({ ok: false, error: expect.stringContaining(message) });
  expect(writes()).toEqual([]);
  expect(h.events).toEqual(["rollback"]);
};

describe("刪除期別", () => {
  it("不是管理員：擋下，沒有碰資料庫", async () => {
    h.admin = false;
    await expect(deletePeriod(1, 3, "115-1")).rejects.toThrow("管理員");
    expect(h.log).toEqual([]);
  });

  it("資料型別不對：擋下", async () => {
    for (const args of [[1.5, 3, "x"], [1, -1, "x"], [1, 1.5, "x"], [1, 3, null]] as const) {
      await expect(deletePeriod(...(args as unknown as [number, number, string]))).resolves.toMatchObject({ ok: false });
    }
    expect(h.log).toEqual([]);
  });

  it("找不到期別", () => refused(deletePeriod(99, 3, "115-1"), "找不到這個期別"));

  it("已結案", async () => {
    h.periods = [row(1, 1, "2026-06-30 00:00:00"), row(2, 2)];
    await refused(deletePeriod(1, 3, "115-1"), "結案");
  });

  it("只剩一期", async () => {
    h.periods = [row(1, 1)];
    await refused(deletePeriod(1, 3, "115-1"), "至少要保留一期");
  });

  it("筆數不符", () => refused(deletePeriod(1, 2, "115-1"), "現在 3 筆"));

  it("確認字錯：沒有任何寫入", () => refused(deletePeriod(1, 3, "115-2"), "115-1"));

  it.each(["115-1", " １１５－１ ", "115—1", "115 ー 1"])("確認字「%s」可以通過", async (text) => {
    await expect(deletePeriod(1, 3, text)).resolves.toEqual({ ok: true, data: null });
  });

  it("空期別不用確認字", async () => {
    h.records = 0;
    await expect(deletePeriod(1, 0, "")).resolves.toEqual({ ok: true, data: null });
  });

  it("鎖期別、數筆數、留底、刪除都在同一個交易，順序正確", async () => {
    await deletePeriod(1, 3, "115-1");
    expect(h.log.every((q) => q.inTx)).toBe(true);
    const label = (s: string) => `${s.match(/^(select count\(\*\)|select|insert into|delete from)/)![1]} ${s.match(/(?:from|into) `(\w+)`/)![1]}`;
    expect(h.log.map((q) => label(q.sql))).toEqual([
      "select periods",
      "select count(*) grain_records",
      "insert into audit_logs",
      "insert into audit_logs",
      "delete from weekly_entries",
      "delete from grain_records",
      "delete from periods",
    ]);
    expect(h.log[0].sql).toMatch(/order by `periods`.`id` asc for update$/);
    expect(h.log[1].sql).toMatch(/for update$/);
    // 公糧紀錄的每個欄位都有留底
    const archive = h.log[2].sql;
    const { grainRecords } = await import("@/lib/db/schema");
    for (const key of Object.keys(getTableColumns(grainRecords))) expect(archive).toContain(`'${key}', `);
    for (const key of ["intakeDate", "moisture", "plannedSellDate", "sellToOverride", "remarkOverride"]) expect(archive).toContain(`'${key}', `);
    expect(JSON.parse(h.log[3].params.find((p) => String(p).startsWith("{")) as string)).toMatchObject({ id: 1, rocYear: 115, records: 3 });
    expect(h.events).toEqual(["commit", "revalidate"]);
    if (process.env.SHOW_SQL) console.log(h.log.map((q) => `${q.sql}  -- ${JSON.stringify(q.params)}`).join("\n\n"));
  });

  it("寫到一半失敗：rollback，回「資料沒有變動」", async () => {
    h.fail = /^delete from `periods`/;
    await expect(deletePeriod(1, 3, "115-1")).resolves.toEqual({ ok: false, error: "刪除失敗，資料沒有變動，請再試一次" });
    expect(h.events).toEqual(["rollback"]);
    expect(h.cookieDeleted).toBe(false);
  });

  it("COMMIT 沒收到回覆：說不確定，並重新讀畫面", async () => {
    h.failCommit = true;
    h.cookie = "1";
    await expect(deletePeriod(1, 3, "115-1")).resolves.toEqual({ ok: false, error: "不確定有沒有刪掉，請重新整理這一頁確認。" });
    expect(h.events).toEqual(["rollback", "revalidate"]);
    expect(h.cookieDeleted).toBe(false);
  });

  it("刪掉的是記住的期別：清掉 cookie", async () => {
    h.cookie = "1";
    await deletePeriod(1, 3, "115-1");
    expect(h.cookieDeleted).toBe(true);
  });

  it("記住的是別的期別：cookie 不動", async () => {
    h.cookie = "2";
    await deletePeriod(1, 3, "115-1");
    expect(h.cookieDeleted).toBe(false);
  });
});
