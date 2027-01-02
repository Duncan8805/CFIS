import { beforeEach, describe, expect, it, vi } from "vitest";

// 「扣」打勾的存檔：真的 WithheldCell + 真的 useRecordSaver。
// 沒有瀏覽器環境，用最小的假 hooks：每次 render() 重新呼叫一次元件，直接觸發 input 的事件。
const h = vi.hoisted(() => ({ slots: [] as unknown[], at: 0 }));

vi.mock("react", () => {
  const slot = <T,>(init: () => T) => {
    const i = h.at++;
    if (i >= h.slots.length) h.slots.push(init());
    return [h.slots[i] as T, i] as const;
  };
  return {
    useState: <T,>(init: T | (() => T)) => {
      const [value, i] = slot(() => (typeof init === "function" ? (init as () => T)() : init));
      return [value, (next: T | ((v: T) => T)) => (h.slots[i] = typeof next === "function" ? (next as (v: T) => T)(h.slots[i] as T) : next)];
    },
    useRef: <T,>(init: T) => slot(() => ({ current: init }))[0],
    useCallback: <T,>(fn: T) => fn,
    useEffect: () => {},
  };
});
vi.mock("@/components/failed-cells", () => ({ useReportFailed: () => {} }));
vi.mock("@/components/grid-cell", () => ({ focusCell: () => true }));
vi.mock("@/components/use-unsaved-guard", () => ({ useUnsavedGuard: () => {} }));

import { WithheldCell } from "@/app/(app)/grain/withheld-cell";
import { useRecordSaver } from "@/components/use-record-saver";
import { parseField } from "@/lib/grain/fields";

type Rec = { id: number; collectOverride: string | null };
type Patch = { collectOverride?: string | null };

/** 假伺服器：ok 正常；lost 存了但回應遺失；offline 沒存到；其他字串 = 伺服器明確拒絕的訊息 */
let db: Rec;
let net: string;
let sent: (string | null | undefined)[];

const send = async (_id: number, patch: Patch) => {
  sent.push(patch.collectOverride);
  const mode = net;
  await Promise.resolve();
  if (mode === "offline") throw new Error("offline");
  if (mode !== "ok" && mode !== "lost") return { ok: false as const, error: mode };
  db = { ...db, ...patch };
  if (mode === "lost") throw new Error("lost");
  return { ok: true as const, data: db };
};

let initial: Rec[];
const idOf = (r: Rec) => r.id;
const onError = () => {};

function render() {
  h.at = 0;
  const saver = useRecordSaver<Rec, Patch>({ initial, idOf, send, onError });
  const value = saver.rows[0].collectOverride ?? "";
  const label = WithheldCell({
    gridId: "g",
    row: 0,
    col: 0,
    value,
    label: "扣",
    onCommit: (raw) => {
      const parsed = parseField("collect", raw);
      return parsed.ok ? saver.apply(1, parsed.patch) : Promise.resolve(parsed.error);
    },
  });
  const input = (label.props as { children: { props: Record<string, any> }[] }).children[0].props;
  return { input, value, failed: input["aria-invalid"] === true, checked: input.checked as boolean };
}

const click = (checked: boolean) => render().input.onChange({ target: { checked } });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function start(collectOverride: string | null) {
  h.slots = [];
  sent = [];
  net = "ok";
  db = { id: 1, collectOverride };
  initial = [db];
}

beforeEach(() => start(null));

describe("扣：沒存到之後", () => {
  it("伺服器已存但回應遺失 → 再點取消一定送出，資料庫校正回沒有扣", async () => {
    net = "lost";
    click(true);
    await settle();
    expect(db.collectOverride).toBe("扣");
    expect(render()).toMatchObject({ checked: true, failed: true, value: "" });

    net = "ok";
    click(false);
    await settle();
    expect(sent).toEqual(["扣", null]);
    expect(db.collectOverride).toBeNull();
    expect(render()).toMatchObject({ checked: false, failed: false, value: "" });
  });

  it("Esc 也會把原本的值送回去", async () => {
    net = "lost";
    click(true);
    await settle();
    net = "ok";
    render().input.onKeyDown({ key: "Escape" });
    await settle();
    expect(db.collectOverride).toBeNull();
    expect(render()).toMatchObject({ checked: false, failed: false });
  });

  it("斷線時快速打勾又取消，兩次都失敗 → 不會變成從沒存過的扣", async () => {
    net = "offline";
    click(true);
    click(false);
    await settle();
    await settle();
    expect(sent).toEqual(["扣", null]);
    expect(render()).toMatchObject({ checked: false, value: "", failed: true });
    expect(db.collectOverride).toBeNull();
  });

  it("第一次成功、第二次失敗 → 還原成第一次存進去的值", async () => {
    click(true);
    await Promise.resolve(); // 第一次已經出發（連線正常）
    net = "offline";
    click(false);
    await settle();
    await settle();
    expect(db.collectOverride).toBe("扣");
    expect(render()).toMatchObject({ value: "扣", checked: false, failed: true });
  });
});

describe("扣：原本的文字", () => {
  it("取消再打勾還原「5/24扣」", async () => {
    start("5/24扣");
    click(false);
    await settle();
    expect(db.collectOverride).toBeNull();
    click(true);
    await settle();
    expect(db.collectOverride).toBe("5/24扣");
  });
});

describe.each(["這一期已經結案，不能修改。", "找不到這筆資料，可能已被刪除", "你的帳號只能看，不能修改"])("扣：伺服器拒絕「%s」", (error) => {
  it.each([
    ["點回原狀", () => click(false)],
    ["按 Esc", () => render().input.onKeyDown({ key: "Escape" })],
  ])("%s 後紅框消失，離開格子不再送", async (_name, restore) => {
    net = error;
    click(true);
    await settle();
    expect(render()).toMatchObject({ checked: true, failed: true });

    restore();
    await settle();
    expect(render()).toMatchObject({ checked: false, failed: false });
    const count = sent.length;
    render().input.onBlur();
    await settle();
    expect(sent).toHaveLength(count);
  });
});

describe("扣：網路斷線", () => {
  it("點回原狀仍算沒存到，離開格子再送一次", async () => {
    net = "offline";
    click(true);
    await settle();
    click(false);
    await settle();
    expect(render()).toMatchObject({ checked: false, failed: true });
    render().input.onBlur();
    await settle();
    expect(sent).toEqual(["扣", null, null]);
  });
});
