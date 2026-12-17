"use server";

import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { PERIOD_CHANGED_ERROR, getPeriodForWrite, periodLabel, periodShort } from "@/lib/data/period";
import { getCalcSettings } from "@/lib/data/settings";
import { listSites } from "@/lib/data/sites";
import { buildExport, type ExportSheet } from "@/lib/export/build";
import { logError } from "@/lib/log";
import type { ActionResult } from "./grain";

const g = schema.grainRecords;
const w = schema.weeklyEntries;

export interface PeriodExport {
  /** 檔名（不含副檔名），例如「長富_115-1_公糧週報表」 */
  fileName: string;
  periodLabel: string;
  sheets: ExportSheet[];
}

/** 把正在看的那一期整理成 Excel 的工作表資料；實際的 .xlsx 檔在瀏覽器產生 */
export async function exportPeriod(periodId: number): Promise<ActionResult<PeriodExport>> {
  const user = await requireUser();
  try {
    // 匯出畫面上的那一期；別的分頁換過期別就請使用者重新整理，免得檔名和內容是另一期
    const period = await getPeriodForWrite(periodId);
    if (!period) return { ok: false, error: PERIOD_CHANGED_ERROR };
    const [sites, settings, records] = await Promise.all([
      listSites({ includeInactive: true }),
      getCalcSettings(period),
      getDb()
        .select({
          siteId: g.siteId,
          code: g.code,
          fileNo: g.fileNo,
          name: g.name,
          phone: g.phone,
          address: g.address,
          kg: g.kg,
          planKg: g.planKg,
          guideKg: g.guideKg,
          fen: g.fen,
          deposit: g.deposit,
          collectOverride: g.collectOverride,
          roundingMode: g.roundingMode,
          intakeDate: w.intakeDate,
          moisture: w.moisture,
          plannedSellDate: w.plannedSellDate,
          sellToOverride: w.sellToOverride,
          remarkOverride: w.remarkOverride,
        })
        .from(g)
        .leftJoin(w, eq(w.grainRecordId, g.id))
        .where(eq(g.periodId, period.id))
        .orderBy(asc(g.siteId), asc(g.seq), asc(g.id)),
    ]);

    const sheets = buildExport({ sites, records, rates: settings.rates, moistureRates: settings.moistureRates });
    // 匯出的檔案裡有農民個資，記下是誰、什麼時候匯出的
    await getDb()
      .insert(schema.auditLogs)
      .values({ userId: user.id, entity: "export", entityId: period.id, action: "create", changes: { period: periodLabel(period), records: records.length } });
    return {
      ok: true,
      data: { fileName: `${settings.vendorName}_${periodShort(period)}_公糧週報表`, periodLabel: periodLabel(period), sheets },
    };
  } catch (err) {
    logError("exportPeriod", err);
    return { ok: false, error: "匯出失敗，請再試一次" };
  }
}
