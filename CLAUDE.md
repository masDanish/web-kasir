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
- Akibat lain `cacheComponents`: halaman yang ditinggalkan disimpan tersembunyi beserta isiannya dan muncul lagi saat alamatnya dibuka. `components/fresh-page.tsx` (dipakai `AppShell` dan `/kasir`) membuangnya; halaman berformulir di luar `AppShell` harus dibungkus `FreshPage` juga. Jangan memakai `id` HTML tetap di komponen formulir, pakai `useId`.

## 3. Struktur dan arsitektur
- `src/app/<modul>/`: halaman. Pola: `page.tsx` (ekspor bawaan = `AppShell` + `<Suspense>` + komponen async `Isi`), `actions.ts` (`"use server"`), `form.tsx`, `baru/`, `[id]/ubah/`. `params` dan `searchParams` adalah Promise.
- Halaman master (Modul 2): supplier, pelanggan, grup, wilayah, sales, satuan, jenis, merek, bank, emoney, gudang, daftar-akun, perkiraan, pengguna, role, perusahaan, nomor, `cetak/[master]` (cetak daftar, `reports.ts`), login, pilih-cabang, ditolak.
- Modul 3: `item/` (+ satuan, harga, diskon, rakitan, foto, cari), `promo/`, `api/item/cari`.
- Modul 4: `saldo-awal/`, `kartu-stok/`, `jurnal/`.
- Modul 5: `kasir/` (layar POS: `pos.tsx`, `cart-store.ts`, `pay-dialog.tsx`, `held.tsx`, `picker.tsx`), `kasir/{shift,nota,struk,display,pengaturan}`, `api/kasir/{cari,hitung,pilihan,tahan}`.
- Modul 6: `pembelian/{pesanan,faktur,retur,harga}`, dipakai bersama: `editor.tsx` (formulir pesanan dan faktur), `item-search.tsx`, `money-fields.tsx`, `run.ts` (hak akses, transaksi, dan pesan galat tiap aksi), `editor-data.ts`, `doc-totals.tsx`; `api/pembelian/{item,supplier,hitung,retur}`.
- Modul 7: `penjualan/{pesanan,faktur,retur,harga}` (`pesanan/[id]/cetak`, `?jenis=penawaran` untuk penawaran harga), dipakai bersama: `editor.tsx` (`SalesEditor`), `editor-data.ts`, `run.ts` (`runSales`); `api/penjualan/{item,pilihan,hitung,retur}`. Formulir retur beli dan jual sama: `pembelian/retur/return-form.tsx` (prop `side`).
- `src/components/`: app-shell (menu samping, sudah direstyle pengguna), action-form, data-table, field, print-button, item-image, dan komponen gaya baru pengguna (page-intro, row-actions, status-badge, skeleton). Kelas CSS `ipos-*` (card, table, btn, form-grid, field).
- `src/lib/` inti: `auth.ts` (`requirePermission`, `can`), `session.ts`, `permissions.ts` (MENUS x ACTIONS), `prisma.ts`, `numbering.ts` (`nextNumber`), `paging.ts`, `account-keys.ts` (kunci Setting Perkiraan).
- `src/lib/` harga dan item (Modul 3): `pricing.ts` (`computeLine`), `discount.ts`, `promo.ts`, `assembly.ts`, `item*.ts`.
- `src/lib/` mesin stok dan jurnal (Modul 4), satu-satunya jalan mengubah stok:
  - `journal.ts` (`postJournal`, `reverseJournal`, `reverseJournalById`, `mappedAccounts`, `assertPeriodOpen`), `lock.ts` (kunci advisory).
  - `stock.ts` (`postStockIn`, `postStockOut`, `verifyBalances`, `verifyLayers`), `stock-return.ts` (`postStockReturn`, `voidStock`), `stock-transfer.ts`, `stock-journal.ts` (penyesuaian HPP), `stock-card.ts`, `opening.ts`, `journal-view.ts`.
- `src/lib/` kasir (Modul 5): `pos-pricing.ts` dan `pos-catalog.ts` (hitung keranjang), `pos-sale.ts` (`postSale`), `pos-void.ts` (`voidSale`), `pos-held.ts`, `pos-settings.ts` (Setting `pos:<branchId>`), `receipt.ts`, `display-types.ts` (Setting `display-types`), `display-layout.ts`.
- `src/lib/` pembelian (Modul 6): `purchase-pricing.ts` (`computePurchase`), `purchase.ts` (isian, draf, uang), `purchase-order.ts` (PO dan DP), `purchase-invoice.ts` (`postInvoice`, `voidInvoice`, `payableOf`), `purchase-return.ts`, `purchase-catalog.ts` (harga beli terakhir per cabang).
- `src/lib/` penjualan (Modul 7): `sales-pricing.ts` (`priceSale`), `sales.ts` (draf), `sales-order.ts`, `sales-invoice.ts` (`postSalesInvoice`, `voidSalesInvoice`), `sales-return.ts` (`postSalesReturn`, `voidSalesReturn`), `receivable.ts` (`receivableOf`, `customerReceivable`, `checkCredit`), `commission.ts`, `sale-goods.ts`, `orders.ts` (status pesanan dan DP, dipakai juga pembelian).
- `prisma/schema.prisma` (schema v3 + blok Modul 3 sampai 7), `prisma/test-*.ts` (skrip uji ke database).

## 4. Perintah penting
- Jalankan: `npm run dev`. Build: `npm run build`. Lint: `npm run lint`. Tipe: `npx tsc --noEmit`.
- Prisma (selalu dengan config): `npx prisma validate --config prisma7.config.ts`, `npx prisma migrate dev --name <nama> --config prisma7.config.ts`, `npx prisma generate --config prisma7.config.ts`.
- Uji: `npx tsx prisma/<berkas>.ts`. Murni: test-harga, test-promo, test-rakitan, test-gambar, test-beli-hitung, test-jual-hitung. Database: test-cari, test-jurnal, test-stok, test-fifo, test-tutup, test-void, test-transfer, test-kartu, test-jurnal-balik, test-modul4, test-shift, test-kasir-harga, test-kasir, test-display, test-beli, test-jual, test-beli-acak dan test-jual-acak (campuran acak semua transaksi, menerima jumlah langkah dan benih; di bawah 240 langkah test-beli-acak bisa gagal karena ada langkah yang belum pernah berhasil). Data uji berawalan `UJI3`/`UJI4` dihapus otomatis. Sisa data `DMY` dibersihkan dengan `test-cari.ts hapus`.
- Data contoh kasir: `npx tsx prisma/data-contoh.ts` (kode `CTH...`, hanya database lokal, aman diulang). Naskah peragaan: `docs/peragaan-kasir.md`, `docs/peragaan-pembelian.md`, `docs/peragaan-penjualan.md`.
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
- Transfer gudang membawa biaya dan tanggal lapisan asal; tanpa jurnal (akun persediaan melekat pada item); hanya dalam satu cabang **[perlu dicek di iPOS]**.
- Saldo Awal Item: dokumen `OPENING`, jurnal Dr Persediaan, Kr kunci `SA_HPP`. Item berseri belum didukung.
- Akun per item (5 FK opsional); kosong berarti Setting Perkiraan (`ITEM_PERS`, `ITEM_HPP`, `ITEM_JUAL`, `ITEM_JASA`, `ITEM_NONINVENTORY`).
- Harga dan diskon (Modul 3), semuanya sementara **[perlu dicek di iPOS]**: batas jumlah bertingkat memakai `minQty` tertinggi yang ≤ jumlah; hanya satu sumber diskon, urutan Promo > Grup-item > Grup > Item; maksimal 4 tingkat; level harga maksimal 10; pembulatan half-up hanya di akhir; promo global (bukan per cabang) dan hanya per item.
- Kasir (Modul 5), semuanya **[perlu dicek di iPOS]**: harga terkunci; diskon manual butuh `kasir.update` dan menggantikan diskon otomatis; total tanpa pembulatan; pajak per cabang; stok kurang hanya peringatan; item berseri ditolak; maksimal 4 sales.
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
- Gambar item disimpan di database (JPEG/PNG/WebP, maks. 300 KB). Satu satuan dasar (konversi 1) per item, dijaga kode server.
- Desain mengikuti gaya halaman `nomor` milik pemilik (kelas `ipos-*`); pemilik sudah merestyle sebagian UI sendiri.

## 7. Progres
- Modul 0 sampai 4 selesai, kecuali Modul 4 Tugas 11 (hitung ulang FIFO tanggal mundur).
- Modul 5 (Kasir) selesai, 12 tugas: schema, harga, shift, simpan nota, layar POS, tahan, pembayaran, struk, layar pelanggan, pembatalan, uji akhir.
- Modul 6 (Pembelian) selesai, 10 tugas: schema, hitungan, pesanan dan DP, faktur, retur, uji acak, layar pesanan, faktur, retur, history harga beli, uji akhir.
- Modul 7 (Penjualan) selesai, 10 tugas: schema, hitungan, pesanan dan DP, faktur dan limit kredit, retur, uji acak, layar pesanan dan penawaran, faktur, retur dan history harga jual, uji akhir.
- Per 2026-12-13: `tsc`, lint, build, dan semua skrip uji lulus; 118 halaman dibuka di Chrome tanpa galat; naskah peragaan pembelian dan penjualan dijalankan di Chrome dan angkanya cocok; hak akses dan batas cabang kasir, pembelian, dan penjualan diuji dengan lima akun.

## 8. Masalah terbuka
- Kasir: printer, scanner, dan monitor kedua sungguhan belum dicoba. Selisih shift dan kas laci belum dijurnal (Modul 9). Supervisor belum bisa menutup shift kasir lain. Uang retur nota kasir tidak mengurangi hitungan laci (kasir mencatat kas keluar sendiri). Biaya MDR QRIS/kartu belum dicatat.
- Pembelian: pelunasan hutang belum ada (Modul 9); pesanan belum bisa dicetak; barang berseri dan rakitan tidak bisa dibeli; barang konsinyasi belum dibedakan. Bila satu-satunya faktur sebuah item dibatalkan, harga pokok masternya tetap dari faktur itu.
- Penjualan: pelunasan piutang belum ada (Modul 9); faktur belum bisa dicetak; penawaran memakai nomor pesanan, tanpa masa berlaku, dan dari draf belum mengikat harga; promo otomatis tetap memotong harga yang diketik manual (isi diskon 0 untuk menolaknya); `Salesperson.commissionAmount` dan `ItemUnit.salesCommission` belum dipakai. Belum dicoba di browser: DP transfer, bayar kartu.
- Nama "iPos Web" di menu, login, judul tab, dan footer melanggar aturan merek di bagian 1; menunggu nama pengganti dari pemilik.
- Hosting harus mengizinkan ekstensi PostgreSQL `pg_trgm`.
- **Hitung ulang FIFO untuk tanggal mundur belum ada (Modul 4 Tugas 11).** Sementara, transaksi stok yang tanggalnya lebih awal dari transaksi stok lain pada item dan gudang yang sama ditolak dengan pesan jelas. Penutupan stok minus tidak memperbarui `DocumentLine.cost` penjualan lama (hanya jurnal penyesuaian).
- Belum terverifikasi di iPOS: aturan diskon dan pembulatan, batas jumlah bertingkat, level harga maksimal, komisi (persen atau nominal), 62 label kunci perkiraan, promo per jenis atau merek dan nominal, pelanggan dan supplier per cabang.
- Sisa lama: dashboard "hari ini" memakai waktu server; kode `SA` belum tampil di layar Nomor Transaksi; `/item/cari` belum ada di menu.
- Menu `app-shell.tsx` dan `item/page.tsx` pemilik berbeda dari kiriman asisten; jangan menimpa tanpa meminta berkas terbaru.
- `test-cari` bisa melaporkan LAMBAT tepat setelah `isi` 20.000 item; jalankan `uji` sekali lagi sebelum menyimpulkan.

## 9. Tugas berikutnya (urut prioritas)
1. Pemilik memeriksa aturan bertanda **[perlu dicek di iPOS]** dan mencoba printer bila ada.
2. Modul 8, Persediaan. Pemilik mengirim prompt modul; balasan pertama tanpa kode.
3. Jadwal berikutnya: Modul 8 Persediaan (19 Des), 9 Keuangan (20), 10 Fitur khusus (21), 11 Laporan (22), 12 Utilitas (23), 13 Final (24).
4. Modul 8 memakai mesin Modul 4 (`postStockIn`, `postStockOut`, `stock-transfer.ts`) dan pola layar Modul 6 dan 7. Modul 9 memakai `payableOf`, `receivableOf`, dan `PaymentAllocation`. Tanggal mundur tetap ditolak sampai Modul 4 Tugas 11 selesai.
5. Penyangga 25 sampai 31 Des: Modul 4 Tugas 11, verifikasi aturan terhadap iPOS, rapikan tampilan, promo per jenis atau merek dan nominal bila waktu ada.
6. Peringatan jujur: kesamaan penuh dengan iPOS kecil kemungkinannya; prioritaskan alur inti (kasir, pembelian, penjualan, stok, laporan).