import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { readGeneral } from "@/lib/core/app-settings";

/** Kaki daftar: posisi data dan tombol pindah halaman. */
export async function Pager({
  current,
  pages,
  total,
  link,
  pageSize,
}: {
  current: number;
  pages: number;
  total: number;
  link: (page: number) => string;
  /** hanya untuk daftar yang tidak mengikuti Pengaturan Umum */
  pageSize?: number;
}) {
  if (total === 0) return null;
  const size = pageSize ?? (await readGeneral()).pageSize;
  const from = (current - 1) * size + 1;
  const to = Math.min(current * size, total);
  const prev = (
    <>
      <ChevronLeft size={14} /> Sebelumnya
    </>
  );
  const next = (
    <>
      Berikutnya <ChevronRight size={14} />
    </>
  );
  return (
    <nav className="ipos-table-pagination" aria-label="Halaman">
      <span>
        Menampilkan{" "}
        <strong>
          {from}–{to}
        </strong>{" "}
        dari <strong>{total.toLocaleString("id-ID")}</strong> data
      </span>
      {pages > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {current > 1 ? <Link href={link(current - 1)}>{prev}</Link> : <span aria-disabled="true">{prev}</span>}
          <span>
            Halaman <strong>{current}</strong> dari <strong>{pages}</strong>
          </span>
          {current < pages ? <Link href={link(current + 1)}>{next}</Link> : <span aria-disabled="true">{next}</span>}
        </div>
      )}
    </nav>
  );
}
