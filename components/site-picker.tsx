"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { SITE_COOKIE } from "@/lib/data/pick-site";
import { startNavBusy } from "./busy";
import { InfoTip } from "./info-tip";

// 公糧、週報表、收款單共用的上半部：深綠色塊裡選收購點、看數字、按按鈕，下面接白色的內容。
// 電腦、平板：收購點一排按鈕（放不下會換行）；手機：一個下拉選單，不佔版面。

export interface SiteLink {
  id: number;
  label: string;
  count: number;
  /** 有待處理的事（例如週報表沒填完），名稱旁邊加橘點 */
  warn?: boolean;
}

/**
 * 新增、刪除一筆後，在選單上直接加減這個收購點的筆數。
 * 不用 router.refresh()：重新整理會讓整張表重新掛上去，游標會掉、剛打的字也會不見。
 */
const SiteCountContext = createContext<(siteId: number, delta: number) => void>(() => {});
export const useAdjustSiteCount = () => useContext(SiteCountContext);

/** 選收購點的按鈕由 SitePicker 準備好，畫在各頁自己的 SiteBanner 裡 */
const SiteNavContext = createContext<ReactNode>(null);

export function SitePicker({
  basePath,
  sites,
  activeId,
  canManage,
  children,
}: {
  basePath: string;
  sites: SiteLink[];
  activeId: number;
  canManage: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  // 自己加減的筆數；伺服器送來新的筆數（換頁、換收購點）時歸零
  const [delta, setDelta] = useState<Record<number, number>>({});
  const baseCounts = sites.map((s) => `${s.id}:${s.count}`).join();
  useEffect(() => {
    setDelta({});
  }, [baseCounts]);
  const adjust = useMemo(
    () => (siteId: number, d: number) => setDelta((m) => ({ ...m, [siteId]: (m[siteId] ?? 0) + d })),
    [],
  );
  const countOf = (s: SiteLink) => Math.max(0, s.count + (delta[s.id] ?? 0));
  const href = (id: number) => `${basePath}?site=${id}`;

  // 記住正在看的收購點：換到週報表、收款單時，沒指定就開同一個，不會跳回第一個
  useEffect(() => {
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${SITE_COOKIE}=${activeId}; path=/; max-age=31536000; samesite=lax${secure}`;
  }, [activeId]);

  const nav = (
    <>
      <select
        aria-label="收購點"
        value={activeId}
        onChange={(e) => {
          startNavBusy();
          router.push(href(Number(e.target.value)));
        }}
        className="mb-4 min-h-12 w-full rounded-lg border-r-[14px] border-transparent bg-chrome-soft px-4 text-[17px] font-bold text-white md:hidden"
      >
        {sites.map((s) => (
          <option key={s.id} value={s.id} className="bg-white text-ink">
            {s.label}（{countOf(s)} 筆）{s.warn ? "・有待補" : ""}
          </option>
        ))}
      </select>
      <nav aria-label="收購點" className="mb-4 hidden md:block">
        <ul className="flex flex-wrap gap-1.5">
          {sites.map((s) => {
            const active = s.id === activeId;
            return (
              <li key={s.id}>
                <Link
                  href={href(s.id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[16px] lg:min-h-10 ${
                    active ? "bg-gold font-bold text-gold-ink" : "bg-chrome-soft text-chrome-ink hover:bg-chrome-hover"
                  }`}
                >
                  {s.label}
                  {s.warn && (
                    <span className={`size-2 rounded-full ${active ? "bg-warn-500" : "bg-gold"}`} title="有待處理">
                      <span className="sr-only">有待處理</span>
                    </span>
                  )}
                  {countOf(s) > 0 && <span className={`tabular text-[14px] ${active ? "" : "text-chrome-muted"}`}>{countOf(s)}</span>}
                </Link>
              </li>
            );
          })}
          {canManage && (
            <li>
              <Link
                href="/settings/sites"
                className="flex min-h-11 items-center rounded-full px-3 text-[15px] text-chrome-muted underline-offset-4 hover:text-white hover:underline lg:min-h-10"
              >
                管理收購點
              </Link>
            </li>
          )}
        </ul>
      </nav>
    </>
  );

  return (
    <SiteNavContext.Provider value={nav}>
      <SiteCountContext.Provider value={adjust}>{children}</SiteCountContext.Provider>
    </SiteNavContext.Provider>
  );
}

/** 深綠色塊：收購點、名稱、合計數字、按鈕。下面的內容放進 SiteSheet，會往上疊一點 */
export function SiteBanner({
  title,
  info,
  stats,
  actions,
}: {
  title: string;
  info?: ReactNode;
  stats?: { label: string; value: string; strong?: boolean }[];
  actions?: ReactNode;
}) {
  return (
    <section className="on-dark rounded-2xl bg-chrome px-4 pb-16 pt-4 text-white md:px-6 md:pb-[68px] md:pt-5 print:hidden">
      {useContext(SiteNavContext)}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        {/* 手機上面的下拉選單已經寫著收購點，有說明要顯示時才再寫一次 */}
        <h1 className={`text-[28px] font-bold leading-tight md:text-[34px] ${info ? "" : "max-md:sr-only"}`}>
          {title}
          {info && (
            <InfoTip className="!text-chrome-muted hover:!text-white">{info}</InfoTip>
          )}
        </h1>
        {stats && (
          <dl className="grid w-full grid-cols-3 gap-x-4 gap-y-2.5 md:flex md:w-auto md:flex-wrap md:gap-x-7">
            {stats.map((s) => (
              <div key={s.label}>
                <dt className="text-[14px] text-chrome-muted">{s.label}</dt>
                <dd className={`tabular whitespace-nowrap text-[18px] font-semibold leading-tight md:text-[22px] ${s.strong ? "text-gold" : ""}`}>{s.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {actions && <div className="flex flex-wrap items-center gap-2 max-md:w-full md:ml-auto">{actions}</div>}
      </div>
    </section>
  );
}

/** 疊在深綠色塊下緣的白色內容區 */
export function SiteSheet({ children }: { children: ReactNode }) {
  return (
    <div className="relative -mt-12 rounded-xl bg-white p-3 shadow-[0_10px_30px_rgba(20,61,42,0.10)] md:mx-3 md:p-4 print:hidden">{children}</div>
  );
}
