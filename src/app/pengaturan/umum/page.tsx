import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { FormTabs } from "@/components/form-tabs";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import {
  COMPANY_SOURCES,
  CUSTOMER_BY,
  ITEM_ROWS,
  MAX_ROUND,
  OPNAME_MODELS,
  PAGE_SIZES,
  RETURN_PAPERS,
  ROUND_MODES,
  SEARCH_LIMITS,
  PRICE_MENUS,
  PRICE_MODES,
  readGeneral,
  STOCK_CHECKS,
  TAX_MODES,
} from "@/lib/core/app-settings";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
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
  const branches = await prisma.branch.findMany({
    where: { active: true },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  // fieldset per tab, bukan di luar: tombol tab harus tetap bisa ditekan pengguna yang hanya boleh melihat
  const section = (content: React.ReactNode) => (
    <fieldset disabled={!editable} className="ipos-form-grid w-full">
      {content}
    </fieldset>
  );
  const fields = (
    <div key={JSON.stringify(general)} className="w-full">
      <input type="hidden" name="tampilan" value="1" />
      <FormTabs
        label="Bagian Pengaturan Umum"
        tabs={[
          {
            title: "Umum 1",
            content: section(
              <>
                {" "}
                <label className="ipos-field">
                  Nama aplikasi
                  <input name="appName" defaultValue={general.appName} maxLength={30} required />
                  <small className="ipos-muted font-normal">Tampil di menu, halaman masuk, dan judul tab.</small>
                </label>
                <label className="ipos-field">
                  Cabang saat login
                  <select name="loginBranchId" defaultValue={general.loginBranchId}>
                    <option value={0}>Belum diatur</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <small className="ipos-muted font-normal">
                    Langsung dibuka untuk pengguna yang login cabangnya diatur &quot;Sesuai Pengaturan Umum&quot;.
                  </small>
                </label>
                <label className="ipos-field">
                  Jatuh tempo pembelian (hari)
                  <input
                    name="dueDaysPurchase"
                    type="number"
                    min={0}
                    max={3650}
                    defaultValue={general.dueDaysPurchase}
                  />
                  <small className="ipos-muted font-normal">Untuk supplier yang terminnya 0.</small>
                </label>
                <label className="ipos-field">
                  Jatuh tempo penjualan (hari)
                  <input name="dueDaysSale" type="number" min={0} max={3650} defaultValue={general.dueDaysSale} />
                  <small className="ipos-muted font-normal">Untuk pelanggan yang terminnya 0.</small>
                </label>
                <label className="ipos-field">
                  Pengingat jatuh tempo (hari sebelumnya)
                  <input name="remindDays" type="number" min={0} max={365} defaultValue={general.remindDays} />
                  <small className="ipos-muted font-normal">
                    Hutang dan piutang muncul di dashboard sekian hari sebelum jatuh tempo. 0 = sesudah lewat saja.
                  </small>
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
                  Baris hasil pencarian item
                  <select name="searchLimit" defaultValue={general.searchLimit}>
                    {SEARCH_LIMITS.map((n) => (
                      <option key={n} value={n}>
                        Paling banyak {n} item
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ipos-field">
                  Baris item di pencarian
                  <select name="itemRows" defaultValue={general.itemRows}>
                    {ITEM_ROWS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <small className="ipos-muted font-normal">Sesuai satuan: pcs dan dus tampil sendiri-sendiri.</small>
                </label>
                <label className="ipos-field">
                  Pilih pelanggan menurut
                  <select name="customerBy" defaultValue={general.customerBy}>
                    {CUSTOMER_BY.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <small className="ipos-muted font-normal">
                    Urutan dan tulisan di daftar pilihan. Keduanya tetap bisa diketik.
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
                  <small className="ipos-muted font-normal">
                    Barang bernomor seri selalu ditolak bila nomornya tidak ada.
                  </small>
                </label>
                <label className="ipos-field">
                  Model stok opname
                  <select name="opnameModel" defaultValue={general.opnameModel}>
                    {OPNAME_MODELS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <small className="ipos-muted font-normal">
                    Cara yang ditawarkan lebih dulu. Cara lain tetap bisa dipilih.
                  </small>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="showImage" defaultChecked={general.showImage} />
                  <span>Tampilkan gambar item pada transaksi</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="warnBelowCost" defaultChecked={general.warnBelowCost} />
                  <span>Beri peringatan bila harga jual di bawah harga pokok</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="confirmCustomer" defaultChecked={general.confirmCustomer} />
                  <span>Tanyakan dulu bila pelanggan diganti saat barang sudah diisi</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="sellableList" defaultChecked={general.sellableList} />
                  <span>Daftar Item hanya menampilkan yang masih dijual</span>
                </label>
              </>,
            ),
          },
          {
            title: "Umum 2",
            content: section(
              <>
                {" "}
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
                <label className="ipos-field">
                  Pajak bawaan penjualan
                  <select name="salesTaxMode" defaultValue={general.salesTaxMode}>
                    <option value="POS">Sama dengan pajak kasir cabang</option>
                    {TAX_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <small className="ipos-muted font-normal">
                    Isian awal pesanan dan faktur penjualan yang baru. Tetap bisa diubah di tiap dokumen.
                  </small>
                </label>
                <label className="ipos-field">
                  Tarif pajak penjualan (%)
                  <input
                    name="salesTaxRate"
                    inputMode="decimal"
                    maxLength={6}
                    defaultValue={general.salesTaxRate.replace(".", ",")}
                  />
                  <small className="ipos-muted font-normal">
                    Dipakai bila pajak bawaan penjualan bukan pajak kasir.
                  </small>
                </label>
                <label className="ipos-field">
                  Cetak retur penjualan
                  <select name="returnPaper" defaultValue={general.returnPaper}>
                    {RETURN_PAPERS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ipos-field">
                  Data perusahaan di cetakan
                  <select name="companySource" defaultValue={general.companySource}>
                    {COMPANY_SOURCES.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <small className="ipos-muted font-normal">NPWP dan logo selalu dari Data Perusahaan.</small>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="showBrand" defaultChecked={general.showBrand} />
                  <span>Tampilkan merek item pada transaksi</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="showInfo" defaultChecked={general.showInfo} />
                  <span>Tampilkan keterangan item pada transaksi</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="salesFromCustomer" defaultChecked={general.salesFromCustomer} />
                  <span>Memilih pelanggan langsung mengisi sales pelanggan itu (pesanan dan faktur penjualan)</span>
                </label>
              </>,
            ),
          },
          {
            title: "Penjualan",
            content: section(
              <>
                {" "}
                <label className="ipos-field">
                  Pembulatan total penjualan
                  <select
                    name="roundMode"
                    defaultValue={ROUND_MODES.some((m) => m.value === general.roundTo) ? general.roundTo : "CUSTOM"}
                  >
                    {ROUND_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                    <option value="CUSTOM">Custom</option>
                  </select>
                  <small className="ipos-muted font-normal">Total nota kasir dan faktur dibulatkan ke atas.</small>
                </label>
                <label className="ipos-field">
                  Kelipatan pembulatan custom (Rp)
                  <input name="roundTo" type="number" min={0} max={MAX_ROUND} defaultValue={general.roundTo} />
                  <small className="ipos-muted font-normal">
                    Hanya dipakai bila pembulatannya Custom, misalnya 500.
                  </small>
                </label>
                <fieldset className="ipos-field col-span-full">
                  <legend>Penentuan harga jual</legend>
                  <label className="flex items-center gap-2 font-normal">
                    <input type="checkbox" name="priceFromSettings" defaultChecked={general.priceFromSettings} />
                    <span>Ambil cara harga dari pengaturan ini, bukan dari master item</span>
                  </label>
                  <div className="ipos-form-grid">
                    {PRICE_MENUS.map((m) => (
                      <label key={m.value} className="ipos-field">
                        {m.label}
                        <select name={`priceMode_${m.value}`} defaultValue={general.priceModes[m.value]}>
                          {PRICE_MODES.map((p) => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <small className="ipos-muted font-normal">
                    Bila dicentang, misalnya harga per level, pelanggan selalu mendapat harga level grupnya di menu itu.
                    Satuan yang belum punya harga sendiri memakai harga satuan dasar dikali isinya.
                  </small>
                </fieldset>
              </>,
            ),
          },
        ]}
      />
    </div>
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
      description="Tampilan transaksi, jatuh tempo, pajak, pembulatan, dan harga jual untuk semua cabang."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
