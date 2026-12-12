# CLAUDE.md: Web Kasir (POS) meniru iPOS 4

Terakhir diperbarui: 2026-12-12. Tanda **[perlu dicek]** berarti belum terverifikasi.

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

## 3. Struktur dan arsitektur
- `src/app/<modul>/`: halaman. Pola: `page.tsx` (ekspor bawaan = `AppShell` + `<Suspense>` + komponen async `Isi`), `actions.ts` (`"use server"`), `form.tsx`, `baru/`, `[id]/ubah/`. `params` dan `searchParams` adalah Promise.
- Halaman master (Modul 2): supplier, pelanggan, grup, wilayah, sales, satuan, jenis, merek, bank, emoney, gudang, daftar-akun, perkiraan, pengguna, role, perusahaan, nomor, `cetak/[master]` (cetak daftar, `reports.ts`), login, pilih-cabang, ditolak.
- Modul 3: `item/` (+ satuan, harga, diskon, rakitan, foto, cari), `promo/`, `api/item/cari`.
- Modul 4: `saldo-awal/`, `kartu-stok/`, `jurnal/`.
- `src/components/`: app-shell (menu samping, sudah direstyle pengguna), action-form, data-table, field, print-button, item-image, dan komponen gaya baru pengguna (page-intro, row-actions, status-badge, skeleton). Kelas CSS `ipos-*` (card, table, btn, form-grid, field).
- `src/lib/` inti: `auth.ts` (`requirePermission`, `can`), `session.ts`, `permissions.ts` (MENUS x ACTIONS), `prisma.ts`, `numbering.ts` (`nextNumber`), `paging.ts`, `account-keys.ts` (kunci Setting Perkiraan).
- `src/lib/` harga dan item (Modul 3): `pricing.ts` (`computeLine`), `discount.ts`, `promo.ts`, `assembly.ts`, `item*.ts`.
- `src/lib/` mesin stok dan jurnal (Modul 4), satu-satunya jalan mengubah stok:
  - `journal.ts` (`postJournal`, `reverseJournal`, `reverseJournalById`, `mappedAccounts`, `assertPeriodOpen`), `lock.ts` (kunci advisory).
  - `stock.ts` (`postStockIn`, `postStockOut`, `verifyBalances`, `verifyLayers`), `stock-return.ts` (`postStockReturn`, `voidStock`), `stock-transfer.ts`, `stock-journal.ts` (penyesuaian HPP), `stock-card.ts`, `opening.ts`, `journal-view.ts`.
- `prisma/schema.prisma` (schema v3 + blok Modul 3 dan 4), `prisma/test-*.ts` (skrip uji ke database).

## 4. Perintah penting
- Jalankan: `npm run dev`. Build: `npm run build`. Lint: `npm run lint`. Tipe: `npx tsc --noEmit`.
- Prisma (selalu dengan config): `npx prisma validate --config prisma7.config.ts`, `npx prisma migrate dev --name <nama> --config prisma7.config.ts`, `npx prisma generate --config prisma7.config.ts`.
- Uji: `npx tsx prisma/<berkas>.ts`. Murni: test-harga, test-promo, test-rakitan, test-gambar. Database: test-item, test-cari, test-journal (di proyek bernama ini, bukan test-jurnal), test-stok, test-fifo, test-tutup, test-void, test-transfer, test-kartu, test-jurnal-balik, test-modul4. Data uji berawalan `UJI3`/`UJI4` dihapus otomatis. Sisa data `DMY` dibersihkan dengan `test-cari.ts hapus`.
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
- Lingkungan asisten tidak punya jaringan: tidak bisa menjalankan npm, tsc, Next, atau Prisma di proyek. Semua hasil uji datang dari pemilik.

## 6. Keputusan penting
- HPP FIFO (`StockLayer`, `StockLayerUsage`). Penjualan boleh membuat stok minus; kekurangan memakai `Item.costPrice` dengan `layerId` kosong.
- `StockMovement.cost` = per satuan dasar (6 desimal); `value` = total bertanda, itulah angka jurnal.
- Posting ganda dicegah `StockPosting` (kunci per dokumen) dan `Journal @@unique([refType, refNo])`. Satu dokumen satu jurnal; void memakai `refType` berakhiran `_VOID`; penyesuaian HPP `_SELISIH`.
- Penutupan stok minus saat barang masuk (default A, **[perlu dicek di iPOS]**): lapisan baru dikurangi sebesar kekurangan, selisih biaya dijurnal Dr/Kr HPP dan Persediaan.
- Void dan retur mengembalikan barang dengan biaya asal, ke lapisan asal bila tidak ada stok minus yang menunggu. Void barang masuk yang sudah terpakai ditolak, void dokumen retur ditolak **[perlu dicek di iPOS]**.
- Transfer gudang membawa biaya dan tanggal lapisan asal; tanpa jurnal (akun persediaan melekat pada item); hanya dalam satu cabang **[perlu dicek di iPOS]**.
- Saldo Awal Item: dokumen `OPENING`, jurnal Dr Persediaan, Kr kunci `SA_HPP`. Item berseri belum didukung.
- Akun per item (5 FK opsional); kosong berarti Setting Perkiraan (`ITEM_PERS`, `ITEM_HPP`, `ITEM_JUAL`, `ITEM_JASA`, `ITEM_NONINVENTORY`).
- Harga dan diskon (Modul 3), semuanya sementara **[perlu dicek di iPOS]**: batas jumlah bertingkat memakai `minQty` tertinggi yang ≤ jumlah; hanya satu sumber diskon, urutan Promo > Grup-item > Grup > Item; maksimal 4 tingkat; level harga maksimal 10; pembulatan half-up hanya di akhir; promo global (bukan per cabang) dan hanya per item.
- Gambar item disimpan di database (JPEG/PNG/WebP, maks. 300 KB). Satu satuan dasar (konversi 1) per item, dijaga kode server.
- Desain mengikuti gaya halaman `nomor` milik pemilik (kelas `ipos-*`); pemilik sudah merestyle sebagian UI sendiri.

## 7. Progres
- Modul 0 sampai 2 (fondasi, login/sesi/cabang/hak akses, master data) sudah dikirim; uji Modul 2 (A sampai I) dan `build` **[perlu dicek]**.
- Modul 3 (Item) selesai dibuat, 12 tugas. `test-harga` lulus (dilaporkan pemilik). Uji lain, `tsc`, dan uji manual **[perlu dicek]**.
- Modul 4 (mesin stok dan jurnal): Tugas 1 sampai 10 dan 12 sudah dikirim (schema, pembuat jurnal, barang masuk, FIFO keluar, penutupan stok minus, void dan retur, transfer, layar Saldo Awal, Kartu Stok, layar Jurnal, uji akhir `test-modul4.ts`).
- Hasil uji terkonfirmasi: hanya `test-journal.ts` (lulus, sebelum `reverseJournalById` ditambah, perlu dijalankan ulang). Uji stok lain belum dilaporkan.

## 8. Masalah terbuka
- Hasil `tsc`, `npm run build`, dan semua uji Modul 3 dan 4 belum dilaporkan **[perlu dicek]**.
- **Hitung ulang FIFO untuk tanggal mundur belum ada (Modul 4 Tugas 11).** Sementara, transaksi stok yang tanggalnya lebih awal dari transaksi stok lain pada item dan gudang yang sama ditolak dengan pesan jelas. Penutupan stok minus tidak memperbarui `DocumentLine.cost` penjualan lama (hanya jurnal penyesuaian).
- Belum terverifikasi di iPOS: aturan diskon dan pembulatan, batas jumlah bertingkat, level harga maksimal, komisi (persen atau nominal), 62 label kunci perkiraan, promo per jenis atau merek dan nominal, pelanggan dan supplier per cabang.
- Sisa lama: belum ada dialog konfirmasi hapus, Posting, dan Void; dashboard "hari ini" memakai waktu server; kode `SA` belum tampil di layar Nomor Transaksi; menu Saldo Awal, Kartu Stok, dan Jurnal harus ditambah manual di `app-shell.tsx`; `/item/cari` belum ada di menu; pelanggan umum untuk Kasir belum ada; indeks pg_trgm hanya bila pencarian lambat.
- Menu `app-shell.tsx` dan `item/page.tsx` pemilik berbeda dari kiriman asisten; jangan menimpa tanpa meminta berkas terbaru.
- Layar Saldo Awal, Kartu Stok, dan Jurnal belum dilihat di browser; halamannya memakai kelas `ipos-*` sehingga bisa berbeda dari gaya baru pemilik.

## 9. Tugas berikutnya (urut prioritas)
1. Pemilik menjalankan `tsc`, `build`, dan semua uji, lalu melaporkan keluarannya. Perbaiki bila ada yang gagal. Pastikan `git status` tanpa `.env`, lalu commit.
2. Modul 5, Kasir (15 sampai 16 Des). Pemilik mengirim berkas prompt Modul 5; balasan pertama tanpa kode.
3. Jadwal berikutnya: Modul 6 Pembelian (17 Des), 7 Penjualan (18), 8 Persediaan (19), 9 Keuangan (20), 10 Fitur khusus (21), 11 Laporan (22), 12 Utilitas (23), 13 Final (24).
4. Saat Modul 6: kolom tanggal faktur bawaan "sekarang"; tanggal mundur ditolak sampai Tugas 11 selesai.
5. Penyangga 25 sampai 31 Des: Modul 4 Tugas 11, verifikasi aturan terhadap iPOS, rapikan tampilan, promo per jenis atau merek dan nominal bila waktu ada.
6. Peringatan jujur: kesamaan penuh dengan iPOS kecil kemungkinannya; prioritaskan alur inti (kasir, pembelian, penjualan, stok, laporan).