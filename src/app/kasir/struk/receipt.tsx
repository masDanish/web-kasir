import type { PosSettings } from "@/lib/pos/pos-settings";
import type { ReceiptData } from "@/lib/pos/receipt";

const rp = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const num = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="ipos-struk-row" data-strong={strong}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/** Satu lembar struk. Lebarnya mengikuti kertas 58 atau 80 mm. */
export function Receipt({
  data: d,
  settings: s,
  reprint,
  logo,
}: {
  data: ReceiptData;
  settings: PosSettings;
  reprint?: boolean;
  logo: string | null; // alamat gambar; null = tanpa logo
}) {
  return (
    <article className="ipos-struk" data-paper={s.paper}>
      <header>
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt="" className="ipos-struk-logo" style={{ width: `${s.logoWidth}mm` }} />
        )}
        <strong>{d.company.name || d.branch}</strong>
        {d.company.name && d.company.name !== d.branch && <div>{d.branch}</div>}
        {d.company.address && <div className="ipos-struk-text">{d.company.address}</div>}
        {d.company.phone && <div>Telp {d.company.phone}</div>}
        {d.taxMode !== "NONE" && d.company.taxNumber && <div>NPWP {d.company.taxNumber}</div>}
        {s.header && <div className="ipos-struk-text">{s.header}</div>}
      </header>
      <hr />
      {d.voided && <p className="ipos-struk-mark">*** DIBATALKAN ***</p>}
      {reprint && <p className="ipos-struk-mark">CETAK ULANG</p>}
      {d.returnOf !== undefined && <p className="ipos-struk-mark">RETUR PENJUALAN</p>}
      <div>No: {d.number}</div>
      {d.returnOf !== undefined && <div>Retur dari: {d.returnOf}</div>}
      <div>Tgl: {d.date}</div>
      <div>Kasir: {d.cashier}</div>
      {s.showCustomer && d.customer && <div>Pelanggan: {d.customer}</div>}
      {s.showSales && d.sales.length > 0 && <div>Sales: {d.sales.join(", ")}</div>}
      {d.note && <div>Catatan: {d.note}</div>}
      <hr />
      {d.lines.map((l, i) => (
        <div key={i} className="ipos-struk-item">
          <div>{l.name}</div>
          <Row
            label={`${num(l.qty)} ${l.unit} x ${rp(l.price)}${l.discount ? (l.discount.startsWith("Rp") ? ` diskon ${l.discount}` : ` -${l.discount}`) : ""}`}
            value={rp(l.total)}
          />
          {l.serials && l.serials.length > 0 && <div className="ipos-struk-text">SN: {l.serials.join(", ")}</div>}
        </div>
      ))}
      <hr />
      {(Number(d.discount) !== 0 ||
        Number(d.rounding) !== 0 ||
        d.taxMode === "EXCLUDE" ||
        Number(d.otherCost ?? 0) !== 0) && <Row label="Subtotal" value={rp(d.subtotal)} />}
      {Number(d.discount) !== 0 && (
        <Row label={`Diskon${d.discountText ? ` ${d.discountText}%` : ""}`} value={`-${rp(d.discount)}`} />
      )}
      {Number(d.otherCost ?? 0) !== 0 && <Row label="Biaya lain" value={rp(d.otherCost!)} />}
      {d.taxMode === "EXCLUDE" && <Row label={`Pajak ${num(d.taxRate)}%`} value={rp(d.tax)} />}
      {Number(d.rounding) !== 0 && <Row label={s.roundingLabel || "Pembulatan"} value={rp(d.rounding)} />}
      <Row label="TOTAL" value={rp(d.total)} strong />
      {d.payments.map((p, i) => (
        <Row key={i} label={p.label} value={rp(p.amount)} />
      ))}
      <Row label={d.returnOf === undefined ? "Kembalian" : "Uang kembali"} value={rp(d.change)} />
      {d.points && (
        <>
          {d.points.spent > 0 && <Row label="Poin dipakai" value={num(String(d.points.spent))} />}
          {d.points.earned > 0 && <Row label="Poin didapat" value={num(String(d.points.earned))} />}
          <Row label="Saldo poin" value={num(String(d.points.balance))} />
        </>
      )}
      {d.taxMode === "INCLUDE" && (
        <div>
          Termasuk pajak {num(d.taxRate)}%: {rp(d.tax)}
        </div>
      )}
      {s.footer && (
        <>
          <hr />
          <footer className="ipos-struk-text">{s.footer}</footer>
        </>
      )}
      {s.feed > 0 && <div aria-hidden style={{ height: `${s.feed * 1.35}em` }} />}
    </article>
  );
}
