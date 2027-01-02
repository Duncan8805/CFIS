"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { BusyLabel } from "@/components/busy";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/components/page-header";
import { Toast, useToast } from "@/components/toast";
import { deletePeriod, setPeriodClosed } from "@/app/actions/periods";
import { normalizeConfirm } from "@/lib/grain/period-confirm";
import { inputClass, Section } from "./ui";

export interface PeriodRow {
  id: number;
  label: string;
  /** 例如 115-1，刪除時要打這個確認 */
  short: string;
  closed: boolean;
  /** 作業中（最新）的那一期 */
  latest: boolean;
  records: number;
}

export function SettingsPeriods({ periods }: { periods: PeriodRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 正在確認要刪除的那一期（打開視窗當下的內容） */
  const [deleting, setDeleting] = useState<PeriodRow | null>(null);
  const { message: toast, tone, show: showToast, dismiss: dismissToast } = useToast();

  const toggle = (p: PeriodRow) => {
    setBusyId(p.id);
    setError(null);
    startTransition(async () => {
      const r = await setPeriodClosed(p.id, !p.closed).catch(() => ({ ok: false as const, error: "沒有完成：網路可能斷了，請再試一次" }));
      if (!r.ok) setError(r.error);
      else router.refresh();
      setBusyId(null);
    });
  };

  return (
    <Section
      id="periods-panel"
      title="期別"
      description="帳對完的期別可以結案。結案後公糧、週報表、匯入、計算參數都不能改，只能看和列印；要改時再解鎖。刪除是把整個期別的公糧和週報表都拿掉，刪了不能自己復原。"
    >
      <ul className="flex flex-col divide-y divide-line-soft">
        {periods.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
            <div className="min-w-40 flex-1">
              <span className="font-bold">{p.label}</span>
              <span className="ml-2 text-[14px] text-muted">
                {p.records.toLocaleString("zh-TW")} 筆{p.latest && "・作業中"}
              </span>
            </div>
            <span
              className={`rounded-lg px-2 py-0.5 text-[14px] ${p.closed ? "bg-warn-100 text-warn-800" : "bg-head text-ink-2"}`}
            >
              {p.closed ? "已結案" : "可修改"}
            </span>
            <button
              type="button"
              disabled={pending}
              onClick={() => toggle(p)}
              className="min-h-11 min-w-24 rounded-full border border-field bg-white px-4 text-[15px] text-ink hover:border-brand-600 disabled:opacity-50"
            >
              <BusyLabel busy={busyId === p.id} busyText="處理中…">{p.closed ? "解鎖" : "結案"}</BusyLabel>
            </button>
            <button
              type="button"
              disabled={pending || p.closed || periods.length <= 1}
              onClick={() => setDeleting(p)}
              className="min-h-11 rounded-full border border-red-700/40 bg-white px-4 text-[15px] text-red-700 hover:border-red-700 disabled:border-line disabled:text-muted"
            >
              刪除
            </button>
            {(p.closed || periods.length <= 1) && (
              <p className="w-full text-right text-[14px] text-muted">
                {periods.length <= 1 ? "至少要保留一期，不能刪除" : "已結案，要先解鎖才能刪除"}
              </p>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-[15px] text-red-700">
          {error}
        </p>
      )}
      {deleting && (
        <DeleteDialog
          period={deleting}
          next={deleting.latest ? periods.find((p) => p.id !== deleting.id) : undefined}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            showToast(`已刪除 ${deleting.label}`, "info");
            router.refresh();
          }}
        />
      )}
      <Toast message={toast} tone={tone} onClose={dismissToast} />
    </Section>
  );
}

/** 刪除前的確認視窗；有資料時要打期別（115-1）才能刪 */
function DeleteDialog({
  period,
  next,
  onClose,
  onDeleted,
}: {
  period: PeriodRow;
  /** 刪的是作業中那一期時，之後作業中的期別 */
  next?: PeriodRow;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  /** 擋連按：state 要等畫面更新才生效 */
  const sending = useRef(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 視窗裡的數字固定用打開當下的，背景重新整理也不跟著變
  const [row] = useState(period);
  const [after] = useState(next);
  const needText = row.records > 0;
  const ready = !needText || normalizeConfirm(text) === row.short;
  const count = row.records.toLocaleString("zh-TW");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    // 焦點放在輸入框或「取消」，不放在「刪除」上
    (inputRef.current ?? cancelRef.current)?.focus();
  }, []);

  // 刪除中按鈕停用，焦點會跑到視窗外，所以 Esc 要在整個頁面擋
  useEffect(() => {
    if (!busy) return;
    const block = (e: KeyboardEvent) => e.key === "Escape" && e.preventDefault();
    document.addEventListener("keydown", block, true);
    return () => document.removeEventListener("keydown", block, true);
  }, [busy]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const r = await deletePeriod(row.id, row.records, text).catch(() => ({
      ok: false as const,
      error: "不確定有沒有刪掉，請重新整理確認（網路可能斷了）。",
    }));
    sending.current = false;
    setBusy(false);
    if (r.ok) onDeleted();
    else setError(r.error);
  };

  return (
    <dialog
      ref={dialogRef}
      // 刪除中不能關：有些瀏覽器（連按 Esc、Android 返回）還是會關掉，關了就再打開，失敗訊息才看得到
      onClose={() => (sending.current ? dialogRef.current?.showModal() : onClose())}
      onCancel={(e) => busy && e.preventDefault()}
      aria-labelledby="delete-period-h"
      className="m-auto w-[min(480px,calc(100vw-16px))] max-w-none rounded-xl bg-white p-0 text-left text-ink backdrop:bg-black/50"
    >
      <h2 id="delete-period-h" className="border-b border-line bg-head px-4 py-3 text-[17px] font-bold">
        刪除 {row.label}？
      </h2>
      <form onSubmit={submit} className="flex max-h-[calc(100dvh-120px)] flex-col gap-3 overflow-y-auto p-4 text-[15px]">
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            {needText ? (
              <>
                會刪掉這一期的公糧資料 <b>{count} 筆</b>，週報表的 <b>{count} 筆</b>也一起刪掉。
              </>
            ) : (
              "這一期沒有公糧和週報表資料。"
            )}
          </li>
          <li>收款單和報表也看不到這一期。</li>
          <li>農民名冊和其他期別不受影響。</li>
          <li className="font-bold text-red-700">刪除後不能自己復原。</li>
          {after && (
            <li>
              之後作業中的期別會變成 <b>{after.label}</b>
              {after.closed && "（已結案）"}。
            </li>
          )}
        </ul>
        {needText && (
          <label className="flex flex-col gap-1">
            <span>請輸入「{row.short}」確認</span>
            <input
              ref={inputRef}
              className={inputClass}
              value={text}
              onChange={(e) => setText(e.target.value)}
              readOnly={busy}
              autoComplete="off"
            />
          </label>
        )}
        {error && (
          <p role="alert" className="font-bold text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-line-soft pt-3">
          <button ref={cancelRef} type="button" onClick={() => dialogRef.current?.close()} disabled={busy} className={buttonClass.secondary}>
            取消
          </button>
          <button
            type="submit"
            disabled={!ready || busy}
            className="min-h-11 rounded-full bg-red-700 px-5 text-[16px] font-bold text-white hover:bg-red-800 disabled:opacity-40"
          >
            <BusyLabel busy={busy} busyText="刪除中…">刪除</BusyLabel>
          </button>
        </div>
      </form>
    </dialog>
  );
}
