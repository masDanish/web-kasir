import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { ImportContent } from "../content";

export default function Page() {
  return (
    <AppShell
      active="/import/ipos3"
      title="Import dari iPos 3.x"
      description="Pindahkan item, supplier, dan pelanggan dari iPos 3.x lewat berkas Excel."
    >
      <div className="flex flex-col gap-5">
        <section className="ipos-card">
          <div className="ipos-card-title">Langkahnya</div>
          <ol className="ipos-card-body flex list-decimal flex-col gap-2 pl-9">
            <li>Di iPos 3.x, ekspor daftar supplier, pelanggan, dan item ke Excel. Simpan sebagai .xlsx.</li>
            <li>Pastikan baris pertama lembarnya berisi judul kolom. Hapus judul laporan dan baris jumlah bila ada.</li>
            <li>Pilih berkasnya di bawah, lalu cocokkan tiap kolomnya sebelum menyimpan. Mulai dari supplier.</li>
          </ol>
          <p className="ipos-card-body ipos-muted pt-0">
            Nama kolom iPos 3.x bisa berbeda menurut versinya, jadi periksa pasangan kolom dan contoh isinya. Transaksi
            lama tidak ikut dipindahkan; saldonya diisi lewat menu Saldo Awal.
          </p>
        </section>
        <Suspense fallback={<Skeleton />}>
          <ImportContent source="IPOS3" />
        </Suspense>
      </div>
    </AppShell>
  );
}
