"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { savePeriodCalc, savePeriodMoisture } from "@/app/actions/periods";
import { saveVendorName } from "@/app/actions/settings";
import type { CalcSettings } from "@/lib/data/settings";
import { InfoTip } from "@/components/info-tip";
import { Field, inputClass, SaveButton, Section, useSave } from "./ui";

export function SettingsCalc({
  periodId,
  settings,
  periodLabel,
}: {
  periodId: number;
  settings: CalcSettings;
  periodLabel: string;
}) {
  return (
    <Section
      id="calc-panel"
      title={`計算參數：${periodLabel}`}
      description={
        <>
          <span>只改這一期，其他期別不受影響。改了之後，這一期已經輸入的資料也會用新的數字重算。</span>
          <span>利 = 分 × 每分利；運費 = 公斤 × 每公斤運費。</span>
          <span>每公頃收購量照農會核定通知單填，輸入公糧時打面積就會先算出建議數量；空白就不建議。</span>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <CalcForm periodId={periodId} settings={settings} />
        <MoistureTable periodId={periodId} rows={settings.moistureRates} />
        <VendorForm vendorName={settings.vendorName} />
      </div>
    </Section>
  );
}

const numText = (n: number | null) => (n === null ? "" : String(n));

function CalcForm({ periodId, settings }: { periodId: number; settings: CalcSettings }) {
  const router = useRouter();
  const initial = {
    interestPerFen: String(settings.rates.interestPerFen),
    freightPerKg: String(settings.rates.freightPerKg),
    planKgPerHa: numText(settings.planKgPerHa),
    guideKgPerHa: numText(settings.guideKgPerHa),
  };
  const [form, setForm] = useState(initial);
  const { status, run } = useSave();
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  const save = () =>
    run(async () => {
      const interestPerFen = Number(form.interestPerFen);
      const freightPerKg = Number(form.freightPerKg);
      const optionalInt = (s: string) => (s.trim() === "" ? null : Number(s.replace(/,/g, "")));
      const planKgPerHa = optionalInt(form.planKgPerHa);
      const guideKgPerHa = optionalInt(form.guideKgPerHa);
      if ([interestPerFen, freightPerKg, planKgPerHa ?? 0, guideKgPerHa ?? 0].some((n) => !Number.isFinite(n))) return "請填數字";
      if (
        (form.interestPerFen !== initial.interestPerFen || form.freightPerKg !== initial.freightPerKg) &&
        !confirm("改了之後，這一期所有公糧資料的利、運費、先付、收都會依新數字重算。確定嗎？")
      ) {
        return "已取消";
      }
      const r = await savePeriodCalc(periodId, { interestPerFen, freightPerKg, planKgPerHa, guideKgPerHa });
      if (!r.ok) return r.error;
      setForm({
        interestPerFen: String(interestPerFen),
        freightPerKg: String(freightPerKg),
        planKgPerHa: numText(planKgPerHa),
        guideKgPerHa: numText(guideKgPerHa),
      });
      router.refresh();
      return null;
    });

  const numberInput = (key: keyof typeof form, mode: "decimal" | "numeric", placeholder?: string) => (
    <input className={`${inputClass} tabular text-right`} inputMode={mode} value={form[key]} placeholder={placeholder} onChange={set(key)} />
  );

  return (
    <div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="每分利">{numberInput("interestPerFen", "decimal")}</Field>
        <Field label="每公斤運費">{numberInput("freightPerKg", "decimal")}</Field>
        <Field label="每公頃計畫收購（公斤）">{numberInput("planKgPerHa", "numeric", "例：2500")}</Field>
        <Field label="每公頃輔導收購（公斤）">{numberInput("guideKgPerHa", "numeric", "例：1900")}</Field>
      </div>
      <div className="mt-3">
        <SaveButton status={status} dirty={dirty} onClick={save} />
      </div>
    </div>
  );
}

function VendorForm({ vendorName }: { vendorName: string }) {
  const router = useRouter();
  const [value, setValue] = useState(vendorName);
  const { status, run } = useSave();
  return (
    <div className="border-t border-line-soft pt-5">
      <h3 className="font-bold">
        週報表上的繳交業者
        <InfoTip>所有期別共用。</InfoTip>
      </h3>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="w-60">
          <input className={inputClass} value={value} aria-label="繳交業者" onChange={(e) => setValue(e.target.value)} />
        </div>
        <SaveButton
          status={status}
          dirty={value !== vendorName}
          onClick={() =>
            run(async () => {
              const r = await saveVendorName(value);
              if (!r.ok) return r.error;
              router.refresh();
              return null;
            })
          }
        />
      </div>
    </div>
  );
}

function MoistureTable({ periodId, rows }: { periodId: number; rows: { moisture: number; rate: number }[] }) {
  const router = useRouter();
  const initial = rows.map((r) => ({ moisture: String(r.moisture), rate: String(r.rate) }));
  const [form, setForm] = useState(initial);
  const { status, run } = useSave();
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const update = (i: number, key: "moisture" | "rate", value: string) =>
    setForm((f) => f.map((r, j) => (j === i ? { ...r, [key]: value } : r)));

  const save = () =>
    run(async () => {
      const parsed = form.map((r) => ({ moisture: Number(r.moisture), rate: Number(r.rate) }));
      if (parsed.some((r) => !Number.isFinite(r.moisture) || !Number.isFinite(r.rate) || r.moisture === 0)) return "請填數字";
      const sorted = parsed.sort((a, b) => a.moisture - b.moisture);
      const r = await savePeriodMoisture(periodId, sorted);
      if (!r.ok) return r.error;
      // 統一成資料庫的寫法（0.70 → 0.7），儲存後才不會一直顯示「有修改」
      setForm(sorted.map((x) => ({ moisture: String(x.moisture), rate: String(x.rate) })));
      router.refresh();
      return null;
    });

  return (
    <div>
      <h3 className="font-bold">
        水分折算率
        <InfoTip>
          <span>濕稻穀數量 = 公斤 ÷ 折算率。</span>
          <span>水分介於兩列之間時用較小那一列；低於最小那一列時，週報表的濕穀數量留白。</span>
        </InfoTip>
      </h3>
      <table className="tabular mt-3 w-full max-w-md text-[15px]">
        <thead>
          <tr className="text-ink-2">
            <th className="pb-1 text-left font-sans font-medium">水分（%）</th>
            <th className="pb-1 text-left font-sans font-medium">折算率</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {form.map((r, i) => (
            <tr key={i}>
              <td className="py-1 pr-2">
                <input
                  aria-label={`第 ${i + 1} 列水分`}
                  className={`${inputClass} text-right`}
                  inputMode="numeric"
                  value={r.moisture}
                  onChange={(e) => update(i, "moisture", e.target.value)}
                />
              </td>
              <td className="py-1 pr-2">
                <input
                  aria-label={`第 ${i + 1} 列折算率`}
                  className={`${inputClass} text-right`}
                  inputMode="decimal"
                  value={r.rate}
                  onChange={(e) => update(i, "rate", e.target.value)}
                />
              </td>
              <td>
                <button
                  type="button"
                  onClick={() => setForm((f) => f.filter((_, j) => j !== i))}
                  aria-label={`刪除第 ${i + 1} 列`}
                  className="min-h-11 whitespace-nowrap rounded-full px-3 font-sans text-[15px] text-red-700 hover:bg-red-50 hover:underline"
                >
                  刪除
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setForm((f) => [...f, { moisture: "", rate: "" }])}
          className="min-h-11 rounded-full border border-field bg-white px-4 text-[15px] text-ink hover:border-brand-600"
        >
          ＋ 加一列
        </button>
        <SaveButton status={status} dirty={dirty} onClick={save} />
      </div>
    </div>
  );
}
