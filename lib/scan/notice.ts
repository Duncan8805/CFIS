import { z } from "zod";
import { FILE_NO_PATTERN, suggestPlanGuide, type GrainPatch } from "@/lib/grain/fields";
import { toHalfWidth } from "@/lib/text/halfwidth";

/**
 * 拍照辨識「農民申報種稻面積核定通知單」。
 * 這裡放純的部分：AI 要回傳的格式、辨識結果的檢查、轉成一筆公糧資料。
 * 實際呼叫 AI 的是 app/actions/scan.ts。
 */

/** 讀不到的欄位一律回 null，不要猜 */
const text = z.string().nullable();
const num = z.number().nullable();

export const NoticeSchema = z.object({
  /** 單子是不是核定通知單；拍到別的東西時為 false */
  isNotice: z.boolean(),
  /** 例如「115年2期」 */
  period: text,
  name: text,
  address: text,
  /** 檔號是 1 個英文字母，後面接 8 或 9 碼英文或數字 */
  fileNo: text,
  /** 預定清冊編號 */
  rosterNo: text,
  /** 核定面積（公頃），稉／秈／糯 */
  areaJaponica: num,
  areaIndica: num,
  areaGlutinous: num,
  /** 計畫收購、輔導收購的「稉」（公斤），照印刷的數字，不管手寫劃掉或改寫 */
  planKg: num,
  guideKg: num,
  /** 秈、糯的計畫＋輔導有沒有不是 0 的 */
  otherVarietyKg: num,
  /** 每公頃計畫收購、輔導收購數量（公斤） */
  planKgPerHa: num,
  guideKgPerHa: num,
  /** 手寫的電話（單子上沒有印電話欄，常寫在上方空白處）；多支用「/」分開 */
  phoneHandwritten: text,
  /** 照片哪些地方看不清楚（反光、被橡皮筋或別張壓到、模糊），沒有就空陣列 */
  unclear: z.array(z.string()),
});

export type NoticeExtraction = z.infer<typeof NoticeSchema>;

export const NOTICE_PROMPT = `這是一張台灣「農民申報種稻面積核定通知單」的照片。請讀出表格裡「印刷」的內容，照指定的 JSON 格式回傳。

規則：
- 只讀印刷的字。手寫的劃線、打勾、改寫的數字都不要理會（例如有人把「餘糧收購」劃掉、在旁邊寫加總）。唯一例外是電話：單子上沒有電話欄，手寫在空白處的電話號碼放在 phoneHandwritten。
- 看不清楚、被遮住、不確定的欄位回 null，不要猜。看不清楚的地方簡短寫進 unclear（例如「檔號被橡皮筋壓到」）。
- 數字照單子上的寫法，去掉千分位逗號。核定面積保留 4 位小數。
- planKg、guideKg 是「計畫收購」「輔導收購」那兩列「稉」那一欄的公斤。秈、糯兩欄的計畫＋輔導加總放 otherVarietyKg。
- fileNo 只填「檔號」欄的字。身分證號、農民證號不是檔號，不要拿來填；沒有檔號就回 null。
- 如果照片不是核定通知單，isNotice 回 false，其他欄位回 null。`;

export type Severity = "error" | "warn";
export interface Check {
  severity: Severity;
  message: string;
}

/** 每公頃計畫、輔導收購量（驗算用） */
export interface PerHa {
  plan: number | null;
  guide: number | null;
}

/** 辨識結果要轉成哪一筆公糧資料、哪些地方要人特別看 */
export interface NoticeReview {
  patch: GrainPatch;
  /** 驗算用的每公頃收購量：單子上印的優先，沒讀到用這一期的設定 */
  perHa: PerHa;
  /** 只跟這張照片有關的提醒（手寫電話、看不清楚、秈糯、別期單子）；改欄位不會消失 */
  photoChecks: Check[];
}

const clean = (s: string | null) => {
  const t = s === null ? "" : toHalfWidth(s).replace(/\s+/g, " ").trim();
  return t || null;
};

/** 地址常被印成全形數字、中間有空格（「１４鄰１２７－３號」），轉成一般寫法 */
const cleanAddress = (s: string | null) => clean(s)?.replace(/\s/g, "") ?? null;

/** 電話：只留數字和「/」 */
function cleanPhone(s: string | null): string | null {
  const parts = (clean(s) ?? "")
    .split(/[\/,、;\s]+/)
    .map((p) => p.replace(/[^\d]/g, ""))
    .filter((p) => p.length >= 6);
  return parts.length ? parts.join("/") : null;
}

const kgText = (n: number) => n.toLocaleString("zh-TW");

/**
 * 檢查一筆要新增的資料（辨識完、或使用者改過之後都會再跑一次）：
 * - 姓名、面積有沒有
 * - 檔號格式
 * - 面積 × 每公頃收購量 應該等於計畫、輔導數量（單子是四捨五入到公斤，允許差 1）
 */
export function checkPatch(patch: GrainPatch, perHa: PerHa): Check[] {
  const checks: Check[] = [];
  if (!patch.name?.trim()) checks.push({ severity: "error", message: "沒有姓名。" });
  if (!patch.fileNo) checks.push({ severity: "warn", message: "沒有檔號。" });
  else if (!FILE_NO_PATTERN.test(patch.fileNo)) {
    checks.push({ severity: "error", message: `檔號「${patch.fileNo}」格式不對。檔號是 1 個英文字母，後面接 8 或 9 碼英文或數字，例如 Q11101404。` });
  } else if (patch.fileNo.length === 10) {
    checks.push({ severity: "warn", message: "檔號是 10 碼，請確認不是身分證號。" });
  }

  const fen = patch.fen ?? null;
  if (fen === null) {
    checks.push({ severity: "error", message: "沒有核定面積（稉）。" });
    return checks;
  }
  const expected = suggestPlanGuide(fen, perHa.plan, perHa.guide);
  const verify = (label: string, read: number | null | undefined, want: number | undefined, rate: number | null) => {
    if (want === undefined) return;
    if (read === null || read === undefined) {
      checks.push({ severity: "warn", message: `沒有${label}；照面積算應該是 ${kgText(want)}。` });
    } else if (Math.abs(read - want) > 1) {
      checks.push({
        severity: "error",
        message: `${label} ${kgText(read)} 對不上：面積 ${fen} × 每公頃 ${kgText(rate ?? 0)} 應該是 ${kgText(want)}。面積或數量可能讀錯了，請對照單子。`,
      });
    }
  };
  verify("計畫收購", patch.planKg, expected.planKg, perHa.plan);
  verify("輔導收購", patch.guideKg, expected.guideKg, perHa.guide);
  return checks;
}

/** 把辨識結果轉成一筆公糧資料，並列出只跟這張照片有關的提醒 */
export function reviewNotice(
  x: NoticeExtraction,
  period: { planKgPerHa: number | null; guideKgPerHa: number | null },
): NoticeReview {
  const perHa: PerHa = { plan: x.planKgPerHa ?? period.planKgPerHa, guide: x.guideKgPerHa ?? period.guideKgPerHa };
  if (!x.isNotice) {
    return { patch: {}, perHa, photoChecks: [{ severity: "error", message: "照片看起來不是核定通知單，請重拍。" }] };
  }
  const photoChecks: Check[] = [];

  // 檔號：先整理大小寫和空白；格式還是不對就照讀到的放著，讓使用者對照單子改（checkPatch 會標紅）
  const fileNo = clean(x.fileNo)?.toUpperCase().replace(/\s/g, "") ?? null;
  const fen = x.areaJaponica !== null && x.areaJaponica >= 0 ? Math.round(x.areaJaponica * 10000) / 10000 : null;
  const kg = (n: number | null) => (n !== null && n >= 0 ? Math.round(n) : null);

  if (period.planKgPerHa && x.planKgPerHa && x.planKgPerHa !== period.planKgPerHa) {
    photoChecks.push({
      severity: "warn",
      message: `單子上每公頃計畫收購是 ${kgText(x.planKgPerHa)}，跟這一期的設定（${kgText(period.planKgPerHa)}）不同。是不是別一期的單子？`,
    });
  }
  if ((x.areaIndica ?? 0) + (x.areaGlutinous ?? 0) > 0 || (x.otherVarietyKg ?? 0) > 0) {
    photoChecks.push({ severity: "warn", message: "這張單子的秈或糯也有面積／數量；系統只記稉的部分，秈、糯請另外處理。" });
  }
  const phone = cleanPhone(x.phoneHandwritten);
  if (phone) photoChecks.push({ severity: "warn", message: "電話是手寫辨識的，請特別對一下號碼。" });
  for (const u of x.unclear) if (u.trim()) photoChecks.push({ severity: "warn", message: `照片看不清楚：${u.trim()}` });

  const patch: GrainPatch = {
    name: clean(x.name)?.replace(/\s/g, "") ?? "",
    fileNo,
    code: clean(x.rosterNo)?.replace(/\s/g, "") ?? null,
    address: cleanAddress(x.address),
    phone,
    fen,
    planKg: kg(x.planKg),
    guideKg: kg(x.guideKg),
  };
  return { patch, perHa, photoChecks };
}
