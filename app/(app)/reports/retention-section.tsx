import type { FarmerSummary, Retention } from "@/lib/calc/retention";

const fmt = (n: number, digits = 0) => n.toLocaleString("zh-TW", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (n: number, d: number) => (d ? `${fmt((n / d) * 100, 1)}%` : "—");

const SHOWN = 10;

function FarmerList({
  title,
  note,
  farmers,
  siteName,
  unit,
}: {
  title: string;
  note: string;
  farmers: FarmerSummary[];
  siteName: (id: number) => string;
  unit: string;
}) {
  if (!farmers.length) return null;
  const row = (f: FarmerSummary) => (
    <tr key={f.key} className="border-b border-line-soft">
      <td className="py-1.5 pr-3 font-sans">{f.name || "（沒有姓名）"}</td>
      <td className="py-1.5 pr-3 font-sans text-ink-2">{siteName(f.siteId)}</td>
      <td className="py-1.5 text-right">{fmt(f.kg)}</td>
    </tr>
  );
  return (
    <div className="min-w-0">
      <h3 className="font-bold">
        {title}（{fmt(farmers.length)} 位）
      </h3>
      <p className="text-[13px] text-muted">{note}</p>
      <table className="tabular mt-1 w-full text-[15px]">
        <thead>
          <tr className="border-b border-line text-left text-[14px] text-ink-2">
            <th className="py-2 pr-3 font-sans font-medium">姓名</th>
            <th className="py-2 pr-3 font-sans font-medium">收購點</th>
            <th className="py-2 text-right font-sans font-medium">{unit}</th>
          </tr>
        </thead>
        <tbody>{farmers.slice(0, SHOWN).map(row)}</tbody>
      </table>
      {farmers.length > SHOWN && (
        <details className="mt-1">
          <summary className="flex min-h-11 cursor-pointer items-center text-[15px] text-brand-700 hover:underline">
            其他 {fmt(farmers.length - SHOWN)} 位
          </summary>
          <table className="tabular w-full text-[15px]">
            <tbody>{farmers.slice(SHOWN).map(row)}</tbody>
          </table>
        </details>
      )}
    </div>
  );
}

/** 報表頁「農民留存」：上一期有來的農民，這一期回來多少、誰沒來、誰是新來的 */
export function RetentionSection({
  data,
  current,
  previous,
  sites,
  inProgress,
}: {
  data: Retention;
  current: string;
  previous: string;
  sites: { id: number; name: string }[];
  /** 正在看的是作業中的那一期：資料可能還沒打完 */
  inProgress: boolean;
}) {
  const siteName = (id: number) => sites.find((s) => s.id === id)?.name ?? "—";
  const kpis = [
    { label: `${previous}的農民`, value: `${fmt(data.prevCount)} 位`, sub: `共 ${fmt(data.prevKg)} 公斤` },
    {
      label: "這一期回來",
      value: `${fmt(data.retained.length)} 位`,
      sub: `留存率 ${data.rate === null ? "—" : `${fmt(data.rate * 100, 1)}%`}・公斤 ${fmt(data.retainedPrevKg)} → ${fmt(data.retainedCurKg)}`,
      brand: true,
    },
    {
      label: "這一期沒來",
      value: `${fmt(data.churned.length)} 位`,
      sub: `上一期共 ${fmt(data.churnedKg)} 公斤，佔 ${pct(data.churnedKg, data.prevKg)}`,
      warn: data.churned.length > 0,
    },
    { label: "新來的", value: `${fmt(data.joined.length)} 位`, sub: `這一期共 ${fmt(data.joinedKg)} 公斤` },
  ];

  return (
    <>
      <h2 id="retention-h" className="text-[16px] font-bold">
        農民留存
      </h2>
      <p className="text-[13px] text-muted">
        {previous}有繳穀的農民，{current}有沒有回來。同一位農民用名冊的檔號認，換收購點繳也算回來。
      </p>

      <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-line bg-line-soft lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="flex min-w-0 flex-col gap-0.5 bg-white px-4 py-3">
            <span className="truncate text-[14px] text-muted">{k.label}</span>
            <span className={`tabular text-xl font-semibold ${k.brand ? "text-brand-700" : k.warn ? "text-warn-700" : "text-ink"}`}>
              {k.value}
            </span>
            <span className="text-[13px] text-muted">{k.sub}</span>
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-col gap-1 text-[14px] text-ink-2">
        {data.pending.length > 0 && (
          <span>
            另外有 {fmt(data.pending.length)} 位在這一期的名單上、但公斤還沒填，先不算回來也不算沒來。填完之後留存率會再變。
          </span>
        )}
        {inProgress && data.churned.length > 0 && (
          <span className="text-warn-700">
            {current}還在進行中：還沒打進系統的農民也會先列在「沒來」，等資料打完再看比較準。
          </span>
        )}
        {data.byNameCount > 0 && (
          <span>
            有 {fmt(data.byNameCount)} 位沒有檔號，只能用姓名比對；兩期的姓名寫法不同時，會被算成一位沒來、一位新來。到「農民」補上檔號會更準。
          </span>
        )}
      </div>

      {data.bySite.length > 1 && (
        <div className="mt-4 overflow-x-auto">
          <table className="tabular w-full min-w-[520px] text-[15px]">
            <thead>
              <tr className="border-b border-line text-left text-[14px] text-ink-2">
                <th className="py-2 pr-3 font-sans font-medium">收購點（依{previous}）</th>
                <th className="py-2 pr-3 text-right font-sans font-medium">上一期人數</th>
                <th className="py-2 pr-3 text-right font-sans font-medium">回來</th>
                <th className="py-2 pr-3 text-right font-sans font-medium">還沒填</th>
                <th className="py-2 pr-3 text-right font-sans font-medium">沒來</th>
                <th className="py-2 text-right font-sans font-medium">留存率</th>
              </tr>
            </thead>
            <tbody>
              {data.bySite.map((s) => (
                <tr key={s.siteId} className="border-b border-line-soft">
                  <td className="py-1.5 pr-3 font-sans">{siteName(s.siteId)}</td>
                  <td className="py-1.5 pr-3 text-right">{fmt(s.prev)}</td>
                  <td className="py-1.5 pr-3 text-right">{fmt(s.retained)}</td>
                  <td className="py-1.5 pr-3 text-right text-muted">{s.pending ? fmt(s.pending) : "—"}</td>
                  <td className={`py-1.5 pr-3 text-right ${s.churned ? "text-warn-700" : "text-muted"}`}>{s.churned ? fmt(s.churned) : "—"}</td>
                  <td className="py-1.5 text-right">{pct(s.retained, s.prev)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <FarmerList
          title="沒來的農民"
          note={`照${previous}的公斤由大到小；量大的值得先問一聲`}
          farmers={data.churned}
          siteName={siteName}
          unit="上一期公斤"
        />
        <FarmerList
          title="新來的農民"
          note={`${previous}沒有、${current}有繳穀`}
          farmers={data.joined}
          siteName={siteName}
          unit="這一期公斤"
        />
      </div>
    </>
  );
}
