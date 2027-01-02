import Link from "next/link";
import { count, isNull } from "drizzle-orm";
import { buttonClass } from "@/components/page-header";
import { requireUser } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { getCurrentPeriod } from "@/lib/data/period";
import { weeklyTotals } from "@/lib/calc/weeks";
import { lastChange, periodSummary } from "@/lib/data/summary";

const fmt = (n: number) => n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });

function when(d: Date) {
  const t = new Date(d.getTime() + 8 * 3600_000); // 台灣時間
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

/** 週報表填好的比例，畫成一圈 */
function Ring({ done, total }: { done: number; total: number }) {
  const length = 2 * Math.PI * 15;
  return (
    <svg viewBox="0 0 36 36" className="size-10 shrink-0 -rotate-90 fill-none" strokeWidth={4} aria-hidden="true">
      <circle cx="18" cy="18" r="15" className="stroke-line" />
      {done > 0 && (
        <circle
          cx="18"
          cy="18"
          r="15"
          strokeLinecap="round"
          strokeDasharray={`${(length * done) / total} ${length}`}
          className={done < total ? "stroke-warn-500" : "stroke-brand-600"}
        />
      )}
    </svg>
  );
}

const MAX_PENDING = 3;

export default async function Home() {
  const [user, period] = await Promise.all([requireUser(), getCurrentPeriod()]);
  const [summary, change, [noFileNo]] = await Promise.all([
    periodSummary(period),
    lastChange(),
    getDb().select({ n: count() }).from(schema.farmers).where(isNull(schema.farmers.fileNo)),
  ]);
  const { sites, totals } = summary;
  const weeks = weeklyTotals(summary.weekly);
  const weekMax = Math.max(1, ...weeks.map((w) => w.kg));

  const pending = sites.filter((s) => s.weeklyPending > 0).sort((a, b) => b.weeklyPending - a.weeklyPending);
  const noAgent = sites.filter((s) => s.site.active && s.site.remarkMode === "agent_contact" && !s.site.agentContact);
  // 週報表以外要處理的事
  const others = [
    ...sites.filter((s) => s.noName > 0).map((s) => ({ label: `${s.site.name}沒有姓名`, value: `${s.noName} 筆`, href: `/grain?site=${s.site.id}` })),
    ...(noAgent.length
      ? [
          {
            label: noAgent.length === 1 ? `${noAgent[0].site.name}代收人電話` : "代收人電話",
            value: noAgent.length === 1 ? "沒填" : `${noAgent.length} 個沒填`,
            href: `/settings/sites?edit=${noAgent[0].site.id}`,
          },
        ]
      : []),
    ...(noFileNo.n > 0 ? [{ label: "農民沒有檔號", value: `${fmt(noFileNo.n)} 位`, href: "/farmers" }] : []),
  ];
  const row = "flex min-h-11 items-center justify-between gap-3 text-[16px] underline-offset-4 hover:underline";
  const link = "relative inline-flex min-h-11 items-center text-brand-600 underline-offset-4 hover:underline";

  return (
    <div className="mx-auto max-w-[1440px]">
      <h1 className="sr-only">本期總覽</h1>
      <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <section aria-label="本期數字" className="on-dark flex min-w-0 flex-wrap items-center gap-x-12 gap-y-7 rounded-2xl bg-chrome p-6 text-white md:p-7">
          <div className="max-md:w-full">
            <p className="text-[18px] text-chrome-muted">這一期收了</p>
            <p className="tabular text-[46px] font-semibold leading-[1.1] tracking-[-0.02em] md:text-[64px]">{fmt(totals.kg)}</p>
            <p className="text-[18px] text-chrome-muted">公斤</p>
            <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
              <div>
                <dt className="text-[15px] text-chrome-muted">筆數</dt>
                <dd className="tabular text-[24px] font-semibold leading-tight">{fmt(totals.count)}</dd>
              </div>
              <div>
                <dt className="text-[15px] text-chrome-muted">收</dt>
                <dd className="tabular text-[24px] font-semibold leading-tight">{fmt(Math.round(totals.collect))}</dd>
                <dd className="text-[14px] text-chrome-muted">
                  {[
                    totals.depositMissing ? `${fmt(totals.depositMissing)} 筆入簿未填` : "",
                    totals.collectText ? `${fmt(totals.collectText)} 筆有扣` : "",
                  ]
                    .filter(Boolean)
                    .join("，")}
                </dd>
              </div>
            </dl>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href="/grain" className={buttonClass.gold}>
                {user.role === "viewer" ? "看公糧" : "輸入公糧"}
              </Link>
              {user.role === "admin" && (
                <Link href="/import" className="inline-flex min-h-11 items-center rounded-full bg-chrome-soft px-5 text-[16px] text-white hover:bg-chrome-hover">
                  匯入 Excel
                </Link>
              )}
            </div>
          </div>
          {weeks.length > 0 && (
            <div className="min-w-0 flex-1 basis-72">
              <h2 className="mb-3 text-[15px] text-chrome-muted">每週進倉（萬公斤）</h2>
              <ol className="flex gap-1.5 md:gap-2">
                {weeks.map((w, i) => (
                  <li key={i} className="tabular flex min-w-0 flex-1 flex-col items-center gap-1.5 text-[13px] text-chrome-muted">
                    <span className="flex h-[150px] w-full max-w-16 flex-col justify-end gap-1 text-center md:h-[200px]">
                      {(w.kg / 10000).toLocaleString("zh-TW", { maximumFractionDigits: 1 })}
                      <span
                        className={`block rounded-md ${w.kg === weekMax ? "bg-gold" : "bg-brand-500"}`}
                        style={{ height: `${Math.max(2, (w.kg / weekMax) * 84)}%` }}
                      />
                    </span>
                    {w.label}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>

        <section aria-label="待處理" className="flex flex-col rounded-2xl bg-gold p-6 text-gold-ink md:p-7">
          {totals.weeklyPending > 0 ? (
            <>
              <p className="tabular text-[52px] font-semibold leading-none">{fmt(totals.weeklyPending)}</p>
              <h2 className="mt-1.5 text-[19px] font-bold">筆週報表還沒填完</h2>
            </>
          ) : (
            <h2 className="text-[26px] font-bold leading-snug">{totals.count > 0 ? "週報表都填完了" : "這一期還沒有資料"}</h2>
          )}
          <ul className="mt-3">
            {pending.slice(0, MAX_PENDING).map((s) => (
              <li key={s.site.id}>
                <Link href={`/weekly?site=${s.site.id}`} className={row}>
                  <span>{s.site.weeklySheetName}</span>
                  <b className="tabular">{s.weeklyPending} 筆</b>
                </Link>
              </li>
            ))}
            {pending.length > MAX_PENDING && <li className="flex min-h-9 items-center text-[15px]">還有 {pending.length - MAX_PENDING} 個收購點</li>}
          </ul>
          {others.length > 0 && (
            <ul className="mt-2 border-t border-gold-ink/20 pt-2">
              {others.map((o) => (
                <li key={o.label}>
                  <Link href={o.href} className={row}>
                    <span>{o.label}</span>
                    <b className="tabular">{o.value}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 px-1">
        <h2 className="text-[21px] font-bold">各收購點</h2>
        {change && (
          <p className="text-[15px] text-muted">
            最後修改 {when(change.at)}
            {change.by ? `（${change.by}）` : ""}
          </p>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {sites.map((s) => {
          const named = s.count - s.noName;
          return (
            <li key={s.site.id} className="relative flex flex-col rounded-xl bg-white px-5 pb-2 pt-4 transition-shadow hover:shadow-[0_8px_24px_rgba(20,61,42,0.14)]">
              <div className="flex min-h-10 items-center justify-between gap-2">
                <h3 className="min-w-0 text-[18px] font-bold">
                  {/* 整張卡片都可以點，打開公糧 */}
                  <Link href={`/grain?site=${s.site.id}`} className="after:absolute after:inset-0 after:rounded-xl">
                    {s.site.name}
                  </Link>
                  {!s.site.active && <span className="ml-2 text-[14px] font-normal text-muted">停用</span>}
                </h3>
                {named > 0 && <Ring done={named - s.weeklyPending} total={named} />}
              </div>
              <p className="tabular mt-1 text-[24px] font-semibold leading-tight">
                {fmt(s.kg)} <span className="text-[15px] font-normal text-muted">公斤</span>
              </p>
              <p className={`text-[15px] ${s.weeklyPending > 0 ? "font-bold text-warn-700" : "text-muted"}`}>
                {s.count === 0 ? "還沒有資料" : `${s.count} 筆，週報表${s.weeklyPending > 0 ? `缺 ${s.weeklyPending} 筆` : "完成"}`}
              </p>
              <div className="mt-auto flex gap-5 pt-1 text-[15px]">
                <Link href={`/weekly?site=${s.site.id}`} className={link}>
                  週報表
                </Link>
                <Link href={`/receipts?site=${s.site.id}`} className={link}>
                  收款單
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
