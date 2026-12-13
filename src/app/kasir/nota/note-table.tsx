import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { rp, waktu } from "../shift/summary";

export type NoteRow = {
  id: number;
  number: string;
  date: Date;
  total: Prisma.Decimal;
  status: string;
  customer: { name: string } | null;
  user: { username: string };
};
export const noteInclude = { customer: { select: { name: true } }, user: { select: { username: true } } } as const;

/** Tabel nota, dipakai di daftar nota dan rincian shift. */
export function NoteTable({ rows, timezone }: { rows: NoteRow[]; timezone: string }) {
  return (
    <div className="ipos-table-wrap ipos-table-scroll">
      <table className="ipos-table" aria-label="Nota kasir">
        <thead>
          <tr>
            <th>Nomor</th>
            <th>Waktu</th>
            <th>Kasir</th>
            <th>Pelanggan</th>
            <th className="text-right">Total (Rp)</th>
            <th>Status</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="p-4 text-center">
                Tidak ada nota.
              </td>
            </tr>
          ) : (
            rows.map((n) => (
              <tr key={n.id}>
                <td>{n.number}</td>
                <td>{waktu(n.date, timezone)}</td>
                <td>{n.user.username}</td>
                <td>{n.customer?.name ?? "Umum"}</td>
                <td className="text-right">{rp(n.total)}</td>
                <td>{n.status === "VOID" ? <b className="ipos-danger-text">Dibatalkan</b> : "Selesai"}</td>
                <td>
                  <Link href={`/kasir/nota/${n.id}`} className="ipos-link">
                    Rincian
                  </Link>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
