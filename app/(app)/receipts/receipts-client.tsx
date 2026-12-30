"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { buttonClass } from "@/components/page-header";
import { SiteBanner, SiteSheet } from "@/components/site-picker";
import { money, ReceiptSlip, type ReceiptAccount, type ReceiptData } from "./receipt-slip";

const PER_PAGE = 6;

/** 原本產生器的「略過金額為 0 的列」：入簿和收都沒有金額的不印 */
const isZero = (r: ReceiptData) => !r.deposit && !r.collect && !r.collectText;

export function ReceiptsClient({
  siteName,
  receipts,
  accounts,
}: {
  siteName: string;
  receipts: ReceiptData[];
  accounts: ReceiptAccount[];
}) {
  const [skipZero, setSkipZero] = useState(true);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [accountIds, setAccountIds] = useState<Set<number>>(new Set(accounts.map((a) => a.id)));
  const [listOpen, setListOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pageNo, setPageNo] = useState(0);
  const previewRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);

  const candidates = useMemo(() => receipts.filter((r) => !(skipZero && isZero(r))), [receipts, skipZero]);
  // 找人時，名單、預覽、列印都只剩符合的人：看到幾張就印幾張
  const q = query.trim().toUpperCase();
  const matched = q ? candidates.filter((r) => `${r.name} ${r.phone ?? ""}`.toUpperCase().includes(q)) : candidates;
  const selected = matched.filter((r) => !excluded.has(r.id));
  const chosenAccounts = accounts.filter((a) => accountIds.has(a.id));

  const pages: (ReceiptData | null)[][] = [];
  for (let i = 0; i < selected.length; i += PER_PAGE) {
    pages.push(Array.from({ length: PER_PAGE }, (_, j) => selected[i + j] ?? null));
  }

  const current = Math.min(pageNo, Math.max(0, pages.length - 1));
  const goTo = (n: number) => {
    setPageNo(n);
    previewRef.current?.scrollIntoView({ block: "start" });
  };

  // 帳號那幾行比格子寬時（分部名稱特別長）自動縮小字級，跟原本的產生器一樣
  useLayoutEffect(() => {
    pagesRef.current?.querySelectorAll<HTMLElement>(".accts-front").forEach((el) => {
      el.style.fontSize = "";
      let size = 14;
      while (el.scrollWidth > el.clientWidth && size > 7) {
        size -= 0.5;
        el.style.fontSize = `${size}pt`;
      }
    });
  });

  const toggle = <T,>(set: Set<T>, value: T) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  return (
    <>
      <SiteBanner
        title={siteName}
        stats={[
          { label: "要印", value: `${selected.length} 張` },
          { label: "A4", value: `${pages.length} 頁` },
        ]}
        actions={
          <>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPageNo(0);
              }}
              aria-label="找姓名或電話"
              placeholder="找姓名或電話"
              className="min-h-11 min-w-0 rounded-full bg-white px-4 text-[16px] text-ink outline-none placeholder:text-ghost focus:ring-[3px] focus:ring-gold max-md:flex-1 lg:w-56"
            />
            <button type="button" onClick={() => window.print()} disabled={!selected.length} className={`${buttonClass.gold} px-8`}>
              {q ? `列印這 ${selected.length} 張` : "列印"}
            </button>
          </>
        }
      />
      <SiteSheet>
      <section className="flex flex-col text-[15px]">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-1">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={skipZero}
              onChange={(e) => setSkipZero(e.target.checked)}
              className="size-[22px] shrink-0 accent-brand-600"
            />
            略過金額為 0 的
          </label>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-0 border-line sm:border-l sm:pl-4">
            <span className="text-ink-2">帳號：</span>
            {accounts.map((a) => (
              <label key={a.id} className="flex min-h-11 cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={accountIds.has(a.id)}
                  onChange={() => setAccountIds((s) => toggle(s, a.id))}
                  className="size-[22px] shrink-0 accent-brand-600"
                />
                {a.org}
              </label>
            ))}
            {accounts.length === 0 && <span className="font-bold text-warn-700">還沒有設定農會帳號</span>}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 px-1 text-ink-2">
          {candidates.length < receipts.length && <span>略過 {receipts.length - candidates.length} 筆金額為 0</span>}
          <button
            type="button"
            onClick={() => setListOpen((v) => !v)}
            aria-expanded={listOpen}
            className="min-h-11 rounded-full px-1 font-bold text-brand-700 underline underline-offset-4 hover:bg-brand-50"
          >
            {listOpen ? "收起名單" : "選擇要印的農民"}
          </button>
        </div>

        {listOpen && (
          <div className="border-t border-line-soft px-1 pt-3">
            <div className="mb-2 flex gap-2">
              <button type="button" onClick={() => setExcluded((s) => new Set([...s].filter((id) => !matched.some((r) => r.id === id))))} className={buttonClass.secondary}>
                全選
              </button>
              <button
                type="button"
                onClick={() => setExcluded((s) => new Set([...s, ...matched.map((r) => r.id)]))}
                className={buttonClass.secondary}
              >
                全不選
              </button>
            </div>
            <ul className="grid grid-cols-1 gap-x-4 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
              {matched.map((r) => (
                <li key={r.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 border-b border-line-soft">
                    <input
                      type="checkbox"
                      checked={!excluded.has(r.id)}
                      onChange={() => setExcluded((s) => toggle(s, r.id))}
                      className="size-[22px] shrink-0 accent-brand-600"
                    />
                    <span className="truncate">{r.name}</span>
                    <span className="tabular ml-auto text-[14px] text-muted">{r.collectText ?? money(r.collect)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      </SiteSheet>

      {selected.length === 0 ? (
        <p className="mt-5 rounded-lg border border-dashed border-field bg-white p-6 text-center text-[15px] text-muted print:hidden">
          {receipts.length === 0 ? "這個收購點還沒有公糧資料。" : q && !matched.length ? `找不到「${query.trim()}」。` : "沒有要印的收款單。"}
        </p>
      ) : (
        // 螢幕上縮小預覽，一次看一頁；列印時是實際大小、全部一起印
        <div ref={previewRef} className="mt-5 scroll-mt-20 md:scroll-mt-3 print:mt-0">
        {pages.length > 1 && <Pager pages={pages} current={current} onChange={goTo} />}
        <div className="-mx-4 overflow-x-auto overflow-y-hidden px-4 print:m-0 print:overflow-visible print:p-0">
          <div ref={pagesRef} className="receipts origin-top-left max-lg:[zoom:0.85] max-md:[zoom:0.45] print:[zoom:1]">
            {pages.map((page, p) => (
              <div key={p} className={p === current ? "page" : "page off"}>
                {page.map((r, i) => (r ? <ReceiptSlip key={r.id} data={r} accounts={chosenAccounts} /> : <div key={`e${i}`} className="slip empty" />))}
              </div>
            ))}
          </div>
        </div>
        {pages.length > 1 && <Pager pages={pages} current={current} onChange={goTo} />}
        </div>
      )}
    </>
  );
}

/** 收款單預覽的翻頁：上一頁、直接跳到某一頁、下一頁 */
function Pager({ pages, current, onChange }: { pages: (ReceiptData | null)[][]; current: number; onChange: (n: number) => void }) {
  return (
    <nav aria-label="收款單翻頁" className="mb-3 flex items-center justify-center gap-2 print:hidden">
      <button type="button" onClick={() => onChange(current - 1)} disabled={current === 0} className={buttonClass.secondary}>
        上一頁
      </button>
      <select
        aria-label="跳到第幾頁"
        value={current}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-h-11 min-w-0 rounded-full border border-field bg-white px-4 text-[16px] text-ink"
      >
        {pages.map((page, i) => (
          <option key={i} value={i}>
            第 {i + 1} / {pages.length} 頁（{page[0]?.name}）
          </option>
        ))}
      </select>
      <button type="button" onClick={() => onChange(current + 1)} disabled={current >= pages.length - 1} className={buttonClass.secondary}>
        下一頁
      </button>
    </nav>
  );
}
