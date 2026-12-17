"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 這個分頁裡改過資料的頁面，例如 "grain:47355:3"（公糧・115-2・收購點 3） */
const changedPages = new Set<string>();

/**
 * 按瀏覽器「上一頁／下一頁」回到某一頁時，瀏覽器會用之前存著的畫面，
 * 新增的那一筆會不見、刪掉的又出現（資料庫其實是對的）。
 *
 * 做法：在這個分頁改過資料（rows 跟伺服器給的不一樣）就記下這一頁；
 * 之後再顯示同一頁時，先跟伺服器重新拿一次資料。
 * 不在新增、刪除當下重新整理，是因為那樣表格會重來、游標跑掉。
 */
export function useRefreshIfChanged(key: string, rows: unknown, serverRows: unknown) {
  const router = useRouter();

  useEffect(() => {
    if (changedPages.delete(key)) router.refresh();
  }, [key, router]);

  useEffect(() => {
    if (rows !== serverRows) changedPages.add(key);
  }, [key, rows, serverRows]);
}
