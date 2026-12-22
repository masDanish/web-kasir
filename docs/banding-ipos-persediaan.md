# Perbandingan Persediaan dengan iPOS 4.0.9.0

Dicek 22 Desember 2026 dengan membuka semua layar menu Persediaan di iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan): Daftar dan formulir Item Masuk, Item Keluar, Transfer, Stok Opname, Saldo Awal Item, Stok Minimum, dan Mutasi Item. Tidak ada data yang disimpan di iPOS; semua formulir dibatalkan.

Jawaban pemilik atas lima pertanyaan (2026-12-22, "sesuaikan saja dengan ipos"), ditafsirkan sebagai: (1) Edit dokumen tersimpan = batalkan lalu draf baru, karena dokumen terposting tidak pernah diedit langsung; (2) item keluar barang rakitan mengeluarkan komponennya; (3) opname pindai per barang langsung diposting, Data Opname per barang, Hapus Opname = batalkan, lembar opname tetap ada; (4) saldo awal tetap per gudang, ditambah Hapus Saldo Awal; (5) daftar bawaan 7 hari terakhir.

## Daftar dokumen (Item Masuk, Item Keluar, Transfer, Opname)

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Kata kunci | Pencarian nomor dan keterangan | Ada |
| Dept/Gudang | Saringan gudang (asal atau tujuan) | Ditambahkan 2026-12-22 |
| Tampilkan N hari terakhir, bawaan 7 | Saringan hari, bawaan 7 hari; "Semua tanggal" tetap bisa dipilih | Ditambahkan 2026-12-22 |
| Urutan | Terbaru, tanggal baru ke lama, tanggal lama ke baru, nomor | Ditambahkan 2026-12-22 |
| Kolom User Buat dan User Ubah | Pembuat, dan "diubah" oleh pengubah draf terakhir (`StockDocument.updatedById`) | Ditambahkan 2026-12-22 |
| Tambah | Buat (draf dulu, lalu posting) | Ada, sengaja berbeda: iPOS langsung menyimpan |
| Edit dokumen tersimpan | "Batalkan dan ubah": dokumen dibatalkan dengan jurnal pembalik, draf baru bernomor baru berisi data yang sama | Ditambahkan 2026-12-22 (jawaban 1); berbeda dari iPOS yang mengedit langsung |
| Hapus | Batalkan (alasan wajib), draf dihapus | Ada, sengaja berbeda |

## Formulir

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Item Masuk: nomor, tanggal, masuk ke, keterangan, Kode Akun | Nomor, tanggal, gudang, keterangan, akun lawan (kosong = Setting Perkiraan) | Ada |
| Baris kode, keterangan, jumlah, satuan, harga, total | Sama | Ada |
| Sub Total jumlah dan nilai | Kaki tabel "Jumlah barang N baris", total jumlah, dan total nilai, di formulir dan rincian | Ditambahkan 2026-12-22 |
| Hapus Detail | Hapus baris | Ada |
| Data Serial | Isian nomor seri | Ada |
| Item Keluar tanpa harga | Sama | Ada |
| Item Keluar: Data Rakitan | Barang rakitan boleh dipilih; yang keluar komponennya (FIFO tiap komponen), rincian menampilkan komponen di bawah barisnya | Ditambahkan 2026-12-22 (jawaban 2) **[perlu dicek di iPOS]**: rakitan berisi komponen berseri ditolak |
| Transfer: keluar dari, ke, kolom harga | Gudang asal, tujuan (gudang atau cabang lain), kolom harga pokok hanya dibaca | Kolom harga ditambahkan 2026-12-22; harganya ikut lapisan FIFO asal, tidak bisa diketik |
| Tanggal dengan jam | Tanggal saja; jam = saat posting | Sengaja berbeda |

## Stok Opname

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Pindai barang, stok buku, fisik, selisih, Simpan Opname langsung | Opname Pindai (`/persediaan/opname/pindai`): satu barang satu dokumen, langsung diposting; klik ganda tidak menghitung dua kali | Ditambahkan 2026-12-22 (jawaban 3) |
| Stok buku per tanggal opname | Stok buku saat disimpan; tanggal opname = hari ini | Berbeda: mesin opname mencatat stok saat dihitung supaya penjualan boleh berjalan |
| Tampil Data Opname: rentang tanggal, kata kunci, per barang | Data Opname (`/persediaan/opname/data`): tanggal, nomor, barang, gudang, buku, fisik, selisih, status | Ditambahkan 2026-12-22 |
| Hapus Opname | Hapus di Data Opname = batalkan opname barang itu; opname lembar berisi banyak barang dibatalkan dari lembarnya | Ditambahkan 2026-12-22 |
| Edit opname | - | Tidak ada di iPOS juga |
| Import Excel | Unggah lembar Excel ke lembar opname | Ada sejak 2026-12-16 |
| - | Lembar opname banyak barang (sampai 500), cetak lembar hitung | Tambahan aplikasi ini, tetap ada |
| Barang berseri | Dihitung lewat lembar opname supaya nomornya dicatat; opname pindai menolaknya | Sengaja berbeda |

## Saldo Awal Item

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Satu lembar per tanggal awal periode, gudang per baris | Dokumen per gudang | Tetap (jawaban 4) |
| Simpan | Simpan draf lalu posting | Ada |
| Hapus Saldo Awal | Hapus saldo awal: semua saldo awal item cabang ini sekaligus; draf dihapus, yang terposting dibatalkan dengan jurnal pembalik; ditolak seluruhnya bila ada barang yang sudah terpakai atau periodenya ditutup | Ditambahkan 2026-12-22 |
| Import Excel | Unggah lembar Excel | Ada sejak 2026-12-16 |

## Laporan

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Stok Minimum: item, jenis, gudang | Barang, jenis, gudang | Ada |
| Stok Minimum: supplier, urutan | Saringan supplier; urut nama, kode, kekurangan terbesar | Ditambahkan 2026-12-22 |
| Stok Minimum: dari item s/d item | Pencarian kode atau nama | Berbeda, perlu dicek apakah rentang kode dibutuhkan |
| Mutasi Item: gudang, jenis, urutan | Gudang, jenis, supplier; urut nama, kode, nilai akhir terbesar | Supplier dan urutan ditambahkan 2026-12-22 |
| Mutasi Item: periode bulan dan tahun, Proses Bulanan | Rentang tanggal bebas, dihitung langsung tanpa proses | Sengaja berbeda |
| Mutasi Item: kolom Rak | Rak tampil di stok minimum, belum di mutasi | Belum ada |
| Cetak | Cetak lewat browser | Ada |

## Yang belum atau sengaja tidak dibuat

- Dokumen terposting tidak diedit langsung (aturan proyek): Edit di iPOS diganti "Batalkan dan ubah", jejaknya tetap ada.
- Jam pada tanggal dokumen, rentang kode item di laporan, dan kolom Rak di mutasi belum ada.
- Isi rakitan yang keluar dan opname pindai dengan tanggal mundur **[perlu dicek di iPOS]**.
