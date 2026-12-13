# CLAUDE.md: Web Kasir (POS) meniru iPOS 4

Terakhir diperbarui: 2026-12-13. Tanda **[perlu dicek]** berarti belum terverifikasi.

## 1. Gambaran proyek
- Web kasir yang meniru fungsi aplikasi desktop iPOS 4, untuk penilaian magang. Dikerjakan sendirian oleh pemilik proyek. Target selesai: **24 Des 2026** (penyangga 25 sampai 31 Des).
- Semua fitur iPOS harus ada: Master Data, Pembelian, Penjualan, Persediaan, Akuntansi, Proses Data, Laporan, Pengaturan.
- Tampilan bebas. Aturan bisnis mengikuti iPOS. Jangan menyalin nama, logo, ikon, atau kode iPOS.
- Dipakai berbagai jenis usaha, banyak cabang dan banyak gudang, diakses lewat internet.
- Belum ada hosting dan printer: kembangkan lokal, struk dicetak lewat browser (58/80 mm). Tidak ada migrasi data lama.

## 2. Tech stack
- Windows, Node 24, folder `C:\Users\danis\Belajar\web-kasir` (GitHub `masDanish/web-kasir`, branch `main`).
- Next.js 16.5.1 (App Router, `src/`, alias `@/*`), React 19.3.1, TypeScript strict, Tailwind 4, lucide-react ^1.89.0.
- Prisma 7.10.1 + `@prisma/adapter-pg` + PostgreSQL lokal. Konfigurasi: `prisma7.config.ts`. Generator `prisma-client`, keluaran `src/generated/prisma` (impor `@/generated/prisma/client`).
- bcryptjs, pg, dotenv, tsx, eslint ^10. Sesi buatan sendiri di database (tanpa Auth.js dan Zod).
- `next.config.ts` memakai `cacheComponents: true`: apa pun yang membaca cookie, database, atau `new Date()` harus di dalam `<Suspense>`.
- Akibat lain `cacheComponents`: halaman yang ditinggalkan disimpan tersembunyi beserta isiannya dan muncul lagi saat alamatnya dibuka. `components/fresh-page.tsx` (dipakai `AppShell` dan `/kasir`) membuangnya; halaman berformulir di luar `AppShell` harus dibungkus `FreshPage` juga. Jangan memakai `id` HTML tetap di komponen formulir, pakai `useId`. Pengalihan (`redirect`) sebuah halaman juga ikut tersimpan di browser: aksi yang mengubah syaratnya, misalnya memilih cabang, harus memanggil `revalidatePath("/", "layout")` dulu.

## 3. Struktur dan arsitektur
- `src/app/<modul>/`: halaman. Pola: `page.tsx` (ekspor bawaan = `AppShell` + `<Suspense>` + komponen async `Isi`), `actions.ts` (`"use server"`), `form.tsx`, `baru/`, `[id]/ubah/`. `params` dan `searchParams` adalah Promise.
- Halaman master (Modul 2): supplier, pelanggan, grup, wilayah, sales, satuan, jenis, merek, bank, emoney, gudang, daftar-akun, perkiraan, pengguna, role, perusahaan, nomor, `cetak/[master]` (cetak daftar, `reports.ts`), login, pilih-cabang, ditolak.
- Modul 3: `item/` (+ satuan, harga, diskon, rakitan, foto, cari), `promo/`, `api/item/cari`.
- Modul 4: `saldo-awal/`, `kartu-stok/`, `jurnal/`.
- Modul 5: `kasir/` (layar POS: `pos.tsx`, `cart-store.ts`, `pay-dialog.tsx`, `held.tsx`, `picker.tsx`), `kasir/{shift,nota,struk,display,pengaturan}`, `api/kasir/{cari,hitung,pilihan,tahan}`.
- Modul 6: `pembelian/{pesanan,faktur,retur,harga}`, dipakai bersama: `editor.tsx` (formulir pesanan dan faktur), `item-search.tsx`, `money-fields.tsx`, `run.ts` (hak akses, transaksi, dan pesan galat tiap aksi), `editor-data.ts`, `doc-totals.tsx`; `api/pembelian/{item,supplier,hitung,retur}`.
- Modul 7: `penjualan/{pesanan,faktur,retur,harga}` (`pesanan/[id]/cetak`, `?jenis=penawaran` untuk penawaran harga), dipakai bersama: `editor.tsx` (`SalesEditor`), `editor-data.ts`, `run.ts` (`runSales`); `api/penjualan/{item,pilihan,hitung,retur}`. Formulir retur beli dan jual sama: `pembelian/retur/return-form.tsx` (prop `side`).
- Modul 8: `persediaan/{masuk,keluar,transfer,opname,minimum,mutasi}`, dipakai bersama: `pages.tsx` (daftar, rincian, formulir), `editor.tsx` (`StockEditor`), `actions.ts`, `run.ts` (`runStock`), `kinds.ts`, `report.tsx` (kerangka laporan dan cetakannya, `?cetak=1`); opname punya `opname/{sheet,detail,new-form,actions}`; `api/persediaan/{item,hitung}`.
- Modul 9: `keuangan/` (bagian bersama, bukan halaman: `run.ts` (`runFinance`), `use-save.ts`, `sides.ts`, `settlements.tsx`, `settle-form.tsx`, `cash-kinds.ts`, `cash-pages.tsx`, `cash-form.tsx`, `party-select.tsx`), `{pembelian,penjualan}/pembayaran`, `kas/{masuk,keluar,transfer}`, `saldo-awal/{perkiraan,hutang,piutang}`, `tutup-buku/`, `api/keuangan/pihak`.
- Modul 10: `persediaan/serial/` (daftar dan riwayat nomor seri), `poin/` (saldo, riwayat, koreksi), `poin/aturan`, `poin/tukar`, `label/` (`print-form.tsx` pilih dan cetak, `label-view.tsx` satu label, `ukuran/` rancang ukuran), `components/serial-field.tsx` (isian nomor seri di semua formulir); `api/{serial,kasir/poin,poin/item,poin/pelanggan,label/item}`.
- `src/components/`: `app-shell` (kerangka halaman, judul berikon dari menu aktif), `navigation.ts` (isi menu samping; menu baru ditambah di sini), `nav-icon.tsx` (semua ikon menu, satu nama satu ikon), `sidebar-nav`, `list-parts.tsx` (bagian bersama daftar dan rincian: `SearchForm`, `EmptyRow`, `DetailLink`, `Pager`, `Info` + `Fact`), `data-table` (daftar master), `row-actions`, `page-intro`, `status-badge`, `action-form`, `field`, `print-button`, `item-image`, `report`, `skeleton`. Kelas CSS `ipos-*` (card, table, btn, form-grid, field, info, doc-actions).
- `src/lib/` dibagi per folder. `core/`: `auth.ts` (`requirePermission`, `can`), `session.ts`, `permissions.ts` (MENUS x ACTIONS), `prisma.ts`, `numbering.ts` (`nextNumber`), `paging.ts`, `lock.ts` (kunci advisory), `dates.ts` (`localDate`, `startOfLocalDay`, `STATUS_LABEL`), `format.ts` (`rp`, `tanggal`, `waktu`), `party.ts`, `simple-master.ts`.
- `src/lib/catalog/` harga dan item (Modul 3): `pricing.ts` (`computeLine`), `discount.ts`, `promo.ts`, `assembly.ts`, `item*.ts`.
- Mesin stok dan jurnal (Modul 4), satu-satunya jalan mengubah stok:
  - `src/lib/accounting/`: `journal.ts` (`postJournal`, `reverseJournal`, `reverseJournalById`, `mappedAccounts`, `assertPeriodOpen`), `journal-view.ts`, `account-keys.ts` (kunci Setting Perkiraan).
  - `src/lib/stock/`: `stock.ts` (`postStockIn`, `postStockOut`, `verifyBalances`, `verifyLayers`), `stock-return.ts` (`postStockReturn`, `voidStock`), `stock-transfer.ts`, `stock-journal.ts` (penyesuaian HPP), `stock-card.ts`.
- `src/lib/pos/` kasir (Modul 5): `pos-pricing.ts` dan `pos-catalog.ts` (hitung keranjang), `pos-sale.ts` (`postSale`), `pos-void.ts` (`voidSale`), `pos-held.ts`, `pos-settings.ts` (Setting `pos:<branchId>`), `receipt.ts`, `display-types.ts` (Setting `display-types`), `display-layout.ts`.
- `src/lib/purchase/` pembelian (Modul 6): `purchase-pricing.ts` (`computePurchase`), `purchase.ts` (isian, draf, uang), `purchase-order.ts` (PO dan DP), `purchase-invoice.ts` (`postInvoice`, `voidInvoice`, `payableOf`), `purchase-return.ts`, `purchase-catalog.ts` (harga beli terakhir per cabang).
- `src/lib/sales/` penjualan (Modul 7): `sales-pricing.ts` (`priceSale`), `sales.ts` (draf), `sales-order.ts`, `sales-invoice.ts` (`postSalesInvoice`, `voidSalesInvoice`), `sales-return.ts` (`postSalesReturn`, `voidSalesReturn`), `receivable.ts` (`receivableOf`, `customerReceivable`, `checkCredit`), `commission.ts`, `sale-goods.ts`, `purchase/orders.ts` (status pesanan dan DP, dipakai keduanya).
- `src/lib/stock/` persediaan (Modul 8): `stock-doc.ts` (draf, `postItemIn`, `postItemOut`, `voidStockDoc`), `stock-send.ts` (`postTransfer`, `receiveTransfer`, `rejectTransfer`, `voidTransfer`), `stock-opname.ts` (`countOpnameLine`, `postOpname`), `stock-catalog.ts` (pencarian dan pratinjau), `stock-report.ts` (stok minimum dan mutasi, dipakai juga dashboard).
- `src/lib/accounting/` keuangan (Modul 9): `finance.ts` (`FinanceError`, `controlAccounts`), `settlement.ts` (`postSettlement`, `voidSettlement`, `openBills`), `cash.ts` (`postCash`, `voidCash`, `cashBalances`), `opening-balance.ts`, `closing.ts` (`closeMonth`, `closeYear`, `reopenPeriod`), `manual-journal.ts`.
- Fitur khusus (Modul 10): `src/lib/stock/serial.ts` (`serialsIn`, `serialsOut`, `serialsMove`, `serialsBack`, `undoSerials`, dipanggil mesin stok; `verifySerials`), `src/lib/points/` (`points.ts`: aturan, `postPoints`, `voidPoints`, `returnPoints`, `pointBalance`; `redeem.ts`: hadiah dan tukar barang), `src/lib/label/` (`code128.ts` pembuat barcode tanpa library, `label.ts` ukuran dan susunan label, `label-items.ts` data dari database).
- `prisma/schema.prisma` (schema v3 + blok Modul 3 sampai 10), `prisma/uji/` (skrip uji dan pembantunya), `prisma/data-uji/` (skrip pengisi data, tidak ikut `npm run uji`), `prisma/data-contoh.ts`.

## 4. Perintah penting
- Jalankan: `npm run dev`. Build: `npm run build`. Lint: `npm run lint`. Tipe: `npx tsc --noEmit`. Format: `npm run format` (Prettier, lebar 120; `globals.css`, `docs`, dan `*.md` dikecualikan).
- Prisma (selalu dengan config): `npx prisma validate --config prisma7.config.ts`, `npx prisma migrate dev --name <nama> --config prisma7.config.ts`, `npx prisma generate --config prisma7.config.ts`.
- Uji: `npm run uji` (semua, lebih dari 10 menit) atau `npm run uji -- kas jurnal` (sebagian); berkasnya `prisma/uji/test-<nama>.ts`. Murni: test-harga, test-promo, test-rakitan, test-gambar, test-beli-hitung, test-jual-hitung, test-label (mencetak barcode lalu membacanya lagi dengan `baca-code128.ts`). Database: test-cari, test-jurnal, test-stok, test-fifo, test-tutup, test-void, test-transfer, test-kartu, test-jurnal-balik, test-modul4, test-shift, test-kasir-harga, test-kasir, test-display, test-beli, test-jual, test-persediaan, test-periode, test-pelunasan, test-kas, test-saldo-awal, test-tutup-buku, test-nomor, test-serial, test-serial-beli, test-serial-jual, test-serial-persediaan, test-poin, test-tukar-poin, test-serial-acak, test-beli-acak, test-jual-acak, test-persediaan-acak, dan test-keuangan-acak (campuran acak semua transaksi, menerima jumlah langkah dan benih; di bawah 240 langkah test-beli-acak bisa gagal karena ada langkah yang belum pernah berhasil). Data uji berawalan `UJI` dihapus otomatis. Sisa data `DMY` dibersihkan dengan `npx tsx prisma/uji/test-cari.ts hapus`.
- Data contoh: `npx tsx prisma/data-contoh.ts` (kode `CTH...`, hanya database lokal, aman diulang; juga menyiapkan gudang kedua serta gudang dan akun di cabang kedua). Naskah peragaan: `docs/peragaan-kasir.md`, `docs/peragaan-pembelian.md`, `docs/peragaan-penjualan.md`, `docs/peragaan-persediaan.md`, `docs/peragaan-keuangan.md`, `docs/peragaan-fitur-khusus.md`.
- Menutup periode berlaku untuk semua cabang: jangan mencobanya di database yang dipakai, pakai database sementara.
- Setelah `prisma generate` atau galat tipe aneh: hentikan dev, hapus `.next`, jalankan ulang, restart TS Server.

## 5. Konvensi
- Bahasa pengguna dan semua pesan UI: **Indonesia**.
- Uang dan jumlah memakai `Decimal`, **tidak boleh float**. Stok selalu dalam satuan dasar.
- Validasi input, hak akses, dan batas cabang diperiksa di server pada setiap aksi. Total, harga, dan diskon dihitung ulang di server.
- Perubahan stok, pembayaran, dan jurnal satu transaksi disimpan dalam satu database transaction.
- Status dokumen DRAFT, POSTED, VOID. Dokumen POSTED tidak diedit atau dihapus; batalkan dengan void dan jurnal pembalik.
- Waktu disimpan UTC; tampilan dan batas hari mengikuti zona waktu cabang.
- Hak akses berbentuk `menu.aksi` (view, create, update, delete). Menu baru ditambah di `permissions.ts`.
- File `"use server"` hanya boleh mengekspor fungsi async (konstanta ditaruh di `src/lib`).
- Jangan mengarang perilaku iPOS: bila tidak pasti tulis "perlu dicek di iPOS". Jangan mengarang nama library atau API.
- **Keamanan**: password di-hash; rahasia hanya di `.env` yang tidak masuk Git. Jangan pernah meminta isi `.env`, password, atau database iPOS. Sebelum commit, `git status` tidak boleh menampilkan `.env`.
- Cara kerja dengan pemilik: satu tugas kecil per balasan, berkas **lengkap dengan lokasi dan penanda BARU/GANTI**, lalu daftar verifikasi (perintah dan uji manual) dan minta keluarannya. Balasan pertama tiap modul **tanpa kode**: tabel fitur, usulan schema, maksimal 5 pertanyaan, daftar tugas dengan estimasi. Pemilik berkata "lanjut" untuk tugas berikutnya. Jawaban pertanyaan aturan disesuaikan dengan iPOS, bila tidak bisa dicek pakai default yang ditandai belum diverifikasi.
- Di Claude Code asisten menjalankan sendiri `tsc`, lint, build, dan skrip uji. Pemilik membalas "commit, lanjut"; asisten lalu commit tugas itu dan mengerjakan tugas berikutnya. Push dilakukan pemilik.

## 6. Keputusan penting
- HPP FIFO (`StockLayer`, `StockLayerUsage`). Penjualan boleh membuat stok minus; kekurangan memakai `Item.costPrice` dengan `layerId` kosong.
- `StockMovement.cost` = per satuan dasar (6 desimal); `value` = total bertanda, itulah angka jurnal.
- Posting ganda dicegah `StockPosting` (kunci per dokumen) dan `Journal @@unique([refType, refNo])`. Satu dokumen satu jurnal; void memakai `refType` berakhiran `_VOID`; penyesuaian HPP `_SELISIH`.
- Penutupan stok minus saat barang masuk (default A, **[perlu dicek di iPOS]**): lapisan baru dikurangi sebesar kekurangan, selisih biaya dijurnal Dr/Kr HPP dan Persediaan.
- Void dan retur mengembalikan barang dengan biaya asal, ke lapisan asal bila tidak ada stok minus yang menunggu. Void barang masuk yang sudah terpakai ditolak. Retur beli dan retur jual bisa dibatalkan, kecuali barang retur jual sudah terpakai atau menutup stok minus **[perlu dicek di iPOS]**.
- Transfer gudang membawa biaya dan tanggal lapisan asal; dalam satu cabang langsung selesai dan tanpa jurnal.
- Saldo Awal Item: dokumen `OPENING`, jurnal Dr Persediaan, Kr kunci `SA_HPP`.
- Akun per item (5 FK opsional); kosong berarti Setting Perkiraan (`ITEM_PERS`, `ITEM_HPP`, `ITEM_JUAL`, `ITEM_JASA`, `ITEM_NONINVENTORY`).
- Harga dan diskon (Modul 3), semuanya sementara **[perlu dicek di iPOS]**: batas jumlah bertingkat memakai `minQty` tertinggi yang ≤ jumlah; hanya satu sumber diskon, urutan Promo > Grup-item > Grup > Item; maksimal 4 tingkat; level harga maksimal 10; pembulatan half-up hanya di akhir; promo global (bukan per cabang) dan hanya per item.
- Kasir (Modul 5), semuanya **[perlu dicek di iPOS]**: harga terkunci; kasir tidak bisa mengisi diskon baris maupun nota (permintaan pemilik 2026-12-13, server menolaknya untuk semua role), diskon hanya dari Item, Grup Pelanggan, dan Promo; `kasir.update` tidak dipakai; total tanpa pembulatan; pajak per cabang; stok kurang hanya peringatan, kecuali item berseri; maksimal 4 sales.
- Urutan kunci penjualan: kunci klien (`pos:<clientKey>`, mencegah simpan ganda), shift, stok, nomor. Kembalian hanya dari tunai; `Payment` tunai menyimpan nilai yang melunasi nota.
- Nontunai kasir memakai akun dari Bank (`debitAccountId`/`creditAccountId`) atau produk e-money.
- Pembatalan nota: hak `kasir.delete`, seluruh nota, stok dan jurnal dibalik, tunai keluar dari laci shift terbuka milik pembatal. Nontunai hanya dicatat (`Payment` arah `OUT`).
- Komisi sales kasir: total sebelum pajak dibagi rata x `commissionRate`, tanpa jurnal. Laporan komisi harus mengecualikan nota VOID.
- Customer display: jendela browser kedua dengan format teks; port serial tidak didukung.
- Pembelian (Modul 6), semuanya **[perlu dicek di iPOS]**: diskon mengurangi HPP, biaya lain menambah HPP menurut nilai barang, pajak terpisah; penerimaan tidak boleh melebihi pesanan, harga boleh diubah, satu faktur satu pesanan; status pesanan dihitung dari `fulfilledQty`, tidak disimpan.
- DP (`Payment` + `DepositUsage`) boleh beberapa kali sampai sebesar total pesanan; faktur mengusulkan sisa DP dan angkanya bisa diubah; sisa DP harus dikembalikan sebelum pesanan ditutup atau dibatalkan.
- Hutang tidak disimpan sebagai kolom: `payableOf` = total - pembayaran - DP - retur. Akun `RB_KREDIT` harus sama dengan `BELI_KREDIT`.
- Retur beli wajib dari faktur, tanpa draf, memotong hutang faktur itu dulu, kelebihannya kembali tunai atau bank; barang diambil dari lapisan faktur asal; stok tidak boleh minus; biaya lain yang tidak kembali masuk HPP.
- Harga pokok master mengikuti pembelian terakhir yang berlaku; harga jual dan `ItemUnit.cost` tidak berubah. Harga usulan = harga beli terakhir di cabang itu.
- Urutan kunci pembelian: kunci klien (`beli:<clientKey>`), retur, faktur, pesanan (`doc:<id>`), stok, nomor. Kode nomor: `OB` pesanan, `BL` faktur, `RB` retur.
- Penjualan (Modul 7), semuanya **[perlu dicek di iPOS]**: harga dan diskon otomatis seperti kasir, hanya `hargajual.update` yang boleh mengetik; harga pesanan terkunci saat diposting; kirim tidak boleh melebihi pesanan; faktur boleh dibayar sebagian dengan satu cara bayar; biaya lain masuk `JUAL_BIAYA`; DP sama seperti pembelian.
- Limit kredit: 0 berarti tidak boleh kredit; dihitung dari piutang semua cabang; terlampaui ditolak kecuali pemegang `limitkredit.update` mencentang persetujuan (tercatat). Jual kredit wajib pelanggan terdaftar.
- Piutang tidak disimpan sebagai kolom: `receivableOf`. Akun `RJ_KREDIT` harus sama dengan `JUAL_KREDIT`.
- Retur jual wajib dari faktur atau nota kasir, tanpa draf, ke gudang asal, memotong piutang dulu lalu kembali tunai atau transfer. Tunai dari akun `RJ_TUNAI`, tidak mengurangi laci shift. Biaya lain tidak dikembalikan. Penjualan yang punya retur berlaku tidak bisa dibatalkan.
- Komisi penjualan: (total - pajak - biaya lain) dibagi rata x `commissionRate`; retur mengurangi komisi.
- Urutan kunci penjualan back office: kunci klien (`jual:<clientKey>`), faktur, pesanan (`doc:<id>`), limit (`kredit:<customerId>`), stok, nomor. Kode nomor: `OJ` pesanan, `JL` faktur, `RJ` retur.
- Persediaan (Modul 8), semuanya **[perlu dicek di iPOS]**: item keluar dan transfer tidak boleh membuat stok minus; lawan jurnal memakai `IM_HPP`, `IK_HPP`, `OP_HPP`; dokumen disimpan sebagai draf dulu, lalu diposting.
- Transfer antar cabang: barang menunggu di gudang transit (`Warehouse.isTransit`, nonaktif, milik cabang pengirim) sampai penerima menerima atau menolak seluruhnya. Jurnal kedua cabang dibuat saat diterima lewat `TR_ANTAR` (kunci buatan sendiri, akunnya harus sama di kedua cabang). Sesudah diterima tidak bisa dibatalkan; penerima membuat transfer balik.
- Opname: satu lembar satu gudang, maksimal 500 barang, satu item satu baris. Stok sistem dicatat server saat jumlah fisik disimpan dan posting hanya menambahkan selisih, jadi penjualan boleh berjalan. Barang yang belum dihitung dikeluarkan dari lembar. Selisih lebih memakai harga pokok master. Mengisi lembar memakai `opname.create`.
- Stok minimum: stok cabang (tanpa transit) < `Item.minStock`. Mutasi stok memakai semua gudang termasuk transit, supaya nilai akhirnya sama dengan akun persediaan; transfer dan pembatalan terhitung masuk dan keluar.
- Kunci persediaan: kunci klien (`stok:<clientKey>`), dokumen (`stockdoc:<id>`), `terima-antar-cabang`, stok, nomor. Kode nomor: `IM` item masuk, `IK` item keluar, `TR` transfer, `OP` opname.
- Keuangan (Modul 9), semuanya **[perlu dicek di iPOS]**: dokumen langsung berlaku tanpa draf dan dikoreksi dengan pembatalan; satu pembayaran satu cara bayar, banyak faktur, potongan per faktur, hanya cabang yang sama, tanpa giro dan tanpa kelebihan bayar; potongan masuk `HU_POT` dan `PI_POT`.
- Pembatalan pelunasan = `Payment` berlawanan arah (`reversesId`, nomor berakhiran `-V`, alasannya di `note`). `payableOf` dan `receivableOf` sudah memperhitungkan potongan dan pembaliknya. Faktur yang punya pelunasan berlaku tidak bisa dibatalkan.
- Akun hutang, piutang, uang muka, dan persediaan (`controlAccounts`) ditolak di kas dan saldo awal perkiraan. Kas boleh minus; layar hanya memperingatkan. Pindah antar kas harus lewat Transfer Kas dan hanya dalam satu cabang.
- Saldo awal perkiraan: satu jurnal `SALDO_AWAL` per cabang, menyimpan berarti mengganti; selisih ke `HISTORICAL`. Saldo awal hutang dan piutang dicatat per faktur lama (`OPENING_PAYABLE`, `OPENING_RECEIVABLE`, `externalNo`) dan dilunasi seperti faktur biasa.
- Tutup periode: semua cabang sekaligus, berurutan, hanya bulan yang sudah lewat. Semua tanggal sampai periode terakhir terkunci, termasuk pembatalan dokumennya (`assertVoidable`). Bulanan menyimpan `ItemMonthlyBalance`; Desember ditutup lewat tutup tahun yang memindahkan laba rugi ke `LABATAHAN` (`TUTUP_TAHUN`). Hanya periode terakhir yang bisa dibuka lagi.
- Kunci keuangan: kunci klien (`bayar:`, `kas:`, `jurnal:<clientKey>`), faktur (`doc:<id>`, id naik), nomor. `PERIOD_LOCK` dipegang bersama oleh tiap transaksi dan sendirian oleh tutup periode. Kode nomor: `BH` bayar hutang, `BP` bayar piutang, `KASI`, `KASO`, `KASTR` kas, `SAH`, `SAP` saldo awal hutang dan piutang.
- Nomor seri (Modul 10), semuanya **[perlu dicek di iPOS]**: `Item.useSerial`; satu nomor per satuan dasar, wajib lengkap saat posting (draf boleh belum lengkap), unik per item, huruf besar; item berseri tidak bisa minus di mana pun termasuk kasir; HPP tetap FIFO, bukan biaya per nomor. Void dan retur mengembalikan nomor yang sama. Opname mengoreksi per nomor. Barang rakitan yang berisi komponen berseri ditolak.
- Poin (Modul 10), semuanya **[perlu dicek di iPOS]**: aturan global di `Setting` kunci `poin`, bawaannya mati; 1 poin tiap kelipatan nilai belanja (total tanpa pajak, biaya lain, dan bagian yang dibayar poin), dibulatkan ke bawah, hanya pelanggan terdaftar, kasir dan faktur termasuk kredit. Saldo tidak disimpan: jumlah `PointMovement`, berlaku di semua cabang. Tanpa masa berlaku.
- Tukar poin: potongan hanya di kasir (`Payment` metode `POINT`, dijurnal ke `KSR_POT`, kembali lewat `RJ_POT` saat retur), atau barang hadiah (dokumen `POINT_REDEEM` nomor `TP`, langsung berlaku, Dr `IK_HPP` Kr Persediaan, stok tidak boleh minus). Retur dan pembatalan membalik poin secara proporsional; saldo boleh minus karenanya dan tidak bisa ditukar sampai positif.
- Label barcode (Modul 10): Code 128; isi barcode = barcode satuan, atau kode item khusus satuan dasar; harga level 1 tanpa promo. Ukuran dalam mm: `ROLL` satu halaman cetak = satu baris label, `SHEET` satu halaman = satu lembar. Lebar garis dibulatkan ke titik printer (203 dpi rol, 600 dpi lembar), di bawah 0,19 mm diberi peringatan. Maksimal 2.000 label sekali cetak.
- Urutan kunci bila poin atau serial ikut: kunci klien, dokumen atau shift, poin (`poin:<customerId>`), stok, nomor dokumen, serial, nomor jurnal.
- Gambar item disimpan di database (JPEG/PNG/WebP, maks. 300 KB). Satu satuan dasar (konversi 1) per item, dijaga kode server.
- Desain mengikuti gaya halaman `nomor` milik pemilik (kelas `ipos-*`); pemilik sudah merestyle sebagian UI sendiri. Halaman baru wajib memakai bagian bersama di `components/list-parts.tsx`, format angka dan tanggal dari `lib/core/format.ts`, dan ikon dari `nav-icon.tsx`; keterangan dokumen memakai `Info`, bukan kalimat bertitik tengah.

## 7. Progres
- Modul 0 sampai 4 selesai, kecuali Modul 4 Tugas 11 (hitung ulang FIFO tanggal mundur).
- Modul 5 (Kasir) selesai, 12 tugas: schema, harga, shift, simpan nota, layar POS, tahan, pembayaran, struk, layar pelanggan, pembatalan, uji akhir.
- Modul 6 (Pembelian) selesai, 10 tugas: schema, hitungan, pesanan dan DP, faktur, retur, uji acak, layar pesanan, faktur, retur, history harga beli, uji akhir.
- Modul 7 (Penjualan) selesai, 10 tugas: schema, hitungan, pesanan dan DP, faktur dan limit kredit, retur, uji acak, layar pesanan dan penawaran, faktur, retur dan history harga jual, uji akhir.
- Modul 8 (Persediaan) selesai, 10 tugas: schema, item masuk dan keluar, opname, transfer, uji acak, layar item masuk dan keluar, layar transfer, layar opname, laporan stok minimum dan mutasi, uji akhir.
- Modul 9 (Keuangan) selesai, 12 tugas: schema, kunci periode, pelunasan, kas, saldo awal, tutup buku, uji acak, layar pembayaran, layar kas dan jurnal, layar saldo awal, layar tutup periode, uji akhir.
- Modul 10 (Fitur khusus) selesai, 12 tugas: schema dan mesin serial, serial di pembelian, penjualan, dan persediaan, riwayat serial, poin, tukar poin di kasir, hadiah, barcode dan ukuran label, cetak label, uji akhir. Naskah peragaannya dijalankan di Chrome dan angkanya cocok; barcode cetakan Chrome dibaca lagi dan sama dengan data.
- Perapian 2026-12-13 selesai: `src/lib` dan skrip uji dikelompokkan, berkas tak terpakai dihapus (termasuk `src.zip`, masih ada di riwayat Git), kode diformat Prettier, menu dan ikon ditata ulang, halaman transaksi dan halaman lama disamakan gayanya dengan halaman master. Diperiksa di Chrome: 61 halaman, 47 rincian dokumen, sebagian juga di ukuran HP dan mode gelap.
- Per 2026-12-13: `tsc`, lint, build, dan semua skrip uji lulus; naskah peragaan pembelian, penjualan, persediaan, dan keuangan dijalankan di Chrome dan angkanya cocok (penjualan kasir di naskah persediaan dan faktur beli di naskah keuangan dibuat lewat layanan, bukan layar); hak akses dan batas cabang kasir sampai keuangan diuji.

## 8. Masalah terbuka
- Kasir: printer, scanner, dan monitor kedua sungguhan belum dicoba. Selisih shift dan kas laci tidak dijurnal otomatis; dicatat lewat Kas Masuk atau Kas Keluar. Supervisor belum bisa menutup shift kasir lain. Uang retur nota kasir tidak mengurangi hitungan laci (kasir mencatat kas keluar sendiri). Biaya MDR QRIS/kartu belum dicatat.
- Pembelian: pesanan belum bisa dicetak; rakitan tidak bisa dibeli; barang konsinyasi belum dibedakan. Bila satu-satunya faktur sebuah item dibatalkan, harga pokok masternya tetap dari faktur itu.
- Penjualan: faktur belum bisa dicetak; penawaran memakai nomor pesanan, tanpa masa berlaku, dan dari draf belum mengikat harga; promo otomatis tetap memotong harga yang diketik manual (isi diskon 0 untuk menolaknya); `Salesperson.commissionAmount` dan `ItemUnit.salesCommission` belum dipakai. Belum dicoba di browser: DP transfer, bayar kartu.
- Persediaan: kiriman antar cabang belum bisa diterima sebagian; dokumen persediaan dan lembar hitung opname belum bisa dicetak; stok minimum berlaku sama untuk semua cabang. Lembar opname 500 barang lambat di `npm run dev`, tetapi cepat di hasil build.
- Fitur khusus: printer label sungguhan dan pemindaian dengan alat sungguhan belum dicoba; role selain admin perlu dicentang hak `serial`, `poin`, `tukarpoin`, `label`; `SerialHistory` tidak menyimpan pengguna (dilihat dari dokumennya); poin belum bisa dipakai di faktur penjualan; barcode 13 angka di label 33 mm hampir selebar label.
- Keuangan: role selain admin perlu dicentang hak barunya (`bayarhutang`, `bayarpiutang`, `kasmasuk`, `kaskeluar`, `kastransfer`, `saldoakun`, `saldohutang`, `saldopiutang`, `tutupbuku`); Setting Perkiraan tiap cabang perlu `HU_POT`, `PI_POT`, `HISTORICAL`, `LABATAHAN`. Jurnal manual masih boleh menyentuh akun hutang, piutang, dan persediaan (hanya diberi peringatan). Membuka lagi bulan tidak meninggalkan catatan siapa yang membuka. Retur atas faktur yang dilunasi dengan potongan mengembalikan uang sebesar nilai retur penuh. Bukti kas dan pembayaran belum bisa dicetak.
- Pindah cabang belum ada di menu; buka `/pilih-cabang` atau masuk ulang.
- Nama "iPos Web" di menu, login, judul tab, dan footer melanggar aturan merek di bagian 1; menunggu nama pengganti dari pemilik.
- Hosting harus mengizinkan ekstensi PostgreSQL `pg_trgm`.
- **Hitung ulang FIFO untuk tanggal mundur belum ada (Modul 4 Tugas 11).** Sementara, transaksi stok yang tanggalnya lebih awal dari transaksi stok lain pada item dan gudang yang sama ditolak dengan pesan jelas. Penutupan stok minus tidak memperbarui `DocumentLine.cost` penjualan lama (hanya jurnal penyesuaian).
- Belum terverifikasi di iPOS: aturan diskon dan pembulatan, batas jumlah bertingkat, level harga maksimal, komisi (persen atau nominal), 62 label kunci perkiraan, promo per jenis atau merek dan nominal, pelanggan dan supplier per cabang.
- Sisa lama: kode `SA` belum tampil di layar Nomor Transaksi; `/item/cari` belum ada di menu.
- Tampilan `app-shell.tsx` dan `item/page.tsx` diubah atas permintaan pemilik (2026-12-13). Bila pemilik mengubahnya lagi, pakai versi terbaru di repo.
- `test-cari` bisa melaporkan LAMBAT tepat setelah `isi` 20.000 item; jalankan `uji` sekali lagi sebelum menyimpulkan.

## 9. Tugas berikutnya (urut prioritas)
1. Pemilik memeriksa aturan bertanda **[perlu dicek di iPOS]** dan mencoba printer bila ada.
2. Modul 11, Laporan. Pemilik mengirim prompt modul; balasan pertama tanpa kode.
3. Jadwal berikutnya: Modul 11 Laporan (22 Des), 12 Utilitas (23), 13 Final (24).
4. Laporan Modul 11 bisa memakai kerangka `persediaan/report.tsx`, `openBills`, dan `ItemMonthlyBalance`. Laba rugi harus mengecualikan jurnal `TUTUP_TAHUN` dan `TUTUP_TAHUN_VOID`. Tanggal mundur stok tetap ditolak sampai Modul 4 Tugas 11 selesai.
5. Penyangga 25 sampai 31 Des: Modul 4 Tugas 11, verifikasi aturan terhadap iPOS, rapikan tampilan, promo per jenis atau merek dan nominal bila waktu ada.
6. Peringatan jujur: kesamaan penuh dengan iPOS kecil kemungkinannya; prioritaskan alur inti (kasir, pembelian, penjualan, stok, laporan).