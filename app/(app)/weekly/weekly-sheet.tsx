"use client";

import { useCallback, useMemo, useState } from "react";
import { setMoistures, updateWeeklyEntry } from "@/app/actions/weekly";
import { calcWeekly, randomMoistures, weeklyRemark, type MoistureRate, type RemarkMode } from "@/lib/calc";
import {
  parseWeeklyField,
  type WeeklyDefaults,
  type WeeklyField,
  type WeeklyPatch,
  type WeeklyRowDto,
} from "@/lib/weekly/fields";
import { FailedCellsContext, useFailedCellCount } from "@/components/failed-cells";
import { buttonClass } from "@/components/page-header";
import { SaveStatus } from "@/components/save-status";
import { SiteBanner, SiteSheet } from "@/components/site-picker";
import { Toast, useToast } from "@/components/toast";
import { useRecordSaver } from "@/components/use-record-saver";
import { useRefreshIfChanged } from "@/components/use-refresh-if-changed";
import { useUnsavedGuard } from "@/components/use-unsaved-guard";
import { WeeklyCards } from "./weekly-cards";
import { WeeklyGrid } from "./weekly-grid";
import { WeeklyPrint } from "./weekly-print";

export interface WeeklySite {
  id: number;
  name: string;
  weeklySheetName: string;
  sellTo: string;
  remarkMode: RemarkMode;
  agentContact: string | null;
}

export interface WRow {
  row: WeeklyRowDto;
  defaults: WeeklyDefaults;
  rate: number;
  wetQuantity: number | null;
  saving: boolean;
}

export type WeeklySaveFn = (entryId: number, entries: [WeeklyField, string][]) => Promise<string | null>;

export const fmt = (n: number | null) => (n === null ? "" : n.toLocaleString("zh-TW", { maximumFractionDigits: 2 }));

const entryId = (r: WeeklyRowDto) => r.entryId;

export function WeeklySheet({
  site,
  period,
  vendor,
  moistureRates,
  initialRows,
  canEdit,
}: {
  site: WeeklySite;
  period: { rocYear: number; term: number };
  vendor: string;
  /** 水分折算率表（設定頁可改） */
  moistureRates: MoistureRate[];
  initialRows: WeeklyRowDto[];
  /** false =「只能看」的帳號 */
  canEdit: boolean;
}) {
  const { message: error, show: showError, dismiss: dismissError } = useToast();
  const { rows, setRows, rowsRef, saving, apply } = useRecordSaver<WeeklyRowDto, WeeklyPatch>({
    initial: initialRows,
    idOf: entryId,
    send: updateWeeklyEntry,
    onError: showError,
  });
  // 改過資料後按「上一頁」回來，重新拿一次資料，不顯示舊的
  useRefreshIfChanged(`weekly:${period.rocYear}-${period.term}:${site.id}`, rows, initialRows);
  // 還在存的時候關分頁，先提醒（沒存到的格子由格子自己提醒）
  const [fillingRandom, setFillingRandom] = useState(false);
  useUnsavedGuard(saving.size > 0 || fillingRandom);
  // 表格上方「有 N 格沒存到」用（只是計數，存檔照舊由格子處理）
  const failedCells = useFailedCellCount();
  const [randomOpen, setRandomOpen] = useState(false);
  const year = period.rocYear + 1911;

  const defaultsFor = useCallback(
    (r: WeeklyRowDto): WeeklyDefaults => ({
      year,
      sellTo: site.sellTo,
      remark: weeklyRemark({ mode: site.remarkMode, farmerPhone: r.phone, agentContact: site.agentContact }),
    }),
    [year, site.sellTo, site.remarkMode, site.agentContact],
  );

  const wrows: WRow[] = useMemo(
    () =>
      rows.map((row) => {
        const { rate, wetQuantity } = calcWeekly({ kg: row.kg, moisture: row.moisture }, moistureRates);
        return { row, defaults: defaultsFor(row), rate, wetQuantity, saving: saving.has(row.entryId) };
      }),
    [rows, saving, defaultsFor, moistureRates],
  );

  const save: WeeklySaveFn = useCallback(
    async (id, entries) => {
      const current = rowsRef.current.find((r) => r.entryId === id);
      if (!current) return "找不到這筆資料";
      const defaults = defaultsFor(current);
      let patch: WeeklyPatch = {};
      for (const [field, raw] of entries) {
        const parsed = parseWeeklyField(field, raw, defaults);
        if (!parsed.ok) {
          showError(parsed.error);
          return parsed.error;
        }
        patch = { ...patch, ...parsed.patch };
      }
      return apply(id, patch);
    },
    [apply, defaultsFor, rowsRef, showError],
  );

  const emptyMoisture = rows.filter((r) => r.moisture === null);

  async function fillRandom(target: WeeklyRowDto[]) {
    setRandomOpen(false);
    if (!target.length) return;
    const values = randomMoistures(target.length);
    const items = target.map((r, i) => ({ entryId: r.entryId, moisture: values[i] }));
    const before = rowsRef.current;
    const byId = new Map(items.map((i) => [i.entryId, i.moisture]));
    setRows((rs) => rs.map((r) => (byId.has(r.entryId) ? { ...r, moisture: byId.get(r.entryId)! } : r)));
    setFillingRandom(true);
    try {
      const result = await setMoistures(items).catch(() => ({ ok: false as const, error: "水分沒存到：網路可能斷了，請再按一次隨機產生" }));
      if (!result.ok) {
        setRows(before);
        showError(result.error);
      }
    } finally {
      setFillingRandom(false);
    }
  }

  const totalKg = rows.reduce((n, r) => n + (r.kg ?? 0), 0);
  const totalWet = wrows.reduce((n, r) => n + (r.wetQuantity ?? 0), 0);

  return (
    <>
      <div className="print:hidden">
        <SiteBanner
          title={site.weeklySheetName}
          stats={[
            { label: "筆數", value: fmt(rows.length) },
            { label: "公斤", value: fmt(totalKg) },
            { label: "濕穀", value: fmt(totalWet) },
            ...(emptyMoisture.length ? [{ label: "還沒有水分", value: `${emptyMoisture.length} 筆`, strong: true }] : []),
          ]}
          actions={
          <>
            {canEdit && <div className="relative">
              <button
                type="button"
                onClick={() => setRandomOpen((v) => !v)}
                disabled={!rows.length}
                className={buttonClass.secondary}
              >
                隨機產生水分
              </button>
              {randomOpen && (
                <div className="absolute left-0 z-20 mt-1.5 w-72 rounded-xl bg-white p-2 md:left-auto md:right-0 text-ink shadow-[0_4px_12px_rgba(30,38,51,0.18)]">
                  <button
                    type="button"
                    onClick={() => fillRandom(emptyMoisture)}
                    disabled={!emptyMoisture.length}
                    className="block min-h-11 w-full rounded-lg px-3 text-left text-[15px] hover:bg-brand-50 disabled:opacity-40"
                  >
                    只填還沒有水分的（{emptyMoisture.length} 筆）
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`全部 ${rows.length} 筆的水分都會重新產生，原本的水分會被取代。確定嗎？`)) fillRandom(rows);
                    }}
                    className="block min-h-11 w-full rounded-lg px-3 text-left text-[15px] hover:bg-brand-50"
                  >
                    全部重新產生（{rows.length} 筆）
                  </button>
                </div>
              )}
            </div>}
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!rows.length}
              className={buttonClass.gold}
            >
              列印
            </button>
          </>
          }
        />

        <SiteSheet>

        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-field bg-white p-6 text-center text-[15px] text-muted">
            {canEdit ? "這個收購點還沒有資料。到「公糧」新增，或從「設定 → 匯入 Excel」匯入，週報表就會出現。" : "這個收購點還沒有資料。"}
          </p>
        ) : (
          <FailedCellsContext.Provider value={failedCells.report}>
            {canEdit && <SaveStatus
              saving={saving.size > 0 || fillingRandom}
              failed={failedCells.count}
              hint={
                <>
                  <span>方向鍵移動，Enter 往下，離開格子自動儲存。</span>
                  <span>日期可以打 6/28 或 0628。橘色字是跟收購點預設不同的內容。</span>
                </>
              }
            />}
            <div className="hidden md:block">
              <WeeklyGrid rows={wrows} save={save} canEdit={canEdit} />
            </div>
            <div className="md:hidden">
              <WeeklyCards rows={wrows} save={save} canEdit={canEdit} />
            </div>
          </FailedCellsContext.Provider>
        )}
        </SiteSheet>
      </div>

      <WeeklyPrint rows={wrows} period={period} vendor={vendor} />
      <Toast message={error} onClose={dismissError} />
    </>
  );
}
