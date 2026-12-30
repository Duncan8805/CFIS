"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BusyOverlay } from "@/components/busy";
import { InfoTip } from "@/components/info-tip";
import { createPeriod, type getNewPeriodDefaults } from "@/app/actions/periods";

type Defaults = Awaited<ReturnType<typeof getNewPeriodDefaults>>;

const text = (n: number | null) => (n === null ? "" : String(n));

// 新增期別：計算參數從最新一期複製、可以直接改；收購點、農民名冊、農會帳號所有期別共用
export function NewPeriodForm({ defaults, shared }: { defaults: Defaults; shared: { sites: number; farmers: number; accounts: number } }) {
  const router = useRouter();
  const [rocYear, setRocYear] = useState(String(defaults.rocYear));
  const [term, setTerm] = useState<1 | 2>(defaults.term);
  const [form, setForm] = useState({
    interestPerFen: text(defaults.interestPerFen),
    freightPerKg: text(defaults.freightPerKg),
    planKgPerHa: text(defaults.planKgPerHa),
    guideKgPerHa: text(defaults.guideKgPerHa),
  });
  const [carryRoster, setCarryRoster] = useState(defaults.rosterCount > 0);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = `${rocYear || "—"} 年第 ${term} 期`;

  const submit = async () => {
    const optional = (s: string) => (s.trim() === "" ? null : Number(s.replace(/,/g, "")));
    const input = {
      rocYear: Number(rocYear),
      term,
      interestPerFen: Number(form.interestPerFen),
      freightPerKg: Number(form.freightPerKg),
      planKgPerHa: optional(form.planKgPerHa),
      guideKgPerHa: optional(form.guideKgPerHa),
    };
    if (done) return;
    if (Object.values(input).some((v) => v !== null && !Number.isFinite(v))) return setError("請填數字");
    setBusy(true);
    setError(null);
    const r = await createPeriod({ ...input, carryRoster }).catch(() => ({
      ok: false as const,
      error: "網路可能斷了。請重新整理，從上方的期別選單看新的一期有沒有建好，沒有再建一次",
    }));
    if (!r.ok || r.data.carryFailed) setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.carryFailed) {
      // 期別已經建好，不能再按一次建立；留在這一頁把情況講清楚
      router.refresh();
      return setDone(`${label}已經建好了，但名單沒有帶入成功。到「公糧」打開各收購點，按「帶入名單」就可以補帶。`);
    }
    // 整頁重新載入：上方的期別才會跟著換成新的一期。圈圈轉到新畫面出來為止
    window.location.assign("/");
  };

  const field = (key: keyof typeof form, title: string, strong = false) => (
    <label className={`flex flex-col gap-1.5 text-[13px] ${strong ? "font-bold text-brand-700" : "text-muted"}`}>
      {title}
      <input
        value={form[key]}
        inputMode="decimal"
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className={`tabular h-11 rounded-lg bg-white px-3 text-right text-[17px] font-normal text-ink focus:outline-none ${
          strong ? "border-2 border-brand-600" : "border border-field focus:border-brand-600"
        }`}
      />
    </label>
  );

  return (
    <section aria-labelledby="new-period-h" className="mx-auto flex w-full max-w-[720px] flex-col rounded-xl border border-line bg-white">
      {busy && <BusyOverlay label={carryRoster ? "建立期別、帶入名單中…" : "建立期別中…"} />}
      <header className="flex items-start gap-3 border-b border-line-soft px-6 pb-3.5 pt-5">
        <div className="flex-1">
          <h1 id="new-period-h" className="text-[22px] font-bold">
            新增期別
          </h1>
        </div>
        <Link href="/" className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-field bg-white px-3 text-[15px] text-ink hover:border-brand-600">
          關閉
        </Link>
      </header>

      <div className="flex flex-col gap-5 px-6 py-5">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-[14px] text-muted">
            年度（民國）
            <input
              value={rocYear}
              inputMode="numeric"
              onChange={(e) => setRocYear(e.target.value.replace(/\D/g, ""))}
              className="h-[46px] rounded-lg border border-field px-3 text-lg text-ink focus:border-brand-600 focus:outline-none"
            />
          </label>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-[14px] text-muted">期別</legend>
            <div className="flex gap-2">
              {([1, 2] as const).map((t) => (
                <label
                  key={t}
                  className={`flex h-[46px] flex-1 items-center justify-center gap-2 rounded-lg ${
                    term === t ? "border-2 border-brand-600 bg-brand-50 font-bold text-brand-700" : "border border-field text-faint"
                  }`}
                >
                  <input type="radio" name="term" checked={term === t} onChange={() => setTerm(t)} className="size-[22px] accent-brand-600" />第 {t} 期
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <section aria-labelledby="calc-h" className="overflow-hidden rounded-lg border border-line">
          <div className="flex flex-wrap items-baseline gap-2.5 border-b border-line bg-head px-4 py-2.5">
            <h2 id="calc-h" className="flex-1 font-bold">
              這一期的計算參數
              <InfoTip>
                <span>從 {defaults.from} 複製過來，改了不影響 {defaults.from}。水分折算率也一起沿用，建好後可以到「設定」修改。</span>
                <span>利 = 分 × 每分利；運費 = 公斤 × 每公斤運費。</span>
                <span>每公頃收購量照農會核定通知單填。</span>
              </InfoTip>
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3.5 p-4 sm:grid-cols-2">
            {field("interestPerFen", "每分利")}
            {field("freightPerKg", "每公斤運費")}
            {field("planKgPerHa", "每公頃計畫收購（公斤）", true)}
            {field("guideKgPerHa", "每公頃輔導收購（公斤）", true)}
          </div>
        </section>

        <section aria-labelledby="shared-h" className="flex flex-col gap-2">
          <h2 id="shared-h" className="font-bold">
            直接沿用
          </h2>
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <li className="rounded-lg border border-line px-3.5 py-3">
              <div className="font-bold">收購點</div>
              <div className="text-[14px] text-muted">{shared.sites} 個</div>
            </li>
            <li className="rounded-lg border border-line px-3.5 py-3">
              <div className="font-bold">農民名冊</div>
              <div className="text-[14px] text-muted">{shared.farmers} 位</div>
            </li>
            <li className="rounded-lg border border-line px-3.5 py-3">
              <div className="font-bold">農會帳號</div>
              <div className="text-[14px] text-muted">{shared.accounts} 個</div>
            </li>
          </ul>
        </section>

        {defaults.rosterCount > 0 && (
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-lg px-4 py-3 ${
              carryRoster ? "border-2 border-brand-600 bg-brand-50" : "border border-field"
            }`}
          >
            <input
              type="checkbox"
              checked={carryRoster}
              onChange={(e) => setCarryRoster(e.target.checked)}
              className="mt-0.5 size-[22px] shrink-0 accent-brand-600"
            />
            <span>
              <span className="font-bold">
                帶入 {defaults.from} 的農民名單（{defaults.rosterCount.toLocaleString("zh-TW")} 位）
              </span>
              <InfoTip>會帶入姓名、檔號、電話、地址；面積、公斤、入簿留空白。這一期沒來的，把那一列刪掉就好。</InfoTip>
            </span>
          </label>
        )}
        {done && <p role="status" className="rounded-lg border border-warn-line bg-warn-50 px-3 py-2 text-[15px]">{done}</p>}
        {error && <p role="alert" className="rounded-lg border border-red-700 bg-red-50 px-3 py-2 text-[15px] text-red-800">{error}</p>}
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t border-line-soft px-6 pb-5 pt-4">
        <Link href="/" className="ml-auto flex h-[46px] items-center rounded-lg border border-field bg-white px-[18px] text-[15px] text-ink hover:border-brand-600">
          取消
        </Link>
        <button
          type="button"
          disabled={busy || !!done}
          onClick={submit}
          className="h-[46px] rounded-lg bg-brand-600 px-[22px] text-[15px] font-bold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {`建立 ${label}`}
        </button>
      </footer>
    </section>
  );
}
