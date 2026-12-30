import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { getCurrentPeriod, listPeriods, periodLabel, periodShort } from "@/lib/data/period";
import { listSites } from "@/lib/data/sites";
import { periodSummary, type PeriodSummary } from "@/lib/data/summary";
import { getCalcSettings } from "@/lib/data/settings";
import { prepaidRows } from "@/lib/data/prepaid";
import { PrepaidSimulator } from "./prepaid-sim";
import { ExportButton } from "./export-button";
import { RetentionSection } from "./retention-section";
import { farmerRows } from "@/lib/data/retention";
import { retention } from "@/lib/calc/retention";
import { previousPeriod } from "@/lib/grain/roster";
import { PrintButton, SiteTable, TrendChart, type SiteRow, type TrendPoint } from "./reports-client";

export const metadata: Metadata = { title: "報表" };

const fmt = (n: number, digits = 0) => n.toLocaleString("zh-TW", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const perKg = (deposit: number, kg: number) => (kg ? deposit / kg : 0);

/** 週報表的進倉日期 → 那一週的星期一（M/D） */
function weekOf(date: string): { key: string; label: string } {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return { key: d.toISOString().slice(0, 10), label: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` };
}

function median(values: number[]) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export default async function ReportsPage() {
  const [period, periods, sites] = await Promise.all([getCurrentPeriod(), listPeriods(), listSites({ includeInactive: true })]);
  // 趨勢只看到正在看的這一期為止（看舊期別時不會出現之後的期別）
  const upTo = periods.filter((p) => p.rocYear < period.rocYear || (p.rocYear === period.rocYear && p.term <= period.term)).reverse();
  const summaries = new Map<number, PeriodSummary>(
    await Promise.all(upTo.map(async (p) => [p.id, await periodSummary(p, sites)] as const)),
  );
  const summary = summaries.get(period.id)!;
  // 互不相依的查詢一起送出去，不要一個等一個
  const prevPeriod = previousPeriod(period, periods);
  const [calc, curFarmers, prevFarmers] = await Promise.all([
    getCalcSettings(period),
    farmerRows(period.id),
    prevPeriod ? farmerRows(prevPeriod.id) : null,
  ]);
  const simRows = await prepaidRows(period, sites, calc);
  // 農民留存：跟緊接在前面的那一期比
  const retentionData = prevFarmers ? retention(prevFarmers, curFarmers) : null;
  const perHa = (calc.planKgPerHa ?? 0) + (calc.guideKgPerHa ?? 0);
  const planNote = perHa ? `每公頃 ${fmt(perHa)} 公斤` : null;
  const t = summary.totals;
  const avgPerKg = perKg(t.deposit, t.depositKg);

  const trend: TrendPoint[] = upTo.map((p) => {
    const s = summaries.get(p.id)!.totals;
    return { label: periodShort(p), kg: s.kg, deposit: s.deposit, collect: s.collect, freight: s.freight, perKg: perKg(s.deposit, s.depositKg) };
  });

  // 每週進倉公斤（依週報表濕穀進儲日期）
  const weeks = new Map<string, { label: string; kg: number }>();
  for (const w of summary.weekly) {
    if (!w.intakeDate || !w.kg) continue;
    const { key, label } = weekOf(w.intakeDate);
    weeks.set(key, { label, kg: (weeks.get(key)?.kg ?? 0) + w.kg });
  }
  const weekList = [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  const weekMax = Math.max(1, ...weekList.map((w) => w.kg));

  // 農民集中度
  const fk = [...summary.farmerKg].sort((a, b) => b - a);
  const top = fk.slice(0, Math.max(1, Math.ceil(fk.length * 0.1)));
  const topShare = fk.length ? top.reduce((n, v) => n + v, 0) / fk.reduce((n, v) => n + v, 0) : 0;
  const recordKg = summary.weekly.map((w) => w.kg).filter((v): v is number => v !== null && v > 0);

  const siteRows: SiteRow[] = summary.sites
    .filter((s) => s.count > 0)
    .map((s) => {
      const per = s.depositMissing === s.count ? null : perKg(s.deposit, s.depositKg);
      return {
        id: s.site.id,
        name: s.site.name,
        kg: s.kg,
        share: t.kg ? s.kg / t.kg : 0,
        deposit: s.depositMissing === s.count ? null : s.deposit,
        collect: s.depositMissing === s.count ? null : s.collect,
        freight: s.freight,
        perKg: per,
        low: per !== null && avgPerKg > 0 && per < avgPerKg * 0.95,
        collectText: s.collectText,
        depositMissing: s.depositMissing,
      };
    });

  const kpis = [
    { label: "入簿總額", unit: "NT$", value: fmt(t.deposit), sub: t.depositMissing ? `${t.depositMissing} 筆入簿未填，不列入` : "" },
    { label: "收（應收）", unit: "NT$", value: fmt(t.collect), sub: t.collectText ? `另有 ${t.collectText} 筆寫「扣」` : "", brand: true },
    { label: "先付", unit: "NT$", value: fmt(t.prepaid), sub: `利 ${fmt(t.interest)} − 運費 ${fmt(t.freight)}` },
    { label: "運費", unit: "NT$", value: fmt(t.freight), sub: `平均每公斤 ${t.kg ? fmt(t.freight / t.kg, 2) : "—"}` },
    { label: "總公斤", value: fmt(t.kg), sub: `${fmt(t.count)} 筆・分合計 ${fmt(t.fen, 2)}` },
    { label: "平均入簿／公斤", unit: "NT$", value: fmt(avgPerKg, 2), sub: "" },
  ];

  const card = "rounded-xl border border-line bg-white p-4";

  return (
    <div className="flex max-w-[1280px] flex-col gap-4">
      <PageHeader
        title="報表"
        context={`${periodLabel(period)}・${summary.sites.filter((s) => s.count > 0).length} 個收購點・${fmt(t.count)} 筆`}
        actions={
          <>
            <ExportButton periodId={period.id} />
            <PrintButton />
          </>
        }
      />

      <section aria-label="本期金額" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line-soft lg:grid-cols-3">
        {kpis.map((k) => (
          <div key={k.label} className="flex min-w-0 flex-col gap-0.5 bg-white px-4 py-3">
            <span className="text-[14px] text-muted">{k.label}</span>
            <span className={`tabular whitespace-nowrap text-[19px] font-semibold md:text-[24px] ${k.brand ? "text-brand-700" : "text-ink"}`}>
              {k.unit && <span className="max-md:hidden">{k.unit} </span>}
              {k.value}
            </span>
            {k.sub && <span className="text-[14px] text-muted md:truncate">{k.sub}</span>}
          </div>
        ))}
      </section>

      <section aria-labelledby="trend-h" className={card}>
        <TrendChart points={trend} />
      </section>

        <section aria-labelledby="week-h" className={card}>
          <h2 id="week-h" className="text-[16px] font-bold">
            每週進倉公斤
          </h2>
          {weekList.length ? (
            <>
              <Bars items={weekList.map((w) => ({ label: w.label, value: w.kg, text: w.kg >= 10000 ? `${Math.round(w.kg / 10000)}萬` : fmt(w.kg) }))} max={weekMax} highlight={(v) => v >= weekMax * 0.9} />
            </>
          ) : (
            <p className="mt-6 text-[15px] text-muted">週報表還沒有填進倉日期</p>
          )}
        </section>

      <section aria-labelledby="site-h" className={`${card} !p-0 overflow-hidden`}>
        <div className="flex flex-wrap items-baseline gap-3 border-b border-line bg-head px-4 py-2.5">
          <h2 id="site-h" className="text-[16px] font-bold">
            各收購點
          </h2>
        </div>
        <SiteTable rows={siteRows} totals={{ kg: t.kg, deposit: t.deposit, collect: t.collect, freight: t.freight, perKg: avgPerKg }} />
      </section>

      <section aria-labelledby="prepaid-h" className={card}>
        <PrepaidSimulator
          rows={simRows}
          sites={summary.sites.map((x) => ({ id: x.site.id, name: x.site.name }))}
          rates={calc.rates}
          planNote={planNote}
        />
      </section>

      <section aria-labelledby="farmer-h" className={card}>
        <h2 id="farmer-h" className="mb-3 text-[16px] font-bold">
          農民
        </h2>
        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-line bg-line-soft sm:grid-cols-3">
          <div className="bg-white px-4 py-3">
            <div className="text-[13px] text-muted">本期農民人數</div>
            <div className="tabular text-2xl font-bold">{fmt(fk.length)}</div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-[13px] text-muted">每筆公斤中位數</div>
            <div className="tabular text-2xl font-bold">{fmt(median(recordKg))}</div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-[13px] text-muted">前 10% 農民佔的公斤</div>
            <div className="tabular text-2xl font-bold">{fmt(topShare * 100, 1)}%</div>
          </div>
        </div>
      </section>

      <section aria-labelledby="retention-h" className={card}>
        {retentionData && prevPeriod && retentionData.prevCount > 0 ? (
          <RetentionSection
            data={retentionData}
            current={periodLabel(period)}
            previous={periodLabel(prevPeriod)}
            sites={sites.map((x) => ({ id: x.id, name: x.name }))}
            inProgress={period.id === periods[0]?.id && !period.closedAt}
          />
        ) : (
          <>
            <h2 id="retention-h" className="text-[16px] font-bold">
              農民留存
            </h2>
            <p className="mt-2 text-[15px] text-muted">
              {prevPeriod
                ? `${periodLabel(prevPeriod)}沒有公斤資料，沒辦法比較`
                : `${periodLabel(period)}之前沒有更早的期別`}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function Bars({
  items,
  max,
  highlight,
}: {
  items: { label: string; value: number; text: string }[];
  max: number;
  highlight?: (v: number) => boolean;
}) {
  return (
    <div className="mt-4 overflow-x-auto overflow-y-hidden">
      <div className="flex min-w-max items-end gap-2" style={{ height: 196 }}>
        {items.map((it) => (
          <div key={it.label} className="flex w-12 flex-col items-center justify-end gap-1 self-stretch">
            <span className="tabular text-[13px] text-ink-2">{it.text}</span>
            <div
              className={`w-9 rounded-t-[2px] ${highlight?.(it.value) ? "bg-brand-600" : "bg-brand-200"}`}
              style={{ height: `${Math.max(2, Math.round((it.value / max) * 160))}px` }}
            />
          </div>
        ))}
      </div>
      <div className="flex min-w-max gap-2 border-t border-line pt-1.5">
        {items.map((it) => (
          <span key={it.label} className="w-12 text-center text-[13px] text-muted">
            {it.label}
          </span>
        ))}
      </div>
    </div>
  );
}
