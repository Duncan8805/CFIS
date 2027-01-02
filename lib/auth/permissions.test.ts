import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 每一個 server action 要用哪一種權限。新增 action 一定要加進這張表：
//   editor = 會寫資料，「只能看」不能用；admin = 只有管理員；user = 唯讀、匯出；public = 登入登出
const PERMISSIONS: Record<string, Record<string, "editor" | "admin" | "user" | "public">> = {
  auth: { login: "public", logout: "public" },
  export: { exportPeriod: "user" },
  farmers: { createFarmer: "editor", countCurrentRecords: "user", updateFarmer: "editor", getFarmerHistory: "user" },
  grain: { createGrainRecord: "editor", updateGrainRecord: "editor", deleteGrainRecord: "editor" },
  import: { getImportContext: "admin", importSite: "admin" },
  periods: {
    switchPeriod: "user",
    getNewPeriodDefaults: "admin",
    createPeriod: "admin",
    savePeriodCalc: "admin",
    savePeriodMoisture: "admin",
    setPeriodClosed: "admin",
    deletePeriod: "admin",
  },
  roster: { carryOverSite: "editor" },
  scan: { scanNotice: "editor" },
  settings: {
    saveSite: "admin",
    deleteSite: "admin",
    saveVendorName: "admin",
    saveBankAccount: "admin",
    createUser: "admin",
    updateUser: "admin",
    resetPassword: "admin",
  },
  weekly: { updateWeeklyEntry: "editor", setMoistures: "editor" },
};

const CALLS = { editor: "requireEditor()", admin: "requireAdmin()", user: "requireUser()" };

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path.replaceAll("\\", "/")] : [];
  });

const source = (name: string) => readFileSync(`app/actions/${name}.ts`, "utf8").replaceAll("\r\n", "\n");

describe("server action 權限表", () => {
  it("server action 只放在 app/actions，沒有漏掉的檔案", () => {
    const withAction = [...files("app"), ...files("components"), ...files("lib")].filter((p) =>
      /^\s*["']use server["']/m.test(readFileSync(p, "utf8")),
    );
    expect(withAction.sort()).toEqual(Object.keys(PERMISSIONS).map((n) => `app/actions/${n}.ts`).sort());
  });

  it.each(Object.keys(PERMISSIONS))("%s：每個 action 都在表上、用對的權限檢查", (name) => {
    const code = source(name);
    // 只允許 export async function（和型別），免得用別的寫法匯出而沒檢查到
    expect(code.match(/^export (?!async function |type |interface ).*/gm)).toBeNull();
    const blocks = code.split(/^(?=export )/m).filter((b) => b.startsWith("export async function "));
    const names = blocks.map((b) => b.match(/function (\w+)/)![1]);
    expect(names.sort()).toEqual(Object.keys(PERMISSIONS[name]).sort());
    for (const block of blocks) {
      const fn = block.match(/function (\w+)/)![1];
      const level = PERMISSIONS[name][fn];
      if (level !== "public") expect(block, `${fn} 應該呼叫 ${CALLS[level]}`).toContain(CALLS[level]);
      // 有寫入資料庫的 action 一定要是 editor 或 admin（匯出只寫修改紀錄）
      if (level === "user" && fn !== "exportPeriod") expect(block).not.toMatch(/\.(insert|update|delete|transaction)\(/);
    }
  });
});

// 實際呼叫：「只能看」的帳號呼叫每一個寫入 action 都拿到白話錯誤，而且完全沒碰資料庫
const h = vi.hoisted(() => ({ dbTouched: 0 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/lib/auth/session", () => ({
  VIEWER_ERROR: "你的帳號只能看，不能修改",
  requireEditor: async () => null,
  requireUser: async () => ({ id: 9, role: "viewer" }),
  requireAdmin: async () => {
    throw new Error("只有管理員可以做這件事");
  },
}));
vi.mock("@/lib/db", async () => ({
  schema: await import("@/lib/db/schema"),
  getDb: () => {
    h.dbTouched++;
    throw new Error("不該碰資料庫");
  },
}));
// 這幾個查詢跟權限檢查同時跑，換成假的
vi.mock("@/lib/data/period", () => ({
  CLOSED_ERROR: "",
  PERIOD_CHANGED_ERROR: "",
  getPeriodForWrite: async () => null,
  getCurrentPeriod: async () => ({}),
  getLatestPeriod: async () => ({}),
  listPeriods: async () => [],
  periodLabel: () => "",
  anyWeeklyClosed: async () => false,
}));

beforeEach(() => (h.dbTouched = 0));

const editorActions = Object.entries(PERMISSIONS).flatMap(([file, fns]) =>
  Object.entries(fns)
    .filter(([, level]) => level === "editor")
    .map(([fn]) => [file, fn]),
);

describe("「只能看」呼叫寫入 action", () => {
  it.each(editorActions)("%s.%s", async (file, fn) => {
    const actions = await import(`../../app/actions/${file}.ts`);
    // 不給任何參數：權限檢查要排在驗證資料之前
    await expect(actions[fn]()).resolves.toEqual({ ok: false, error: "你的帳號只能看，不能修改" });
    // safely() 包住的預先查詢可能摸一下資料庫（唯讀），其他不行
    if (!["updateGrainRecord", "deleteGrainRecord", "updateWeeklyEntry"].includes(fn)) expect(h.dbTouched).toBe(0);
  });
});
