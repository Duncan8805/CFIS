"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

// 「資料在跑」的圈圈，全站共用：
// - Spinner：按鈕、列裡面的小圈圈（顏色跟著文字）
// - BusyOverlay：畫面中央的大圈圈，給要等一下的動作（換期別、帶入名單、匯入、匯出）
// - NavBusy：點了選單或收購點、新的資料還沒回來時，自動顯示大圈圈

export function Spinner({ className = "size-4" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}

/** 按鈕文字：在跑的時候前面加小圈圈 */
export function BusyLabel({ busy, busyText, children }: { busy: boolean; busyText: string; children: React.ReactNode }) {
  if (!busy) return <>{children}</>;
  return (
    <span className="inline-flex items-center justify-center gap-2">
      <Spinner />
      {busyText}
    </span>
  );
}

/**
 * 畫面中央的圈圈。很快就好的話不會閃一下（.busy-overlay 延遲一點點才浮出來）。
 * block：這段時間不能點別的地方，避免重複按；換頁時不擋，還可以改點別的。
 */
export function BusyOverlay({ label, block = true }: { label: string; block?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`busy-overlay no-print fixed inset-0 z-50 flex items-center justify-center ${block ? "bg-black/20" : "pointer-events-none"}`}
    >
      <div className="flex flex-col items-center gap-3 rounded-xl border border-line bg-white px-8 py-6 text-[17px] font-bold text-ink shadow-[0_4px_16px_rgba(30,38,51,0.25)]">
        <Spinner className="size-10 border-4 text-brand-600" />
        {label}
      </div>
    </div>
  );
}

const NAV_START = "cfis:nav-start";
/** 用程式換頁（不是點連結）時，先通知 NavBusy 顯示圈圈 */
export const startNavBusy = () => window.dispatchEvent(new Event(NAV_START));

/** 一直沒有換過去（例如斷網）時，圈圈最多轉這麼久就收起來 */
const NAV_TIMEOUT_MS = 20_000;

export function NavBusy() {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const [busy, setBusy] = useState(false);

  // 網址換過去了＝新畫面出來了
  useEffect(() => setBusy(false), [pathname, search]);

  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setBusy(false), NAV_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    const start = () => setBusy(true);
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      // 外部連結、同一頁（含頁內 #）不用等
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setBusy(true);
    };
    document.addEventListener("click", onClick);
    window.addEventListener(NAV_START, start);
    // 按上一頁回來時，畫面可能是瀏覽器保存的舊狀態
    const stop = () => setBusy(false);
    window.addEventListener("popstate", stop);
    window.addEventListener("pageshow", stop);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener(NAV_START, start);
      window.removeEventListener("popstate", stop);
      window.removeEventListener("pageshow", stop);
    };
  }, []);

  return busy ? <BusyOverlay label="讀取資料中…" block={false} /> : null;
}
