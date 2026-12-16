# Perbandingan Master Data dengan iPOS 4.0.9.0

Dicek 16 Desember 2026 pada iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan) dengan membaca label layarnya. Isi pilihan (combo box), centang, dan judul kolom tabel tidak terbaca dengan cara ini.

## Sudah dibandingkan: Daftar Item dan Data Item

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Kata kunci, Cetak, Kartu Stok, Item Baru, Edit, Hapus | Daftar Item | Ada |
| Tipe Item, Urut berdasar | Saringan di Daftar Item | Ditambahkan 2026-12-16 |
| Dept. / Gudang di daftar | Kolom Stok dengan pilihan gudang | Ditambahkan 2026-12-16; arti saringannya perlu dicek di iPOS |
| Duplikasi | Tombol Duplikasi | Ditambahkan 2026-12-16; yang ikut disalin perlu dicek di iPOS |
| Data Umum: tipe, kode, nama, jenis, merek, rak, keterangan, satuan dasar, status jual | Formulir item | Ada |
| Data Umum: barcode, komisi sales | Formulir item baru, lalu Item > Satuan | Ditambahkan ke formulir 2026-12-16 |
| Satuan: konversi, barcode, harga pokok, komisi | Item > Satuan | Ada |
| Harga Jual: harga dan persen satuan dasar, pilihan harga jual | Formulir item baru, Item > Harga | Ada; isian cepat ditambahkan 2026-12-16 |
| Potongan Harga Jual, Grup Pelanggan | Item > Diskon | Ada |
| Lain-lain: stok minimum, supplier, gambar | Formulir item | Ada |
| Akunting: HPP, pendapatan jual, pendapatan jasa, persediaan, biaya non inventory | Formulir item | Ada |
| Data Pendukung Pajak: opsi barang/jasa, kode referensi Coretax | Formulir item | Ditambahkan 2026-12-16; belum dipakai di ekspor faktur pajak |
| Data Umum: Mata Uang | - | **Belum ada**, menyangkut semua transaksi (kurs, selisih kurs) |
| Data Umum: Dept / Gudang | - | **Belum ada**, artinya perlu dicek di iPOS |
| Satuan Salah: daftar konversi satuan yang salah | - | Tidak perlu; konversi yang salah sudah ditolak saat disimpan |
| Pilihan: Serial, Tidak dapat point | Memakai nomor seri, Tidak dapat poin | Ada; yang kedua ditambahkan 2026-12-16 |

## Sudah dibandingkan: daftar layar lain

Yang dibandingkan baru nama layar dan tombolnya. Isian formulir tambah atau ubahnya belum terbaca.

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Daftar Supplier, Daftar Pelanggan: tambah, edit, hapus, cari | Supplier, Pelanggan | Ada |
| Tombol Saldo Awal di keduanya | Tombol saldo awal di tiap baris | Ditambahkan 2026-12-16 |
| Datasheet Harga Jual Item: kata kunci, jenis, satuan, rak, merek, tipe harga, simpan, ekspor dan import Excel | Daftar Harga Jual | Ditambahkan 2026-12-16; import memakai menu Import Excel; saringan satuan dan pilihan urutan tidak ada |
| Daftar Wilayah, Daftar Sub Wilayah | Wilayah (wilayah induk) | Ada, satu layar |
| Daftar Sales, Satuan, Jenis, Merek, Bank, E-Money | Menu yang sama | Ada |
| Dept./Gudang | Gudang dan Cabang | Ada; beda dept dan gudang perlu dicek di iPOS |
| Disk. Periode: kode, aktif, prioritas, tanggal dan jam, jam berulang, hari, item dan satuan, 4 tingkat potongan | Promo | Ada |
| Barcode: pilih item, satuan, tipe harga, jumlah, ukuran label, preview | Cetak Barcode | Ada; desainer label bebas tidak ada, ukuran diatur lewat angka |
| Barcode: Print dari BarTender | - | **Belum ada**, perlu program BarTender |
| Kartu Stok: gudang, periode, saldo awal, total masuk dan keluar, saldo akhir, cetak | Kartu Stok Barang | Ada |
| Kartu Stok: Buka Transaksi | Nomor transaksi bisa diklik | Ditambahkan 2026-12-16 |
| Sandi: tabel angka 0 sampai 9 ke huruf, dipakai kolom sandi harga pokok di label | Sandi Harga Pokok dan bagian label "Sandi harga pokok" | Ditambahkan 2026-12-16 |

## Sudah dibandingkan: isian formulir

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Supplier: kode, nama, alamat lengkap, kontak, rekening, keterangan, NPWP, jatuh tempo | Supplier | Ada |
| Supplier dan Pelanggan: jatuh tempo "0 = mengacu pada pengaturan" | Pengaturan Umum, jatuh tempo pembelian dan penjualan | Ditambahkan 2026-12-16 |
| Pelanggan: data diri, rekening, tanggal lahir, grup, wilayah dan sub wilayah, sales, limit jumlah piutang | Pelanggan | Ada |
| Pelanggan: Limit Hari Piutang | Limit hari piutang | Ditambahkan 2026-12-16; umur dihitung dari tanggal faktur, perlu dicek di iPOS |
| Pelanggan: Sales Kordinator | Sales koordinator | Ditambahkan 2026-12-16; hanya dicatat, pengaruhnya ke komisi perlu dicek di iPOS |
| Pelanggan: "0 = tanpa limit" di bawah kedua limit | Batas kredit 0 = tanpa limit | Disamakan 2026-12-16 (di iPOS kredit 29.000 diterima untuk pelanggan berlimit jumlah 0) |
| Pelanggan: Tipe Potongan (Pot. Grup Per Item, Pot. Grup Per Faktur, Pot. Daftar Item) | Pelanggan, tipe potongan grup | Disamakan 2026-12-16, lihat percobaan di bawah |
| Sales: data diri dan rekening | Sales | Ada |
| Sales: Sistem Komisi (Tidak Aktif, Perbarang Harga Jual, Total Faktur, Per Item) dengan Prosentase atau Nominal | Sales, sistem komisi | Disamakan 2026-12-16, lihat percobaan di bawah |
| Dept/Gudang: kode, keterangan, alamat, telepon, fax | Gudang | Ada; fax ditambahkan 2026-12-16 |
| Dept/Gudang: fungsi | Cabang dan Gudang dipisah | Ada, susunannya berbeda |
| Dept/Gudang: Copy Setting Akuntansi dari | Tambah Cabang, pilihan cabang asal | Ditambahkan 2026-12-16 |
| Mata Uang di supplier, pelanggan, dan sales | - | **Belum ada** |

| Grup Pelanggan: potongan dan level harga | Grup Pelanggan | Ada |
| Point: tukar hadiah atau menjadi potongan, masa pengumpulan, masa tukar, masa berlaku per transaksi | Aturan Poin & Hadiah | Ada; masa-masanya ditambahkan 2026-12-16. Kalimat poin di struk belum bisa diubah, dan pelanggan umum tidak bisa mendapat poin |

## Percobaan di iPOS (16 Desember 2026)

Faktur jasa 3 x 10.000, potongan baris 10% (27.000), potongan nota 2.000, pajak 12% (3.000), biaya lain 1.000 ditambah ke total: total akhir 29.000.

| Sistem komisi | Nilai | Komisi | Artinya |
| --- | --- | ---: | --- |
| Perbarang Harga Jual | 10% | 2.700 | nilai baris setelah potongan baris |
| Total Faktur | 10% | 2.900 | total akhir; 2.500 tanpa pajak dan biaya, 2.800 dengan pajak |
| Per Item | komisi item 500 | 1.500 | komisi item x jumlah |
| Tidak Aktif | diketik | 777 | bebas |


Tipe Potongan, pelanggan di grup berpotongan 10% dan item yang punya potongan 7% untuk grup itu, jual 3 x 10.000:

| Tipe | Potongan baris | Potongan nota | Total |
| --- | ---: | ---: | ---: |
| Pot. Grup Per Item | 10% | 0 | 27.000 |
| Pot. Grup Per Faktur | 0 | 10% | 27.000 |
| Pot. Daftar Item | 7% | 0 | 27.900 |

Catatan komisi:

- Keempatnya sales di faktur yang sama; tidak ada yang dibagi.
- Nominal, faktur 3 barang: Perbarang Rp100 menjadi 300, Total Faktur Rp1.000 tetap 1.000.
- Formulir Retur Penjualan memakai rumus yang sama atas nilai returnya: 1 barang menjadi 100, 1.000, dan 500.
- Proses Bulanan di iPOS menghitung persediaan dan membuat jurnal, boleh diulang kapan saja; jurnal baru terlihat di Neraca Saldo sesudahnya. Di web jurnal langsung dibuat dan tutup bulan mengunci periode.
- Jurnal faktur itu: debit Piutang 29.000, Potongan Jual 2.000, Biaya 1.000, Komisi Penjualan 7.877; kredit Pendapatan Jasa 28.000, PPN Keluaran 3.000, Kas Kecil 8.877 (komisi dan biaya). Di web komisi dijurnal sama sejak 2026-12-16, sebagai jurnal tersendiri di samping jurnal fakturnya.

## Belum dibandingkan

Formulir wilayah, sub wilayah, bank, dan e-money; isi kotak pilihan yang tidak disebut di atas.
