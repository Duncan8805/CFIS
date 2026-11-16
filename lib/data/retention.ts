import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { FarmerRow } from "@/lib/calc/retention";

const g = schema.grainRecords;

/** 報表「農民留存」用：一期裡每一筆公糧紀錄是誰、在哪個收購點、幾公斤 */
export async function farmerRows(periodId: number): Promise<FarmerRow[]> {
  return getDb()
    .select({ farmerId: g.farmerId, name: g.name, siteId: g.siteId, kg: g.kg })
    .from(g)
    .where(eq(g.periodId, periodId));
}
