import Link from "next/link";
import { count, isNull } from "drizzle-orm";
import { buttonClass, PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { getCurrentPeriod, periodLabel } from "@/lib/data/period";
import { lastChange, periodSummary } from "@/lib/data/summary";

const fmt = (n: number) => n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });

function when(d: Date) {
  const t = new Date(d.getTime() + 8 * 3600_000); // 台灣時間
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

interface Todo {
  title: string;
  detail: string;
  action: string;
  href: string;
}

export default async function Home() {
  const [user, period] = await Promise.all([requireUser(), getCurrentPeriod()]);
  const [summary, change, [noFileNo]] = await Promise.all([
    periodSummary(period),
    lastChange(),
    getDb().select({ n: count() }).from(schema.farmers).where(isNull(schema.farmers.fileNo)),
  ]);
  const { sites, totals } = summary;
  const activeSites = sites.filter((s) => s.site.active);

  const noAgent = activeSites.filter((s) => s.site.remarkMode === "agent_contact" && !s.site.agentContact);
  const pendingSites = sites.filter((s) => s.weeklyPending > 0).sort((a, b) => b.weeklyPending - a.weeklyPending);
  const todos: Todo[] = [
    ...pendingSites.map((s) => ({
      title: `${s.site.weeklySheetName}：週報表 ${s.weeklyPending} 筆沒有日期或水分`,
      detail: s.weeklyPending === s.count ? "整張週報表都還沒填" : `共 ${s.count} 筆，其他已填好`,
      action: "去補",
      href: `/weekly?site=${s.site.id}`,
    })),
    ...sites
      .filter((s) => s.noName > 0)
      .map((s) => ({
        title: `${s.site.name}：${s.noName} 筆沒有姓名`,
        detail: "",
        action: "查看",
        href: `/grain?site=${s.site.id}`,
      })),
    ...(noAgent.length
      ? [
          {
            title: noAgent.length === 1 ? `${noAgent[0].site.name}：代收人電話未填` : `${noAgent.length} 個收購點的代收人電話未填`,
            detail: noAgent.length > 1 ? noAgent.map((s) => s.site.name).join("、") : "",
            action: "設定",
            href: `/settings/sites?edit=${noAgent[0].site.id}`,
          },
        ]
      : []),
    ...(noFileNo.n > 0
      ? [
          {
            title: `農民名冊：${noFileNo.n} 位還沒有檔號`,
            detail: "",
            action: "去補",
            href: "/farmers",
          },
        ]
      : []),
  ];

  const stats = [
    { label: "公糧筆數", value: fmt(totals.count), sub: `${activeSites.length} 個收購點` },
    { label: "總公斤", value: fmt(totals.kg), sub: "" },
    {
      label: "週報表待補",
      value: fmt(totals.weeklyPending),
      sub: pendingSites.length
        ? pendingSites
            .slice(0, 3)
            .map((s) => `${s.site.weeklySheetName} ${s.weeklyPending}`)
            .join("、") + (pendingSites.length > 3 ? "…" : "")
        : "全部填好了",
      warn: totals.weeklyPending > 0,
    },
    {
      label: "收",
      unit: "NT$",
      value: fmt(Math.round(totals.collect)),
      sub: [
        totals.collectText ? `另有 ${totals.collectText} 筆寫「扣」` : "",
        totals.depositMissing ? `${totals.depositMissing} 筆入簿未填` : "",
      ]
        .filter(Boolean)
        .join("・"),
      brand: true,
    },
  ];

  // 合計列：跟各列同一套算法
  const named = sites.reduce((n, s) => n + (s.count - s.noName), 0);
  const cell = "border-b border-line-soft px-3 py-2.5";

  return (
    <div className="max-w-[1280px]">
      <PageHeader
        title="本期總覽"
        context={`${periodLabel(period)}・${activeSites.length} 個收購點`}
        description={change ? `最後修改 ${when(change.at)}${change.by ? `（${change.by}）` : ""}` : undefined}
        actions={
          <>
            {user.role === "admin" && (
              <Link href="/import" className={buttonClass.secondary}>
                匯入 Excel
              </Link>
            )}
            <Link href="/grain" className={buttonClass.primary}>
              ＋ 輸入公糧
            </Link>
          </>
        }
      />

      {/* 一條有直線分隔的數字列（像試算表的表頭），不是一張張卡片 */}
      <section
        aria-label="本期數字"
        className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line-soft xl:grid-cols-4"
      >
        {stats.map((s) => (
          <div key={s.label} className="flex min-w-0 flex-col gap-0.5 bg-white px-4 py-3">
            <span className="text-[14px] text-muted">{s.label}</span>
            <span
              className={`tabular whitespace-nowrap text-[19px] font-semibold leading-tight md:text-[24px] xl:text-[26px] ${s.warn ? "text-warn-700" : s.brand ? "text-brand-700" : "text-ink"}`}
            >
              {s.unit && <span className="max-md:hidden">{s.unit} </span>}
              {s.value}
            </span>
            {s.sub && <span className="text-[14px] text-muted md:truncate">{s.sub}</span>}
          </div>
        ))}
      </section>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <section
          aria-labelledby="sites-h"
          className="min-w-0 flex-1 overflow-hidden rounded-xl border border-line bg-white order-2 lg:order-1"
        >
          <div className="flex flex-wrap items-baseline gap-x-3 border-b border-line bg-head px-3.5 py-2.5">
            <h2 id="sites-h" className="text-[16px] font-bold">
              各收購點
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse whitespace-nowrap text-[15px]">
              <thead>
                <tr className="bg-head text-left text-[15px] text-ink-2">
                  <th className="w-10 border-b border-line-soft px-1 py-2 text-center text-[13px] font-medium text-muted">#</th>
                  <th className={`${cell} font-bold`}>收購點</th>
                  <th className={`${cell} text-right font-bold`}>筆數</th>
                  <th className={`${cell} text-right font-bold`}>公斤</th>
                  <th className={`${cell} font-bold`}>週報表（日期、水分）</th>
                  <th className={`${cell} font-bold`}>前往</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s, i) => {
                  const named = s.count - s.noName;
                  const done = named - s.weeklyPending;
                  const complete = s.weeklyPending === 0;
                  return (
                    <tr key={s.site.id}>
                      <td className="tabular border-b border-line-soft px-1 text-center text-[13px] text-muted">{i + 1}</td>
                      <td className={`${cell} font-medium`}>
                        <Link href={`/grain?site=${s.site.id}`} className="inline-flex min-h-11 min-w-16 items-center text-ink underline-offset-4 hover:text-brand-700 hover:underline lg:min-h-0 lg:min-w-0">
                          {s.site.name}
                        </Link>
                        {!s.site.active && <span className="ml-2 text-[13px] text-muted">停用</span>}
                      </td>
                      <td className={`${cell} tabular text-right`}>{s.count}</td>
                      <td className={`${cell} tabular text-right`}>{fmt(s.kg)}</td>
                      <td className={`${cell} ${s.count > 0 && !complete ? "bg-warn-50" : ""}`}>
                        {s.count > 0 && (
                          <span className={`text-[14px] ${complete ? "text-ink-2" : "font-bold text-warn-800"}`}>
                            {complete ? (
                              "✓ 完成"
                            ) : (
                              <>
                                <span className="tabular">
                                  {done} / {named}
                                </span>
                                <span className="ml-2">缺 </span><span className="tabular">{s.weeklyPending}</span>
                              </>
                            )}
                          </span>
                        )}
                      </td>
                      <td className={`${cell} text-[15px]`}>
                        <Link href={`/grain?site=${s.site.id}`} className="inline-flex min-h-11 items-center px-1 text-brand-600 underline-offset-4 hover:text-brand-700 hover:underline lg:min-h-0 lg:px-0">
                          公糧
                        </Link>
                        ・
                        <Link href={`/weekly?site=${s.site.id}`} className="inline-flex min-h-11 items-center px-1 text-brand-600 underline-offset-4 hover:text-brand-700 hover:underline lg:min-h-0 lg:px-0">
                          週報表
                        </Link>
                        ・
                        <Link href={`/receipts?site=${s.site.id}`} className="inline-flex min-h-11 items-center px-1 text-brand-600 underline-offset-4 hover:text-brand-700 hover:underline lg:min-h-0 lg:px-0">
                          收款單
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {sites.length > 0 && (
                <tfoot>
                  <tr className="bg-head font-bold [&>td]:border-line">
                    <td className="border-b px-1" />
                    <td className={cell}>合計</td>
                    <td className={`${cell} tabular text-right`}>{fmt(totals.count)}</td>
                    <td className={`${cell} tabular text-right`}>{fmt(totals.kg)}</td>
                    <td className={`${cell} tabular text-[14px]`}>
                      {named - totals.weeklyPending} / {named}
                    </td>
                    <td className={cell} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        {todos.length > 0 && (
          <section
            aria-labelledby="todo-h"
            className="overflow-hidden rounded-xl border border-warn-line bg-white order-1 lg:order-2 lg:w-[360px] lg:shrink-0"
          >
            <h2 id="todo-h" className="border-b border-warn-line bg-warn-50 px-3.5 py-2.5 text-[16px] font-bold text-warn-800">
              待處理　<span className="tabular">{todos.length}</span>
            </h2>
            <ul className="flex flex-col">
              {todos.slice(0, 8).map((t) => (
                <li key={t.title} className="flex items-center gap-3 border-b border-line-soft px-3.5 py-2.5 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{t.title}</div>
                    {t.detail && <div className="text-[14px] text-muted">{t.detail}</div>}
                  </div>
                  <Link
                    href={t.href}
                    className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-field bg-white px-3 text-[15px] font-bold text-brand-700 hover:border-brand-600"
                  >
                    {t.action}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
