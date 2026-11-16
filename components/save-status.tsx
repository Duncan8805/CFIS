"use client";

import { useEffect, useState } from "react";

// 表格上方的儲存狀態列（公糧、週報表共用）：全部已儲存／儲存中…／有 N 格沒存到

/** 存超過這麼久還沒好，就告訴使用者「還在存、不是當掉」 */
const SLOW_AFTER_MS = 3000;

export function SaveStatus({ saving, failed, hint }: { saving: boolean; failed: number; hint?: string }) {
  // 資料庫偶爾回應比較慢。存很久的時候講清楚還在存，免得使用者以為沒反應而重打或關掉頁面
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!saving) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [saving]);

  const state = failed > 0 ? "failed" : saving ? "saving" : "saved";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`sticky top-[60px] z-10 mb-3 flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 rounded-[4px] border px-3 py-1.5 text-[15px] md:top-0 print:hidden ${
        state === "failed"
          ? "border-red-700 bg-red-50 text-red-800"
          : state === "saving" && slow
            ? "border-warn-line bg-warn-50 text-ink"
            : "border-line bg-white text-ink-2"
      }`}
    >
      <span className="inline-flex items-center gap-2 font-bold">
        <span
          aria-hidden="true"
          className={`size-2.5 shrink-0 rounded-full ${
            state === "failed" ? "bg-red-700" : state === "saving" ? "animate-pulse bg-warn-500" : "bg-brand-600"
          }`}
        />
        {state === "failed" ? `有 ${failed} 格沒存到` : state === "saving" ? (slow ? "還在儲存…" : "儲存中…") : "全部已儲存"}
      </span>
      {state === "failed" ? (
        <span className="text-[14px]">紅框的格子：改好後按 Enter 再存一次，或按 Esc 恢復原本的值</span>
      ) : state === "saving" && slow ? (
        <span className="text-[14px]">資料庫回應比較慢，可以繼續輸入，但先不要關掉或離開這一頁</span>
      ) : (
        hint && <span className="hidden text-[14px] text-muted md:inline">{hint}</span>
      )}
    </div>
  );
}
