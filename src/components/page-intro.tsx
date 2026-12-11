import Link from "next/link";
import type { ReactNode } from "react";
import { Plus } from "lucide-react";

/** Kartu pembuka di atas tabel: judul singkat, keterangan, dan satu aksi utama. */
export function PageIntro({ title, note, action }: { title: string; note?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ipos-intro">
      <div>
        <p className="ipos-intro-title">{title}</p>
        {note && <p className="ipos-intro-note">{note}</p>}
      </div>
      {action}
    </div>
  );
}

/** Tombol utama "Tambah ..." yang seragam di semua halaman daftar. */
export function AddLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="ipos-btn ipos-btn-primary">
      <Plus size={16} /> {label}
    </Link>
  );
}
