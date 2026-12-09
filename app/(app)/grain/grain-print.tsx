import { splitPhones } from "@/lib/grain/fields";
import { grainPrintPages, type PrintSums } from "@/lib/grain/print";
import { fmt, type Row } from "./grain-sheet";

// 公糧表列印版面：只在列印時出現。A4 橫印、每 26 筆一頁、每頁重複標題，
// 每頁加「本頁小計」，最後一頁加「總合計」。欄位照 Excel 公糧表，「扣」照畫面放在姓名前面。

const amounts = (r: Row) => ({
  kg: r.record.kg,
  interest: r.calc.interest,
  freight: r.calc.freight,
  prepaid: r.calc.prepaid,
  deposit: r.record.deposit,
  collect: r.calc.collectText || r.record.deposit === null ? null : r.calc.collect,
});

function SumRow({ label, s }: { label: string; s: PrintSums }) {
  return (
    <tr className="total">
      <td />
      <td />
      <td>{label}</td>
      <td />
      <td className="num">{fmt(s.kg)}</td>
      <td />
      <td className="num">{fmt(s.interest)}</td>
      <td className="num">{fmt(s.freight)}</td>
      <td className="num">{fmt(s.prepaid)}</td>
      <td className="num">{fmt(s.deposit)}</td>
      <td className="num">{fmt(s.collect)}</td>
      <td />
    </tr>
  );
}

export function GrainPrint({ rows, siteName, periodLabel }: { rows: Row[]; siteName: string; periodLabel: string }) {
  // 沒有姓名的列（剛新增還沒填）不印
  const printable = rows.filter((r) => r.record.name.trim());
  if (!printable.length) return null;
  const { pages, total } = grainPrintPages(printable, amounts);

  return (
    <div className="grain-print hidden print:block">
      {pages.map((page, p) => (
        <section key={p} className="print-page">
          <h1>
            {siteName}
            <small>
              {periodLabel}・第 {p + 1} / {pages.length} 頁
            </small>
          </h1>
          <table>
            <colgroup>
              <col style={{ width: "5%" }} />
              <col style={{ width: "5.5%" }} />
              <col style={{ width: "7.5%" }} />
              <col style={{ width: "17%" }} />
              <col style={{ width: "6%" }} />
              <col style={{ width: "6%" }} />
              <col style={{ width: "6%" }} />
              <col style={{ width: "5.5%" }} />
              <col style={{ width: "5.5%" }} />
              <col style={{ width: "7.5%" }} />
              <col style={{ width: "7.5%" }} />
              <col style={{ width: "21%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>編號</th>
                <th>扣</th>
                <th>姓名</th>
                <th>電話</th>
                <th>公斤</th>
                <th>分</th>
                <th>利</th>
                <th>運費</th>
                <th>先付</th>
                <th>入簿</th>
                <th>收</th>
                <th>地址</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((r) => (
                <tr key={r.record.id}>
                  <td className="num">{r.record.code ?? ""}</td>
                  <td>{r.record.collectOverride ?? ""}</td>
                  <td>{r.record.name}</td>
                  <td className="small">{splitPhones(r.record.phone).join(" / ")}</td>
                  <td className="num">{fmt(r.record.kg)}</td>
                  <td className="num">{r.record.fen ?? ""}</td>
                  <td className="num">{fmt(r.calc.interest)}</td>
                  <td className="num">{fmt(r.calc.freight)}</td>
                  <td className="num">{fmt(r.calc.prepaid)}</td>
                  <td className="num">{fmt(r.record.deposit)}</td>
                  <td className="num">{r.calc.collectText ? "" : r.record.deposit === null ? "" : fmt(r.calc.collect)}</td>
                  <td className="small left">{r.record.address ?? ""}</td>
                </tr>
              ))}
              <SumRow label="本頁小計" s={page.subtotal} />
              {p === pages.length - 1 && <SumRow label="總合計" s={total} />}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
