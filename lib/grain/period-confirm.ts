import { toHalfWidth } from "@/lib/text/halfwidth";

// 刪除期別時要打「115-1」確認；畫面和伺服器用同一套整理方式

/** 去掉空白、全形轉半形、各種橫線（中文輸入法常打出的）換成一般的 - */
export const normalizeConfirm = (s: string) =>
  toHalfWidth(s)
    .replace(/\s/g, "")
    .replace(/[‐-―−﹘﹣－ー─━]/g, "-");
