"use client";

import { useEffect } from "react";

/** 距離上一次預熱不到這麼久就不再送（連線通常閒置 4～5 秒才會被關掉） */
const MIN_GAP_MS = 3000;

/**
 * 資料庫預熱。
 *
 * 到資料庫的連線閒置幾秒就會被關掉，下一次查詢要重新連線：實測連續查詢每次約 40 毫秒，
 * 閒置 5 秒以上的第一次要 130 毫秒，偶爾到 0.5～1 秒。打字、停一下、再存，剛好就會遇到。
 *
 * 作法：使用者一開始動作（點格子、打字、切回這個分頁）就先送一個很輕的請求把連線叫醒。
 * 存檔是離開格子時才送，通常已經是一兩秒後，那時連線已經是熱的。
 * 只在有人操作時送，最多 3 秒一次；放著不動、分頁在背景、離線時都不送。
 */
export function DbWarmup() {
  useEffect(() => {
    let last = 0;
    let inFlight = false;

    const warm = () => {
      const now = Date.now();
      if (inFlight || now - last < MIN_GAP_MS) return;
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      last = now;
      inFlight = true;
      fetch("/api/health", { cache: "no-store" })
        .catch(() => {
          // 預熱失敗不用處理：真的存檔時會照原本的方式提示
        })
        .finally(() => {
          inFlight = false;
        });
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") warm();
    };

    warm();
    const options = { capture: true, passive: true } as const;
    window.addEventListener("pointerdown", warm, options);
    window.addEventListener("keydown", warm, options);
    window.addEventListener("focusin", warm, options);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pointerdown", warm, options);
      window.removeEventListener("keydown", warm, options);
      window.removeEventListener("focusin", warm, options);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
