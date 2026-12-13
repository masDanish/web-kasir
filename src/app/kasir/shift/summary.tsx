import type { Prisma } from "@/generated/prisma/client";
import { METHOD_LABEL, type ShiftSummary } from "@/lib/pos/shift";

type Dec = Prisma.Decimal;

export const rp = (v: Dec) => Number(v).toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const waktu = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("id-ID", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(at);
export const selisihText = (v: Dec) =>
  v.isZero() ? "Pas" : v.isPositive() ? `Lebih ${rp(v)}` : `Kurang ${rp(v.abs())}`;

export function ShiftTable({ s }: { s: ShiftSummary }) {
  const baris: [string, string][] = [
    ["Modal awal", rp(s.openingCash)],
    ["Penjualan tunai (bersih)", rp(s.cashSales)],
    ["Kas masuk laci", rp(s.drawerIn)],
    ["Kas keluar laci", rp(s.drawerOut.neg().add(0))],
  ];
  return (
    <div className="ipos-table-wrap">
      <table className="ipos-table" aria-label="Ringkasan kas shift">
        <tbody>
          {baris.map(([label, nilai]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="text-right">{nilai}</td>
            </tr>
          ))}
          <tr>
            <td>
              <b>Kas seharusnya</b>
            </td>
            <td className="text-right">
              <b>{rp(s.expectedCash)}</b>
            </td>
          </tr>
          {s.nonCash.map((n) => (
            <tr key={n.method}>
              <td>{METHOD_LABEL[n.method]} (bukan uang laci)</td>
              <td className="text-right">{rp(n.amount)}</td>
            </tr>
          ))}
          <tr>
            <td>Nota selesai / dibatalkan / ditahan</td>
            <td className="text-right">
              {s.posted} / {s.voided} / {s.held}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function DrawerTable({
  rows,
  timezone,
}: {
  rows: { id: number; amount: Dec; takenBy: string | null; note: string | null; date: Date }[];
  timezone: string;
}) {
  if (rows.length === 0) return <p className="ipos-muted">Belum ada kas masuk atau keluar.</p>;
  return (
    <div className="ipos-table-wrap ipos-table-scroll">
      <table className="ipos-table" aria-label="Kas masuk dan keluar laci">
        <thead>
          <tr>
            <th>Waktu</th>
            <th>Jenis</th>
            <th>Keterangan</th>
            <th>Diambil/diserahkan oleh</th>
            <th className="text-right">Jumlah (Rp)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{waktu(r.date, timezone)}</td>
              <td>{r.amount.isPositive() ? "Masuk" : "Keluar"}</td>
              <td>{r.note ?? ""}</td>
              <td>{r.takenBy ?? "-"}</td>
              <td className="text-right">{rp(r.amount.abs())}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
