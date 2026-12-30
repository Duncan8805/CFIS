"use client";

import { useEffect, useState, type ReactNode } from "react";

export interface SettingsTab {
  id: string;
  label: string;
  content: ReactNode;
}

/**
 * 設定頁的分頁：一次只看一類。電腦在左邊一欄，手機在上面。
 * 沒選到的分頁只是藏起來、不拿掉，打到一半切去別的分頁，回來字還在。
 */
export function SettingsTabs({ tabs }: { tabs: SettingsTab[] }) {
  const [active, setActive] = useState(tabs[0].id);

  // 網址帶 #accounts 之類的，直接打開那一類（重新整理、按上一頁也會停在原本那一類）
  useEffect(() => {
    const read = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      setActive(tabs.some((t) => t.id === id) ? id : tabs[0].id);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
    // 分頁項目固定，只要在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-8">
      <nav aria-label="設定項目" className="lg:sticky lg:top-6 lg:w-44 lg:shrink-0">
        <ul className="grid grid-cols-3 gap-1 sm:grid-cols-5 lg:flex lg:flex-col">
          {tabs.map((t) => {
            const on = t.id === active;
            return (
              <li key={t.id}>
                <a
                  href={`#${t.id}`}
                  aria-current={on ? "true" : undefined}
                  onClick={(e) => {
                    // 不讓畫面跳動，只換分頁和網址
                    e.preventDefault();
                    history.replaceState(history.state, "", `#${t.id}`);
                    setActive(t.id);
                  }}
                  className={`flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-3 text-[16px] lg:justify-start lg:px-4 ${
                    on ? "bg-brand-600 font-bold text-white" : "text-ink-2 hover:bg-brand-50 hover:text-brand-700"
                  }`}
                >
                  {t.label}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="min-w-0 max-w-[960px] flex-1">
        {tabs.map((t) => (
          <div key={t.id} hidden={t.id !== active}>
            {t.content}
          </div>
        ))}
      </div>
    </div>
  );
}
