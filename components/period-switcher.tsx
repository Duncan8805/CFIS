"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { switchPeriod } from "@/app/actions/periods";
import { BusyOverlay } from "./busy";

export interface PeriodOption {
  id: number;
  label: string;
  /** 已結案：只能看，不能改 */
  closed?: boolean;
}

/**
 * 換期別。從按下去到新的一期真的顯示出來，switching 都是 true（畫面中央轉圈圈），
 * 這樣不會在還是舊期別的畫面上繼續打字。
 */
function useSwitchPeriod(currentId: number) {
  const router = useRouter();
  const [target, setTarget] = useState<number | null>(null);
  useEffect(() => setTarget(null), [currentId]);
  // 正常會在新的一期顯示出來時收起圈圈；萬一等太久，直接重新載入整頁
  useEffect(() => {
    if (target === null) return;
    const timer = setTimeout(() => window.location.reload(), 20_000);
    return () => clearTimeout(timer);
  }, [target]);
  const go = async (id: number) => {
    setTarget(id);
    const r = await switchPeriod(id).catch(() => ({ ok: false as const, error: "沒有切換成功：網路可能斷了，請再試一次" }));
    if (r.ok) {
      router.refresh();
      return true;
    }
    setTarget(null);
    alert(r.error);
    return false;
  };
  // 放到 body：手機的標題列是固定的，放在裡面會被下面的選單蓋住
  const overlay = target === null ? null : createPortal(<BusyOverlay label="切換期別中…" />, document.body);
  return { switching: target !== null, overlay, go };
}

/**
 * 「目前期別」選單：切換期別、新增期別。
 * - chrome：電腦版上方深色選單列裡的小按鈕
 * - mobile：手機版標題列右邊的按鈕（點了直接打開選單）
 */
export function PeriodSwitcher({
  periods,
  currentId,
  latestId,
  canCreate,
  onNavigate,
  variant = "chrome",
}: {
  periods: PeriodOption[];
  currentId: number;
  latestId: number;
  canCreate: boolean;
  onNavigate?: () => void;
  variant?: "chrome" | "mobile";
}) {
  const [open, setOpen] = useState(false);
  const { overlay, go } = useSwitchPeriod(currentId);
  const ref = useRef<HTMLDivElement>(null);
  const current = periods.find((p) => p.id === currentId);
  const isPast = currentId !== latestId;
  const past = periods.filter((p) => p.id !== latestId);
  const latest = periods.find((p) => p.id === latestId);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const choose = (id: number) => {
    setOpen(false);
    if (id === currentId) return;
    void go(id).then((ok) => ok && onNavigate?.());
  };

  const item = (p: PeriodOption, tag?: string) => (
    <button
      key={p.id}
      type="button"
      role="menuitemradio"
      aria-checked={p.id === currentId}
      onClick={() => choose(p.id)}
      className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-[16px] ${
        p.id === currentId ? "bg-brand-50 font-bold text-brand-700" : "text-ink hover:bg-head"
      }`}
    >
      {p.label}
      {tag && <span className="ml-auto text-[13px] font-normal">{tag}</span>}
    </button>
  );

  return (
    <div ref={ref} className="relative">
      {overlay}
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        aria-label={`${isPast ? "正在看過去的期別" : "目前期別"}：${current?.label ?? ""}，點這裡切換`}
        className={`flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-left text-[15px] ${
          isPast
            ? "border-2 border-warn-500 bg-warn-100 font-bold text-warn-800"
            : open
              ? "border border-chrome-ink bg-white/10 text-chrome-ink"
              : "border border-chrome-muted/60 text-chrome-ink hover:bg-white/10"
        }`}
      >
        <span className="tabular font-semibold">{current?.label ?? ""}</span>
        {isPast && <span className="text-[13px]">過去</span>}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4 shrink-0" aria-hidden="true">
          <path d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          aria-label="選擇期別"
          className={`absolute top-full z-30 mt-1.5 flex w-64 flex-col gap-0.5 rounded-lg border border-field bg-white p-1 text-ink shadow-[0_4px_12px_rgba(30,38,51,0.18)] ${
            variant === "mobile" ? "right-0" : "left-0"
          }`}
        >
          {latest && item(latest, "目前")}
          <div className="border-t border-line-soft px-3 pb-0.5 pt-1.5 text-[13px] text-muted">過去的期別</div>
          {past.length ? past.map((p) => item(p)) : <div className="px-3 py-2 text-[14px] text-muted">匯入舊期別 Excel 後會出現在這裡</div>}
          {canCreate && (
            <>
              <div className="my-1 h-px bg-line-soft" />
              <Link
                href="/periods/new"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onNavigate?.();
                }}
                className="flex min-h-11 items-center rounded-lg px-3 text-[16px] font-bold text-brand-600 hover:bg-head"
              >
                ＋ 新增期別
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** 看過去期別、或這一期已結案時，每一頁上方的提示列 */
export function PastPeriodBanner({ current, latest }: { current: PeriodOption; latest: PeriodOption }) {
  const { switching, overlay, go } = useSwitchPeriod(current.id);
  const isPast = current.id !== latest.id;
  return (
    <div role="status" className="no-print flex items-center gap-3 border-b-2 border-warn-500 bg-warn-100 px-4 py-2 text-warn-800 md:px-7 md:py-3">
      {overlay}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="hidden size-5 shrink-0 sm:block" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v6M12 16.5v.5" />
      </svg>
      <span className="min-w-0 flex-1 text-[14px] text-ink md:text-[15px]">
        {current.closed ? (
          <>
            <b>{current.label}已經結案</b>，只能看和列印，不能修改。要改的話，請管理員到「設定 → 期別結案」解鎖。
          </>
        ) : (
          <>
            <b>你正在看 {current.label}</b>
            <span className="hidden md:inline">（目前作業中的是 {latest.label}）</span>。這裡的修改會改到{current.label.replace(/^\d+ 年/, "")}的帳。
          </>
        )}
      </span>
      {isPast && (
        <button
          type="button"
          disabled={switching}
          onClick={() => void go(latest.id)}
          className="min-h-11 shrink-0 rounded-lg bg-brand-600 px-4 text-[15px] font-bold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {`回到 ${latest.label}`}
        </button>
      )}
    </div>
  );
}
