import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { MAX_ROUND, PAGE_SIZES, readGeneral, STOCK_CHECKS, TAX_MODES } from "@/lib/core/app-settings";
import { can, requirePermission } from "@/lib/core/auth";
import { saveGeneral } from "./actions";

const LAIN = [
  ["/perusahaan", "Data Perusahaan", "nama, alamat, dan NPWP di cetakan", "perusahaan.view"],
  ["/nomor", "Nomor Transaksi", "pola nomor tiap dokumen", "nomor.view"],
  ["/perkiraan", "Setting Perkiraan", "akun yang dipakai jurnal otomatis", "perkiraan.view"],
  ["/kasir/pengaturan", "Pengaturan Kasir", "struk, pajak, dan layar pelanggan", "kasirset.view"],
];

async function Isi() {
  const { user } = await requirePermission("umum.view");
  const general = await readGeneral();
  const permissions = user.role.permissions;
  const editable = can(permissions, "umum.update");
  const fields = (
    <fieldset disabled={!editable} key={JSON.stringify(general)} className="ipos-form-grid w-full">
      <label className="ipos-field">
        Nama aplikasi
        <input name="appName" defaultValue={general.appName} maxLength={30} required />
        <small className="ipos-muted font-normal">Tampil di menu, halaman masuk, dan judul tab.</small>
      </label>
      <label className="ipos-field">
        Baris per halaman
        <select name="pageSize" defaultValue={general.pageSize}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n} baris
            </option>
          ))}
        </select>
        <small className="ipos-muted font-normal">Berlaku di semua daftar, kecuali halaman Laporan.</small>
      </label>
      <label className="ipos-field">
        Jatuh tempo pembelian (hari)
        <input name="dueDaysPurchase" type="number" min={0} max={3650} defaultValue={general.dueDaysPurchase} />
        <small className="ipos-muted font-normal">Untuk supplier yang terminnya 0.</small>
      </label>
      <label className="ipos-field">
        Jatuh tempo penjualan (hari)
        <input name="dueDaysSale" type="number" min={0} max={3650} defaultValue={general.dueDaysSale} />
        <small className="ipos-muted font-normal">Untuk pelanggan yang terminnya 0.</small>
      </label>
      <label className="ipos-field">
        Pembulatan total penjualan (Rp)
        <input
          name="roundTo"
          type="number"
          min={0}
          max={MAX_ROUND}
          list="pilihan-pembulatan"
          defaultValue={general.roundTo}
        />
        <datalist id="pilihan-pembulatan">
          {[0, 10, 50, 100, 500, 1000].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <small className="ipos-muted font-normal">
          Total nota kasir dan faktur dibulatkan ke atas ke kelipatan ini, misalnya 100. Isi 0 untuk tidak membulatkan.
        </small>
      </label>
      <label className="ipos-field">
        Stok saat menjual
        <select name="stockCheck" defaultValue={general.stockCheck}>
          {STOCK_CHECKS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <small className="ipos-muted font-normal">Barang bernomor seri selalu ditolak bila nomornya tidak ada.</small>
      </label>
      <label className="ipos-field">
        Pengingat jatuh tempo (hari sebelumnya)
        <input name="remindDays" type="number" min={0} max={365} defaultValue={general.remindDays} />
        <small className="ipos-muted font-normal">
          Hutang dan piutang muncul di dashboard sekian hari sebelum jatuh tempo. 0 = sesudah lewat saja.
        </small>
      </label>
      <label className="ipos-field">
        Pajak bawaan pembelian
        <select name="purchaseTaxMode" defaultValue={general.purchaseTaxMode}>
          {TAX_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <small className="ipos-muted font-normal">
          Isian awal pesanan, faktur, dan retur tanpa faktur yang baru. Tetap bisa diubah di tiap dokumen.
        </small>
      </label>
      <label className="ipos-field">
        Tarif pajak pembelian (%)
        <input
          name="purchaseTaxRate"
          inputMode="decimal"
          maxLength={6}
          list="pilihan-pajak-beli"
          defaultValue={general.purchaseTaxRate.replace(".", ",")}
        />
        <datalist id="pilihan-pajak-beli">
          {["11", "12"].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <small className="ipos-muted font-normal">
          12 untuk barang mewah, 11 untuk barang bukan mewah (11/12 x 12%).
        </small>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="warnBelowCost" defaultChecked={general.warnBelowCost} />
        <span>Beri peringatan bila harga jual di bawah harga pokok</span>
      </label>
    </fieldset>
  );
  const links = LAIN.filter(([, , , permission]) => can(permissions, permission));
  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <section className="ipos-card">
        <div className="ipos-card-title">Berlaku untuk semua cabang</div>
        <div className="ipos-card-body">
          {editable ? (
            <ActionForm action={saveGeneral} label="Simpan perubahan">
              {fields}
            </ActionForm>
          ) : (
            fields
          )}
        </div>
      </section>
      {links.length > 0 && (
        <section className="ipos-card">
          <div className="ipos-card-title">Pengaturan lain</div>
          <ul className="ipos-card-body flex flex-col gap-3">
            {links.map(([href, label, note]) => (
              <li key={href}>
                <Link href={href} className="ipos-link">
                  {label}
                </Link>
                <span className="ipos-muted">: {note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/pengaturan/umum"
      title="Pengaturan Umum"
      description="Nama aplikasi, tampilan daftar, dan jatuh tempo bawaan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
