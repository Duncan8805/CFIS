import type { Metadata } from "next";
import { listFarmersWithPeriod } from "@/lib/data/farmers";
import { listSites } from "@/lib/data/sites";
import { getCurrentPeriod, getLatestPeriod, periodLabel } from "@/lib/data/period";
import { FarmersClient } from "./farmers-client";

export const metadata: Metadata = { title: "農民名冊" };

export default async function FarmersPage() {
  const [period, latest, sites] = await Promise.all([getCurrentPeriod(), getLatestPeriod(), listSites({ includeInactive: true })]);
  const farmers = await listFarmersWithPeriod(period.id);
  return (
    <FarmersClient
      farmers={farmers}
      // 停用的收購點，這一期有資料才列出來
      siteNames={sites.filter((s) => s.active || farmers.some((f) => f.sites.includes(s.name))).map((s) => s.name)}
      periodLabel={periodLabel(period)}
      latestLabel={periodLabel(latest)}
    />
  );
}
