import { Suspense } from "react";
import { FileSpreadsheet } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";

// rute dan haknya sama dengan tombol Ke Excel di layar daftarnya
const FILES = [
  {
    label: "Daftar Item",
    note: "Satuan, barcode, dan harga jual tiap satuan.",
    href: "/api/ekspor/item",
    menu: "item",
  },
  { label: "Daftar Harga Jual", note: "Harga jual semua satuan dan level.", href: "/api/item/harga", menu: "item" },
  { label: "Daftar Supplier", note: "Alamat, kontak, dan termin.", href: "/api/ekspor/supplier", menu: "supplier" },
  {
    label: "Daftar Pelanggan",
    note: "Alamat, grup, dan limit kredit.",
    href: "/api/ekspor/pelanggan",
    menu: "pelanggan",
  },
];

async function Isi() {
  const { user } = await requirePermission("import.view");
  const files = FILES.filter((f) => can(user.role.permissions, `${f.menu}.view`));
  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">Pilih data</div>
      <div className="ipos-card-body flex flex-col gap-4">
        <p className="ipos-muted">
          Judul kolomnya sama dengan Import Excel, jadi berkasnya bisa diubah lalu diimpor lagi. Harga pokok tidak ikut.
          Laporan diekspor dari layar laporannya masing-masing.
        </p>
        {files.length === 0 && <p>Role Anda belum punya hak melihat item, supplier, atau pelanggan.</p>}
        {files.map((f) => (
          <div key={f.href} className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <b>{f.label}</b>
              <p className="ipos-muted">{f.note}</p>
            </div>
            <a href={f.href} className="ipos-btn">
              <FileSpreadsheet size={15} /> Ke Excel
            </a>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <AppShell active="/import/ekspor" title="Ke Excel" description="Simpan daftar master ke berkas .xlsx.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
