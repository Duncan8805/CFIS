import type { Metadata } from "next";
import Link from "next/link";
import { asc, count } from "drizzle-orm";
import { buttonClass, PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { getCalcSettings } from "@/lib/data/settings";
import { getCurrentPeriod, listPeriods, periodLabel, periodShort } from "@/lib/data/period";
import { listSites } from "@/lib/data/sites";
import { SettingsAccounts } from "./settings-accounts";
import { SettingsCalc } from "./settings-calc";
import { SettingsPeriods } from "./settings-periods";
import { SettingsTabs } from "./settings-tabs";
import { SettingsUsers } from "./settings-users";
import { Section } from "./ui";

export const metadata: Metadata = { title: "設定" };

export default async function SettingsPage() {
  const user = await requireUser();
  if (user.role !== "admin") {
    return (
      <>
        <PageHeader title="設定" />
        <p className="rounded-xl bg-white p-5 text-[15px] text-muted">
          只有管理員可以修改設定。需要調整收購點、計算參數或帳號時，請找管理員。
        </p>
      </>
    );
  }

  const db = getDb();
  const period = await getCurrentPeriod();
  const [periods, recordCounts] = await Promise.all([
    listPeriods(),
    db.select({ periodId: schema.grainRecords.periodId, n: count() }).from(schema.grainRecords).groupBy(schema.grainRecords.periodId),
  ]);
  const countByPeriod = new Map(recordCounts.map((r) => [r.periodId, r.n]));
  const [sites, settings, accounts, users] = await Promise.all([
    listSites({ includeInactive: true }),
    getCalcSettings(period),
    db
      .select({
        id: schema.bankAccounts.id,
        org: schema.bankAccounts.org,
        unitCode: schema.bankAccounts.unitCode,
        accountNo: schema.bankAccounts.accountNo,
        holder: schema.bankAccounts.holder,
        sortOrder: schema.bankAccounts.sortOrder,
        active: schema.bankAccounts.active,
      })
      .from(schema.bankAccounts)
      .orderBy(asc(schema.bankAccounts.sortOrder), asc(schema.bankAccounts.id)),
    db
      .select({
        id: schema.users.id,
        username: schema.users.username,
        displayName: schema.users.displayName,
        role: schema.users.role,
        active: schema.users.active,
      })
      .from(schema.users)
      .orderBy(asc(schema.users.id)),
  ]);

  return (
    <>
      <PageHeader
        title="設定"
        actions={
          <Link href="/import" className={buttonClass.secondary}>
            匯入 Excel
          </Link>
        }
      />
      <SettingsTabs
        tabs={[
          {
            id: "sites",
            label: "收購點",
            content: (
              <Section id="sites-panel" title="收購點">
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                  {sites.map((s) => (
                    <li key={s.id}>
                      <Link
                        href={`/settings/sites?edit=${s.id}`}
                        className="flex min-h-12 items-center justify-between gap-2 rounded-lg border border-line px-3 text-[16px] font-medium hover:border-brand-600 hover:text-brand-700"
                      >
                        <span className="truncate">{s.name}</span>
                        {!s.active && <span className="shrink-0 text-[13px] font-normal text-muted">停用</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href="/settings/sites?new=1" className={buttonClass.primary}>
                    ＋ 新增收購點
                  </Link>
                  <Link href="/settings/sites" className={buttonClass.secondary}>
                    看完整清單
                  </Link>
                </div>
              </Section>
            ),
          },
          {
            id: "calc",
            label: "計算參數",
            content: <SettingsCalc key={period.id} periodId={period.id} settings={settings} periodLabel={periodLabel(period)} />,
          },
          {
            id: "periods",
            label: "期別",
            content: (
              <SettingsPeriods
                periods={periods.map((p, i) => ({
                  id: p.id,
                  label: periodLabel(p),
                  short: periodShort(p),
                  closed: !!p.closedAt,
                  latest: i === 0,
                  records: countByPeriod.get(p.id) ?? 0,
                }))}
              />
            ),
          },
          { id: "accounts", label: "農會帳號", content: <SettingsAccounts accounts={accounts} /> },
          { id: "users", label: "使用者", content: <SettingsUsers users={users} currentUserId={user.id} /> },
        ]}
      />
    </>
  );
}
