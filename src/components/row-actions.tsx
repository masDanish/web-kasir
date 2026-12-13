import Link from "next/link";
import type { ReactNode } from "react";
import { Pencil } from "lucide-react";

/** Wadah aksi di kolom "Aksi": rata kanan, satu baris. */
export function RowActions({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-end gap-1.5">{children}</div>;
}

/** Tombol ikon pensil untuk mengubah data. */
export function EditLink({ href, label = "Ubah" }: { href: string; label?: string }) {
  return (
    <Link href={href} aria-label={label} title={label} className="ipos-icon-btn ipos-table-action-button">
      <Pencil size={14} />
    </Link>
  );
}

/** Tautan kecil bergaya tombol untuk membuka halaman turunan (Satuan, Harga, dst.). */
export function ChipLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="ipos-link-chip">
      {children}
    </Link>
  );
}

/** Tombol ikon bertooltip untuk membuka halaman turunan bila tempatnya sempit. */
export function IconLink({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  return (
    <Link href={href} aria-label={label} title={label} className="ipos-icon-btn ipos-table-action-button">
      {children}
    </Link>
  );
}
