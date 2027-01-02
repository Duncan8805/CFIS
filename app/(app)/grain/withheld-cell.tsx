"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { useReportFailed } from "@/components/failed-cells";
import { focusCell } from "@/components/grid-cell";
import { SAVE_FAILED_MESSAGE } from "@/components/use-record-saver";
import { useUnsavedGuard } from "@/components/use-unsaved-guard";

// 公糧表的「扣」：打勾就是有扣（收是 0）。資料存文字：打勾存「扣」，取消清空；
// 舊資料寫「5/24扣」的算已打勾，旁邊顯示原文字；取消再打勾會還原原文字。

/** 原文字只有在跟「扣」不同時才顯示 */
export function WithheldNote({ value }: { value: string }) {
  return value && value !== "扣" ? <span className="whitespace-nowrap text-[13px] font-normal text-warn-700">{value}</span> : null;
}

/** 表格裡的「扣」格：點一下（或按空白鍵）就存；方向鍵、Enter 跟其他格子一樣移動 */
export function WithheldCell({
  gridId,
  row,
  col,
  value,
  label,
  onPastEnd,
  onCommit,
}: {
  gridId: string;
  row: number;
  col: number;
  /** 目前存的文字；空字串是沒有扣 */
  value: string;
  label: string;
  onPastEnd?: () => void;
  onCommit: (raw: string) => Promise<string | null>;
}) {
  // 沒存到時保留使用者要的狀態（打勾或不打勾）和原因
  const [failed, setFailed] = useState<{ raw: string; error: string } | null>(null);
  const latest = useRef(0);
  // 這一格原本的文字（例如「5/24扣」），取消再打勾時還原
  const original = useRef(value);
  if (value) original.current = value;

  // 伺服器明確拒絕（結案、已刪除、只能看），而要送的就是目前存的值：沒有東西要存了，不算沒存到。
  // 網路斷了（不知道有沒有存到）不算在內。
  const unsaved = failed && (failed.error === SAVE_FAILED_MESSAGE || failed.raw !== value) ? failed : null;
  useUnsavedGuard(unsaved !== null);
  useReportFailed(unsaved !== null);

  const send = (raw: string) => {
    const n = ++latest.current;
    setFailed(null);
    const done = (error: string | null) => {
      // 之後又點過的話，以後面那次的結果為準
      if (n === latest.current) setFailed(error ? { raw, error } : null);
    };
    onCommit(raw).then(done, () => done(SAVE_FAILED_MESSAGE));
  };

  const checked = (unsaved ? unsaved.raw : value) !== "";

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const move = (dr: number, dc: number) => {
      e.preventDefault();
      if (!focusCell(gridId, row + dr, col + dc) && dr > 0 && onPastEnd) onPastEnd();
    };
    if (e.key === "Enter") move(e.shiftKey ? -1 : 1, 0);
    else if (e.key === "ArrowDown") move(1, 0);
    else if (e.key === "ArrowUp") move(-1, 0);
    else if (e.key === "ArrowLeft") move(0, -1);
    else if (e.key === "ArrowRight") move(0, 1);
    // 沒存到時按 Esc：把原本的值再送一次。可能其實已經存進去、只是回應沒收到，只改畫面會跟資料庫不一樣
    else if (e.key === "Escape" && unsaved) send(value);
  };

  return (
    <label
      title={unsaved?.error}
      className={`flex min-h-10 cursor-pointer items-center justify-center gap-1.5 px-2 ${unsaved ? "bg-red-50 ring-[3px] ring-inset ring-red-700" : ""}`}
    >
      <input
        type="checkbox"
        data-r={row}
        data-c={col}
        aria-label={label}
        aria-invalid={unsaved ? true : undefined}
        checked={checked}
        // 一律送出（包括沒存到之後點回原狀）：伺服器可能已經存了、只是回應沒收到
        onChange={(e) => send(e.target.checked ? original.current || "扣" : "")}
        // 沒存到的，離開這一格時再送一次（跟其他格子一樣）
        onBlur={() => unsaved && send(unsaved.raw)}
        onKeyDown={onKeyDown}
        className="size-6 shrink-0 cursor-pointer accent-brand-600"
      />
      <WithheldNote value={value} />
    </label>
  );
}
