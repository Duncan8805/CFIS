import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { SitePicker } from "@/components/site-picker";
import { requireUser } from "@/lib/auth/session";
import { getCurrentPeriod, listPeriods, periodLabel } from "@/lib/data/period";
import { countCarryable } from "@/lib/data/roster";
import { previousPeriod } from "@/lib/grain/roster";
import { CarryRoster } from "./carry-roster";
import { countBySite, listGrainRecords } from "@/lib/data/grain";
import { listFarmers } from "@/lib/data/farmers";
import { getCalcSettings } from "@/lib/data/settings";
import { listSites, pickSite, rememberedSite } from "@/lib/data/sites";
import { GrainSheet } from "./grain-sheet";

export const metadata: Metadata = { title: "公糧" };

export default async function GrainPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const [user, period, sites] = await Promise.all([requireUser(), getCurrentPeriod(), listSites()]);
  const counts = await countBySite(period.id);
  const site = pickSite(sites, counts, (await searchParams).site, await rememberedSite());
  if (!site) return <PageHeader title="公糧" description="還沒有任何收購點，請先到「設定 → 收購點」新增。" />;

  const [records, farmers, settings] = await Promise.all([
    listGrainRecords(period.id, site.id),
    listFarmers(),
    getCalcSettings(period),
  ]);

  // 這個收購點這一期還是空的 → 看上一期有沒有名單可以帶進來
  const canEdit = user.role !== "viewer";
  const prev = canEdit && records.length === 0 && !period.closedAt ? previousPeriod(period, await listPeriods()) : null;
  const carryable = prev ? await countCarryable(prev.id, site.id) : 0;

  return (
    <SitePicker
      basePath="/grain"
      sites={sites.map((s) => ({ id: s.id, label: s.name, count: counts.get(s.id) ?? 0 }))}
      activeId={site.id}
      canManage={user.role === "admin"}
    >
      <GrainSheet
        key={`${period.id}-${site.id}`}
        periodId={period.id}
        site={{ id: site.id, name: site.name, roundingMode: site.roundingMode }}
        periodLabel={periodLabel(period)}
        settings={settings}
        initialRecords={records}
        farmers={farmers}
        canEdit={canEdit}
        notice={prev && carryable > 0 && <CarryRoster periodId={period.id} siteId={site.id} siteName={site.name} from={periodLabel(prev)} count={carryable} />}
      />
    </SitePicker>
  );
}
