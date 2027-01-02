"use client";

import { useEffect } from "react";
import { BusyLabel, Spinner } from "@/components/busy";
import { GridCell, focusCell } from "@/components/grid-cell";
import { ROWS_PER_PAGE } from "@/lib/calc";
import { fieldText, splitPhones, type EditableField } from "@/lib/grain/fields";
import { fmt, type Row, type SaveFn } from "./grain-sheet";
import { WithheldCell, WithheldNote } from "./withheld-cell";

// 電腦版：像 Excel 的表格，欄位照農會核定通知單的順序。
// 方向鍵移動、Enter 往下（最後一列再按就新增一筆）、Shift+Enter 往上、Esc 取消；離開格子就自動儲存。

type CalcKey = "kg" | "interest" | "freight" | "prepaid" | "collect";
type Column =
  | { kind: "edit"; field: EditableField; label: string; sub?: string; numeric?: boolean; list?: string; className?: string }
  | { kind: "calc"; key: CalcKey; label: string; sub?: string };

const COLUMNS: Column[] = [
  { kind: "edit", field: "fileNo", label: "檔號", list: "farmer-file-nos", className: "tabular w-[124px] text-brand-700 font-medium" },
  { kind: "edit", field: "code", label: "編號", className: "tabular w-16 text-muted" },
  // 「扣」單獨一欄放在姓名前面，用打勾的；有打勾的那一筆收是 0
  { kind: "edit", field: "collect", label: "扣", className: "w-[76px] font-bold text-warn-700" },
  // 姓名、電話給固定寬度：表格是 min-w-max，全部空白時欄位會縮到打不進字
  { kind: "edit", field: "name", label: "姓名", list: "farmer-names", className: "w-[112px] font-medium" },
  { kind: "edit", field: "phone", label: "電話", className: "tabular w-[128px] text-ink-2" },
  { kind: "edit", field: "fen", label: "分", sub: "核定面積", numeric: true, className: "tabular w-[76px]" },
  { kind: "edit", field: "plan", label: "計畫收購", numeric: true, className: "tabular w-[78px]" },
  { kind: "edit", field: "guide", label: "輔導收購", numeric: true, className: "tabular w-[78px]" },
  { kind: "calc", key: "kg", label: "公斤" },
  { kind: "calc", key: "interest", label: "利" },
  { kind: "calc", key: "freight", label: "運費" },
  { kind: "calc", key: "prepaid", label: "先付" },
  { kind: "edit", field: "deposit", label: "入簿", numeric: true, className: "tabular w-[104px]" },
  { kind: "calc", key: "collect", label: "收" },
  { kind: "edit", field: "address", label: "地址", className: "min-w-48 text-muted" },
];
const EDIT_FIELDS = COLUMNS.filter((c) => c.kind === "edit").map((c) => c.field);

// 表頭上面一排：說明每一組欄位從哪裡來
const GROUPS: { label: string; span: number; calc?: boolean }[] = [
  { label: "農民", span: 5 },
  { label: "核定通知單", span: 3 },
  { label: "自動計算", span: 4, calc: true },
  { label: "輸入", span: 1 },
  { label: "自動", span: 1, calc: true },
  { label: "", span: 2 },
];
const GROUP_START = new Set([6, 9, 13, 14, 15]); // 這些欄（含 # 欄的索引）左邊畫深一點的分隔線

const GRID_ID = "grain";
// 往右捲去填入簿時，姓名固定在左邊，才知道正在填誰的
const STICKY_NAME = "sticky -left-px shadow-[inset_-1px_0_0_var(--color-line)]";
// 每一格都有格線（像試算表）；欄位分組的地方用深一點的線
const cellLine = (i: number) => (GROUP_START.has(i) ? "border border-line-soft border-l-line" : "border border-line-soft");

/** 自動計算欄顯示的文字。收：有扣是 0（入簿空白也是）、沒扣而入簿還沒填顯示「—」 */
function calcText(row: Row, key: CalcKey): string {
  if (key === "kg") return fmt(row.record.kg);
  if (key === "collect") {
    return row.record.deposit === null && !row.calc.collectText ? "—" : fmt(row.calc.collect);
  }
  return fmt(row.calc[key]);
}

export function GrainGrid({
  rows,
  canEdit,
  filtered,
  save,
  add,
  adding,
  remove,
  focusId,
  onFocused,
}: {
  rows: Row[];
  /** false =「只能看」的帳號：只有文字，沒有輸入、新增、刪除 */
  canEdit: boolean;
  /** 正在搜尋：合計列只算顯示出來的 */
  filtered: boolean;
  save: SaveFn;
  add: () => Promise<unknown>;
  /** 正在新增一筆（等伺服器回來） */
  adding: boolean;
  remove: (id: number) => Promise<boolean>;
  focusId: number | null;
  onFocused: () => void;
}) {
  // 新增後把游標放到新那一列的檔號（照通知單從檔號開始打）
  useEffect(() => {
    if (focusId === null) return;
    const r = rows.findIndex((row) => row.record.id === focusId);
    if (r >= 0 && focusCell(GRID_ID, r, EDIT_FIELDS.indexOf("fileNo"))) onFocused();
  }, [focusId, rows, onFocused]);

  const sum = (pick: (r: Row) => number | null) => rows.reduce((n, r) => n + (pick(r) ?? 0), 0);
  const anySplit = rows.some((r) => r.record.planKg !== null || r.record.guideKg !== null);

  return (
    <section aria-label="公糧表" className="overflow-hidden rounded-lg border border-line bg-white">
      {/* 表格自己上下左右捲動：標頭固定在上面、合計固定在下面，往下滑也看得到每一欄要填什麼。
          scroll-padding 讓方向鍵移動時，格子不會被固定的標頭、合計蓋住。
          高度要扣掉上面的儲存狀態列和頁面下緣，捲到最底時表頭才不會疊到狀態列 */}
      <div className="max-h-[calc(100dvh-7rem)] overflow-auto scroll-pb-14 scroll-pl-32 scroll-pt-24">
        <table data-grid={GRID_ID} className="w-full min-w-max border-collapse whitespace-nowrap text-[15px]">
          <thead className="sticky top-0 z-10 shadow-[0_2px_0_var(--color-line)]">
            <tr className="bg-head text-[13px] text-ink-2">
              <th className="border border-line-soft" />
              {GROUPS.map((g, i) => (
                <th
                  key={i}
                  // 最後一組是「地址、刪除」；只能看時沒有刪除欄
                  colSpan={!canEdit && i === GROUPS.length - 1 ? g.span - 1 : g.span}
                  className={`border border-line-soft px-2 py-1 text-left font-medium ${i > 0 ? "border-l-line" : ""} ${g.calc ? "bg-line-soft" : ""}`}
                >
                  {g.label}
                </th>
              ))}
            </tr>
            <tr className="border-b-2 border-line bg-head text-[15px] text-ink">
              <th className="w-10 border border-line-soft px-1 py-1.5 text-[13px] font-medium text-muted">#</th>
              {COLUMNS.map((c, i) => {
                const calc = c.kind === "calc";
                return (
                  <th
                    key={c.label}
                    className={`px-2 py-1.5 align-bottom ${cellLine(i + 1)} ${
                      (c.kind === "edit" && c.numeric) || c.kind === "calc" ? "text-right" : "text-left"
                    } ${calc ? "bg-line-soft" : ""} ${
                      c.kind === "calc" && c.key !== "kg" && c.key !== "collect" ? "font-medium text-ink-2" : "font-bold"
                    } ${(c.kind === "edit" && c.field === "fileNo") || (c.kind === "calc" && c.key === "collect") ? "text-brand-700" : ""} ${
                      c.kind === "edit" && c.field === "collect" ? "text-warn-700" : ""
                    } ${c.kind === "edit" && c.field === "name" ? `${STICKY_NAME} z-[1] bg-head` : ""}`}
                  >
                    {c.label}
                    {c.sub && <div className="text-[13px] font-normal text-muted">{c.sub}</div>}
                  </th>
                );
              })}
              {canEdit && <th className="w-16 border border-line-soft border-l-line px-1 text-[13px] font-medium text-muted">刪除</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !filtered && (
              <tr>
                <td colSpan={COLUMNS.length + (canEdit ? 2 : 1)} className="border border-line-soft px-3 py-6 text-[16px] text-muted">
                  這個收購點還沒有資料
                </td>
              </tr>
            )}
            {rows.map((row, r) => (
              <tr key={row.record.id} className="hover:bg-brand-50/60">
                <td className="tabular border border-line-soft bg-panel px-1 text-center text-[13px] text-muted">
                  {row.saving ? <Spinner className="size-3.5 align-middle text-brand-600" /> : r + 1}
                </td>
                {COLUMNS.map((c, i) => {
                  if (c.kind === "calc") {
                    const tone =
                      c.key === "collect"
                        ? row.calc.collectText
                          ? "bg-warn-50 font-bold text-warn-700"
                          : "bg-brand-50 font-bold text-brand-700"
                        : c.key === "kg"
                          ? "bg-calc font-medium text-ink"
                          : "bg-calc text-ink-2";
                    return (
                      <td key={`calc-${c.key}`} className={`tabular px-2 text-right ${cellLine(i + 1)} ${tone}`}>
                        {calcText(row, c.key)}
                      </td>
                    );
                  }
                  const { field } = c;
                  const value = fieldText(row.record, field);
                  const split = field === "plan" || field === "guide";
                  // 舊 Excel 匯入、只有公斤的資料：計畫／輔導顯示「—」
                  const placeholder =
                    split && row.record.planKg === null && row.record.guideKg === null && row.record.kg !== null ? "—" : undefined;
                  return (
                    <td
                      key={field}
                      className={`p-0 ${cellLine(i + 1)} ${field === "collect" && row.record.collectOverride ? "bg-warn-50" : ""} ${field === "name" ? `${STICKY_NAME} z-[2] bg-white` : ""} ${c.className ?? ""}`}
                    >
                      {!canEdit ? (
                        field === "collect" ? (
                          <span className="flex min-h-10 items-center justify-center gap-1.5 px-2">
                            <input type="checkbox" checked={value !== ""} disabled aria-label={`第 ${r + 1} 列 ${row.record.name} 扣`} className="size-6 shrink-0 accent-brand-600" />
                            <WithheldNote value={value} />
                          </span>
                        ) : (
                          <div className={`min-h-10 px-2 py-2 ${c.numeric ? "text-right" : ""}`}>
                            {field === "phone" ? splitPhones(row.record.phone).map((p, k) => <div key={k}>{p}</div>) : value || placeholder}
                          </div>
                        )
                      ) : field === "collect" ? (
                        <WithheldCell
                          gridId={GRID_ID}
                          row={r}
                          col={EDIT_FIELDS.indexOf(field)}
                          value={value}
                          label={`第 ${r + 1} 列 ${row.record.name} 扣`}
                          onPastEnd={r === rows.length - 1 && !filtered ? add : undefined}
                          onCommit={(raw) => save(row.record.id, [[field, raw]])}
                        />
                      ) : (
                      <GridCell
                        gridId={GRID_ID}
                        row={r}
                        col={EDIT_FIELDS.indexOf(field)}
                        value={value}
                        placeholder={placeholder}
                        numeric={c.numeric}
                        list={c.list}
                        label={`第 ${r + 1} 列 ${c.label}`}
                        display={
                          field === "phone" ? (
                            splitPhones(row.record.phone).map((p, k) => <div key={k}>{p}</div>)
                          ) : field === "name" ? (
                            value || " "
                          ) : undefined
                        }
                        onPastEnd={r === rows.length - 1 && !filtered ? add : undefined}
                        onCommit={(raw) => save(row.record.id, [[field, raw]])}
                      />
                      )}
                    </td>
                  );
                })}
                {canEdit && (
                <td className="border border-line-soft border-l-line px-1 text-center">
                  <button
                    type="button"
                    onClick={() => remove(row.record.id)}
                    className="min-h-9 rounded-lg px-2 text-[14px] font-medium text-red-700 hover:bg-red-50 hover:underline"
                    aria-label={`刪除第 ${r + 1} 列`}
                  >
                    刪除
                  </button>
                </td>
                )}
              </tr>
            ))}
            {canEdit && (
            <tr>
              <td className="border border-line-soft bg-panel" />
              <td colSpan={COLUMNS.length + 1} className="border border-line-soft px-2 py-1">
                <button
                  type="button"
                  onClick={add}
                  disabled={adding}
                  className="min-h-10 rounded-full px-2 font-bold text-brand-600 hover:bg-brand-50 hover:text-brand-700 disabled:text-muted"
                >
                  <BusyLabel busy={adding} busyText="新增中…">＋ 新增一筆</BusyLabel>
                </button>
                <span className="ml-3 text-[14px] text-muted">或在最後一列按 Enter</span>
              </td>
            </tr>
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="sticky bottom-0 z-10 shadow-[0_-2px_0_var(--color-line)]">
              <tr className="border-t-2 border-line bg-head font-bold [&>td]:border [&>td]:border-line">
                <td />
                <td colSpan={5} className="px-2 py-2.5">
                  {filtered ? "搜尋結果合計" : "總合計"}
                  <span className="tabular ml-3 text-[14px] font-normal text-ink-2">
                    {rows.length} 筆{!filtered && `・${Math.ceil(rows.length / ROWS_PER_PAGE)} 頁`}
                  </span>
                </td>
                <td />
                {[sum((r) => r.record.planKg), sum((r) => r.record.guideKg)].map((v, i) => (
                  <td key={i} className={`tabular px-2 text-right ${anySplit ? "" : "font-normal text-muted"}`}>
                    {anySplit ? fmt(v) : "—"}
                  </td>
                ))}
                <td className="tabular px-2 text-right">{fmt(sum((r) => r.record.kg))}</td>
                <td className="tabular px-2 text-right">{fmt(sum((r) => r.calc.interest))}</td>
                <td className="tabular px-2 text-right">{fmt(sum((r) => r.calc.freight))}</td>
                <td className="tabular px-2 text-right">{fmt(sum((r) => r.calc.prepaid))}</td>
                <td className="tabular px-2 text-right">{fmt(sum((r) => r.record.deposit))}</td>
                <td className="tabular px-2 text-right text-brand-700">
                  {fmt(sum((r) => (r.record.deposit === null ? 0 : r.calc.collect)))}
                </td>
                <td colSpan={canEdit ? 2 : 1} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}
