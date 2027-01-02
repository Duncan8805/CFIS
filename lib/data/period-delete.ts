import { getTableColumns, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { schema } from "@/lib/db";

// 刪除期別前的留底：在資料庫裡用一句 INSERT … SELECT 寫完，
// 不把幾百筆讀回 Worker（免費方案的 CPU、記憶體不夠，出過 Error 1102）。

const g = schema.grainRecords;
const w = schema.weeklyEntries;

/** JSON_OBJECT 的一組「鍵, 值」；日期和時間先轉成固定格式的文字，免得各資料庫版本寫法不同 */
function pair([key, column]: [string, AnyColumn]): SQL {
  const type = column.getSQLType();
  const value =
    type === "date"
      ? sql`date_format(${column}, '%Y-%m-%d')`
      : type.startsWith("timestamp")
        ? sql`date_format(${column}, '%Y-%m-%d %H:%i:%s')`
        : sql`${column}`;
  return sql`${sql.raw(`'${key}'`)}, ${value}`;
}

const pairs = (entries: [string, AnyColumn][]) => sql.join(entries.map(pair), sql`, `);

/** 這一期的每一筆公糧紀錄（連同週報表）各寫一列「刪除」修改紀錄 */
export function archivePeriodRecordsSql(periodId: number, userId: number): SQL {
  const a = schema.auditLogs;
  const into = sql.join(
    [a.userId, a.entity, a.entityId, a.action, a.changes].map((c) => sql.identifier(c.name)),
    sql`, `,
  );
  // 週報表只留輸入的欄位
  const skip = new Set(["id", "grainRecordId", "createdAt", "updatedAt"]);
  const weekly = Object.entries(getTableColumns(w)).filter(([key]) => !skip.has(key));
  // CAST 成 JSON：有些版本的 TiDB 會把 CASE 裡的 JSON 當成文字
  return sql`insert into ${a} (${into}) select ${userId}, 'grain_record', ${g.id}, 'delete', json_object(${pairs(Object.entries(getTableColumns(g)))}, 'weekly', cast(case when ${w.id} is not null then json_object(${pairs(weekly)}) end as json)) from ${g} left join ${w} on ${w.grainRecordId} = ${g.id} where ${g.periodId} = ${periodId}`;
}
