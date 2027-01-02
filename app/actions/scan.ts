"use server";

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { env } from "cloudflare:workers";
import { requireEditor, VIEWER_ERROR } from "@/lib/auth/session";
import { getCurrentPeriod, CLOSED_ERROR } from "@/lib/data/period";
import { getCalcSettings } from "@/lib/data/settings";
import { NOTICE_PROMPT, NoticeSchema, reviewNotice, type NoticeReview } from "@/lib/scan/notice";
import { getDb, schema } from "@/lib/db";
import { logError } from "@/lib/log";
import { PHOTO_SCAN_ENABLED } from "@/lib/features";
import type { ActionResult } from "./grain";

// Claude Haiku 5.5：最便宜的型號，讀固定格式的表格夠用（一張約台幣幾分錢）
const MODEL = "claude-haiku-5-5";
const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type MediaType = (typeof MEDIA_TYPES)[number];
/** 瀏覽器會先縮到長邊 1600 像素、小於 900 KB 的 JPEG（伺服器動作一次最多收 1 MB） */
const MAX_BASE64_LENGTH = 900_000;

/**
 * 拍照辨識核定通知單：把照片交給 Claude 讀出欄位，再用單子本身的數字驗算。
 * 只回傳辨識結果，不寫進資料庫；由使用者在畫面上確認後才新增那一筆。
 */
export async function scanNotice(imageBase64: string, mediaType: string): Promise<ActionResult<NoticeReview>> {
  const user = await requireEditor();
  if (!user) return { ok: false, error: VIEWER_ERROR };
  if (!PHOTO_SCAN_ENABLED) return { ok: false, error: "拍照辨識還沒開放" };
  if (!MEDIA_TYPES.includes(mediaType as MediaType) || typeof imageBase64 !== "string" || !imageBase64) {
    return { ok: false, error: "照片格式不支援，請用一般的相機照片" };
  }
  if (imageBase64.length > MAX_BASE64_LENGTH) return { ok: false, error: "照片太大，請重拍一次" };

  const apiKey = (env as { ANTHROPIC_API_KEY?: string }).ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, error: "還沒設定辨識服務的金鑰（ANTHROPIC_API_KEY），請管理員設定後再試" };

  const period = await getCurrentPeriod();
  if (period.closedAt) return { ok: false, error: CLOSED_ERROR };
  const settings = await getCalcSettings(period);

  try {
    const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
    const response = await client.messages.parse({
      model: MODEL,
      // 這個模型預設會先想一下再回答，想的部分也算在 max_tokens 裡；留足夠空間，免得回答被截斷
      max_tokens: 4000,
      // 讀表格不需要深入推理；effort 調低，回得快也比較省
      output_config: { effort: "low", format: zodOutputFormat(NoticeSchema) },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType as MediaType, data: imageBase64 } },
            { type: "text", text: NOTICE_PROMPT },
          ],
        },
      ],
    });

    // 只記用量和結果，不記照片和辨識出來的內容（有個資）
    await getDb()
      .insert(schema.auditLogs)
      .values({
        userId: user.id,
        entity: "scan_notice",
        entityId: period.id,
        action: "create",
        changes: {
          model: response.model,
          stop: response.stop_reason,
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
        },
      })
      .catch((err) => logError("scanNotice audit", err));

    if (response.stop_reason === "refusal") return { ok: false, error: "辨識服務沒有處理這張照片，請重拍或改用手動輸入" };
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      return { ok: false, error: "沒有辨識出結果，請重拍一次（單子放平、光線充足、整張入鏡）" };
    }
    return { ok: true, data: reviewNotice(response.parsed_output, settings) };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      logError("scanNotice auth", err);
      return { ok: false, error: "辨識服務的金鑰不對，請管理員檢查 ANTHROPIC_API_KEY" };
    }
    if (err instanceof Anthropic.RateLimitError) return { ok: false, error: "辨識服務暫時太忙，請等幾秒再試" };
    if (err instanceof Anthropic.APIConnectionError) return { ok: false, error: "連不到辨識服務，請檢查網路後再試" };
    logError("scanNotice", err);
    return { ok: false, error: "辨識失敗，請再試一次" };
  }
}
