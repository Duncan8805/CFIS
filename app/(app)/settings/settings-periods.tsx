"use client";

import { useState, useTransition } from "react";
import { BusyLabel } from "@/components/busy";
import { useRouter } from "next/navigation";
import { setPeriodClosed } from "@/app/actions/periods";
import { Section } from "./ui";

export interface PeriodRow {
  id: number;
  label: string;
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
      title="期別結案"
      description="帳對完的期別可以結案。結案後公糧、週報表、匯入、計算參數都不能改，只能看和列印；要改時再解鎖。"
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
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-[15px] text-red-700">
          {error}
        </p>
      )}
    </Section>
  );
}
