"use client";

import { useState } from "react";
import { BusyOverlay } from "@/components/busy";
import { exportPeriod } from "@/app/actions/export";
import { buttonClass } from "@/components/page-header";
import { toXlsx } from "@/lib/export/xlsx";

export function ExportButton({ periodId }: { periodId: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await exportPeriod(periodId);
      if (!r.ok) return setError(r.error);
      const blob = new Blob([await toXlsx(r.data.sheets)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${r.data.fileName}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("匯出 Excel 失敗", err);
      setError("匯出失敗，請再試一次");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {busy && <BusyOverlay label="匯出 Excel 中…" />}
      {error && (
        <span role="alert" className="no-print text-[14px] text-red-700">
          {error}
        </span>
      )}
      <button type="button" onClick={run} disabled={busy} className={`${buttonClass.secondary} no-print`}>
        匯出 Excel
      </button>
    </>
  );
}
