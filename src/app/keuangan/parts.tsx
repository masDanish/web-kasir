import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";

/** Dokumen keuangan langsung berlaku saat disimpan, jadi hanya ada dua keadaan. */
export const DocStatus = ({ ok }: { ok: boolean }) =>
  ok ? <StatusBadge active activeLabel="Berlaku" /> : <StatusBadge active tone="inactive" activeLabel="Dibatalkan" />;

export function Pager({ current, pages, link }: { current: number; pages: number; link: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center gap-3">
      <span>
        Halaman {current} dari {pages}
      </span>
      {current > 1 && (
        <Link className="ipos-link" href={link(current - 1)}>
          Sebelumnya
        </Link>
      )}
      {current < pages && (
        <Link className="ipos-link" href={link(current + 1)}>
          Berikutnya
        </Link>
      )}
    </div>
  );
}
