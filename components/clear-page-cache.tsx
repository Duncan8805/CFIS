"use client";

import { useEffect } from "react";

/**
 * 清掉 service worker 存的頁面快取。
 * 離線時看的頁面裡有農民姓名、電話、地址；登出後不該留在這台裝置上
 * （共用的電腦或手機，下一個人斷網就看得到）。/offline 和圖示留著，離線提示才顯示得出來。
 */
export async function clearPageCache(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const names = (await caches.keys()).filter((n) => n.startsWith("cfis-pages-"));
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const { pathname } = new URL(request.url);
        if (pathname !== "/offline" && !pathname.startsWith("/icons/")) await cache.delete(request);
      }
    }
  } catch (err) {
    console.error("清除頁面快取失敗", err);
  }
}

/** 放在登入頁：登出、或登入過期被導回來時，都會把上一位使用者的頁面快取清掉 */
export function ClearPageCache() {
  useEffect(() => {
    void clearPageCache();
  }, []);
  return null;
}
