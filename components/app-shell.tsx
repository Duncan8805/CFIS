"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { logout } from "@/app/actions/auth";
import { MOBILE_TAB_COUNT, MORE_ICON, navItemsFor, isActive } from "./nav-items";
import { NavBusy } from "./busy";
import { clearPageCache } from "./clear-page-cache";
import { DbWarmup } from "./db-warmup";
import { OfflineBanner } from "./offline-banner";
import { PastPeriodBanner, PeriodSwitcher, type PeriodOption } from "./period-switcher";
import type { Role } from "@/lib/auth/session";

const ROLE_TITLE: Record<Role, string> = { admin: "管理員", staff: "一般使用者", viewer: "只能看" };

export interface ShellPeriods {
  options: PeriodOption[];
  currentId: number;
  latestId: number;
}

function LogoutButton({ className }: { className: string }) {
  return (
    // 登出前先清掉這台裝置上的頁面快取（裡面有農民個資）；登入頁還會再清一次
    <form
      action={async () => {
        await clearPageCache();
        await logout();
      }}
    >
      <button type="submit" className={className}>
        登出
      </button>
    </form>
  );
}

// 電腦／平板（md 以上）：上方一排選單，期別在右上角；
// 手機：上方標題列（期別可以直接點來切換）＋底部分頁列（其他功能收在「更多」）
export function AppShell({
  children,
  user,
  periods,
}: {
  children: ReactNode;
  user: { displayName: string; role: Role };
  periods: ShellPeriods;
}) {
  const pathname = usePathname() ?? "/";
  const navItems = navItemsFor(user.role);
  const mobileTabs = navItems.slice(0, MOBILE_TAB_COUNT);
  const mobileMore = navItems.slice(MOBILE_TAB_COUNT);
  const [moreOpen, setMoreOpen] = useState(false);
  const current = periods.options.find((p) => p.id === periods.currentId);
  const latest = periods.options.find((p) => p.id === periods.latestId);
  const isPast = periods.currentId !== periods.latestId;
  const switcher = (
    <PeriodSwitcher
      periods={periods.options}
      currentId={periods.currentId}
      latestId={periods.latestId}
      canCreate={user.role === "admin"}
    />
  );

  useEffect(() => setMoreOpen(false), [pathname]);
  // 「更多」選單：按 Esc 也能關
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="no-print hidden flex-wrap items-center gap-x-4 gap-y-2 px-7 pb-2 pt-3 md:flex">
        <div className="flex items-center gap-3">
          <img src="/icons/icon-192.png" alt="" className="size-11 rounded-lg" />
          <span className="whitespace-nowrap text-[18px] font-bold">長富整合平台</span>
        </div>
        <nav aria-label="主選單" className="flex rounded-full bg-white p-1 max-xl:order-last max-xl:w-full xl:mx-auto">
          {navItems.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center justify-center whitespace-nowrap rounded-full px-4 text-[17px] max-xl:flex-1 max-lg:px-1 ${
                  active ? "bg-chrome font-bold text-white" : "text-ink-2 hover:bg-brand-50 hover:text-brand-700"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2 max-xl:ml-auto">
          {switcher}
          <span className="ml-2 max-w-32 truncate text-[15px] text-muted" title={ROLE_TITLE[user.role]}>
            {user.displayName}
          </span>
          <LogoutButton className="min-h-11 rounded-full px-3 text-[15px] text-ink-2 underline-offset-4 hover:bg-white hover:underline" />
        </div>
      </header>

      <header className="no-print sticky top-0 z-20 flex items-center gap-2 bg-paper px-4 py-2 md:hidden">
        <img src="/icons/icon-192.png" alt="" className="size-9 rounded-lg" />
        <div className="min-w-0 flex-1 truncate text-[17px] font-bold">長富</div>
        {switcher}
      </header>

      {user.role === "viewer" && (
        <div role="status" className="no-print border-b border-line bg-brand-50 px-4 py-2 text-[16px] md:px-7">
          <b>只能看</b>：你的帳號可以查看、列印、匯出，不能修改。
        </div>
      )}
      {current && latest && (isPast || current.closed) && (
        <PastPeriodBanner current={current} latest={latest} canEdit={user.role !== "viewer"} />
      )}
      <OfflineBanner />
      <DbWarmup />
      <Suspense>
        <NavBusy />
      </Suspense>
      <main className="min-w-0 flex-1 px-4 pb-24 pt-4 md:px-7 md:pb-8 md:pt-3 print:p-0">{children}</main>

      <nav
        aria-label="主選單"
        className="no-print pb-safe fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-white md:hidden"
      >
        {mobileTabs.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-[3px] text-[13px] ${
                active ? "border-brand-600 bg-brand-50 font-bold text-brand-700" : "border-transparent text-muted"
              }`}
            >
              {item.icon}
              {item.label}
            </Link>
          );
        })}
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(true)}
          className={`flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-[3px] text-[13px] ${
            mobileMore.some((i) => isActive(pathname, i.href))
              ? "border-brand-600 bg-brand-50 font-bold text-brand-700"
              : "border-transparent text-muted"
          }`}
        >
          {MORE_ICON}
          更多
        </button>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-40 flex flex-col bg-black/30 md:hidden" role="dialog" aria-modal="true" aria-label="更多">
          <button type="button" className="flex-1" onClick={() => setMoreOpen(false)} aria-label="關閉" />
          <div className="pb-safe flex flex-col border-t border-line bg-white">
            <nav className="flex flex-col">
              {mobileMore.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex min-h-14 items-center gap-3 border-b border-line-soft px-4 text-[17px] ${
                    isActive(pathname, item.href) ? "bg-brand-50 font-bold text-brand-700" : "text-ink-2"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="flex items-center gap-2 px-4 py-2 text-[15px]">
              <span className="min-w-0 flex-1 truncate text-muted">{user.displayName}</span>
              <LogoutButton className="min-h-11 rounded-lg border border-field px-4 text-[15px] text-ink" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
