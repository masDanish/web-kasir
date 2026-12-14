import Link from "next/link";
import type { ReactNode } from "react";
import { Eye, Inbox, RotateCcw, Search, SearchX } from "lucide-react";

/** Kotak cari seragam di atas daftar. `children` = saringan tambahan, mis. pilihan status. */
export function SearchForm({
  q,
  placeholder = "Cari data...",
  label = "Cari",
  action,
  resetHref,
  autoFocus,
  children,
}: {
  q: string;
  placeholder?: string;
  label?: string;
  action?: string;
  /** diisi hanya saat ada saringan yang aktif */
  resetHref?: string;
  autoFocus?: boolean;
  children?: ReactNode;
}) {
  return (
    <form action={action} method="get" className="ipos-table-search" role="search">
      <div className="ipos-search-box">
        <Search size={15} className="ipos-search-icon" />
        {/* key: isian ikut kosong saat Reset ditekan */}
        <input
          key={q}
          name="q"
          defaultValue={q}
          maxLength={100}
          placeholder={placeholder}
          aria-label={label}
          autoFocus={autoFocus}
        />
      </div>
      {children}
      <button type="submit" className="ipos-btn ipos-btn-primary">
        Cari
      </button>
      {resetHref && (
        <Link href={resetHref} className="ipos-btn">
          <RotateCcw size={13} /> Reset
        </Link>
      )}
    </form>
  );
}

/** Baris pengganti saat tabel kosong. `filtered` = kosong karena pencarian, bukan karena belum ada data. */
export function EmptyRow({ span, filtered, children }: { span: number; filtered?: boolean; children: ReactNode }) {
  const Icon = filtered ? SearchX : Inbox;
  return (
    <tr>
      <td colSpan={span}>
        <div className="ipos-empty">
          <Icon size={28} />
          <span className="ipos-empty-note">{children}</span>
        </div>
      </td>
    </tr>
  );
}

/** Nomor seri di bawah nama barang pada rincian dokumen. */
export function Serials({ list }: { list: string[] }) {
  if (list.length === 0) return null;
  return <small className="ipos-serials">SN: {list.join(", ")}</small>;
}

/** Tombol kecil di kolom Aksi untuk membuka rincian dokumen. */
export function DetailLink({ href, name }: { href: string; name?: string }) {
  return (
    <Link href={href} className="ipos-link-chip" aria-label={name ? `Rincian ${name}` : undefined}>
      <Eye size={14} /> Rincian
    </Link>
  );
}

/** Keterangan dokumen dalam susunan label di atas, isi di bawah. Isinya beberapa `Fact`. */
export function Info({ children }: { children: ReactNode }) {
  return <dl className="ipos-info">{children}</dl>;
}

export function Fact({ label, strong, children }: { label: string; strong?: boolean; children: ReactNode }) {
  return (
    <div data-strong={strong || undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
