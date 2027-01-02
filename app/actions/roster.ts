"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireEditor, VIEWER_ERROR } from "@/lib/auth/session";
import { CLOSED_ERROR, PERIOD_CHANGED_ERROR, getPeriodForWrite, listPeriods, periodLabel } from "@/lib/data/period";
import { copyRoster } from "@/lib/data/roster";
import { previousPeriod } from "@/lib/grain/roster";
import { logError } from "@/lib/log";
import type { ActionResult } from "./grain";

/**
 * 把上一期這個收購點的農民名單帶到正在看的這一期。
 * 只有這個收購點在這一期還沒有任何資料時才會帶（公糧頁空白時的按鈕）。
 */
export async function carryOverSite(periodId: number, siteId: number): Promise<ActionResult<{ carried: number; from: string }>> {
  const user = await requireEditor();
  if (!user) return { ok: false, error: VIEWER_ERROR };
  if (!Number.isInteger(siteId)) return { ok: false, error: "資料格式不正確" };
  try {
    const period = await getPeriodForWrite(periodId);
    if (!period) return { ok: false, error: PERIOD_CHANGED_ERROR };
    if (period.closedAt) return { ok: false, error: CLOSED_ERROR };
    const prev = previousPeriod(period, await listPeriods());
    if (!prev) return { ok: false, error: "沒有更早的期別可以帶入" };
    const carried = await getDb().transaction((tx) => copyRoster(tx, prev, period, user.id, siteId));
    if (!carried) return { ok: false, error: "沒有帶入任何資料：這個收購點已經有資料了，或上一期沒有名單" };
    revalidatePath("/", "layout");
    return { ok: true, data: { carried, from: periodLabel(prev) } };
  } catch (err) {
    logError("carryOverSite", err);
    return { ok: false, error: "帶入失敗，資料沒有變動，請再試一次" };
  }
}
