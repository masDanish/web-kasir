import { StatusBadge } from "@/components/status-badge";
import Link from "next/link";
import { DetailLink, EmptyRow } from "@/components/list-parts";
import { rp, waktu } from "@/lib/core/format";
import type { Prisma } from "@/generated/prisma/client";

export type NoteRow = {
  id: number;
  number: string;
  date: Date;
  total: Prisma.Decimal;
  status: string;
  customer: { name: string } | null;
  user: { username: string };
  note?: string | null; // nota tertahan: catatan saat ditahan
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
            <EmptyRow span={7}>Tidak ada nota.</EmptyRow>
          ) : (
            rows.map((n) => (
              <tr key={n.id}>
                <td>
                  {n.status === "DRAFT" ? (
                    <>
                      Ditahan
                      {n.note && <small className="ipos-muted block">{n.note}</small>}
                    </>
                  ) : (
                    n.number
                  )}
                </td>
                <td>{waktu(n.date, timezone)}</td>
                <td>{n.user.username}</td>
                <td>{n.customer?.name ?? "Umum"}</td>
                <td className="text-right">{rp(n.total)}</td>
                <td>
                  {n.status === "DRAFT" ? (
                    <StatusBadge active={false} inactiveLabel="Pending" tone="pending" />
                  ) : (
                    <StatusBadge active={n.status !== "VOID"} activeLabel="Selesai" inactiveLabel="Dibatalkan" />
                  )}
                </td>
                <td>
                  {n.status === "DRAFT" ? (
                    // nota tertahan dilanjutkan oleh kasirnya dari layar kasir
                    <Link href="/kasir" className="ipos-link">
                      Buka kasir
                    </Link>
                  ) : (
                    <DetailLink href={`/kasir/nota/${n.id}`} />
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
