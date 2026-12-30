"use client";

import { useState } from "react";
import { BusyOverlay } from "@/components/busy";
import { InfoTip } from "@/components/info-tip";
import { carryOverSite } from "@/app/actions/roster";

/** 這個收購點在這一期還沒有資料時：一鍵把上一期的名單帶進來，不用整批重打 */
export function CarryRoster({
  periodId,
  siteId,
  siteName,
  from,
  count,
}: {
  periodId: number;
  siteId: number; siteName: string; from: string; count: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    const r = await carryOverSite(periodId, siteId).catch(() => ({
      ok: false as const,
      error: "網路可能斷了。請重新整理這一頁，看名單有沒有帶進來，沒有再按一次",
    }));
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    // 表格的內容是開頁時載入的，重新整理才會出現帶進來的名單
    window.location.reload();
  };

  return (
    <div className="no-print mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-brand-600 bg-brand-50 px-4 py-3">
      {busy && <BusyOverlay label="帶入名單中…" />}
      <div className="min-w-60 flex-1 text-[15px]">
        <b>
          {siteName}這一期還沒有資料。要帶入{from}的名單嗎？（{count.toLocaleString("zh-TW")} 位）
        </b>
        <InfoTip>會帶入姓名、檔號、電話、地址；面積、公斤、入簿留空白。這一期沒來的，把那一列刪掉就好。</InfoTip>
        {error && (
          <div role="alert" className="mt-1 text-[14px] text-red-700">
            {error}
          </div>
        )}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={run}
        className="min-h-11 rounded-full bg-brand-600 px-4 text-[15px] font-bold text-white hover:bg-brand-700 disabled:opacity-50"
      >
        帶入名單
      </button>
    </div>
  );
}
