# Perbandingan Penjualan dengan iPOS 4.0.9.0

Dicek 22 Desember 2026 dengan membuka semua layar menu Penjualan di iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan): Pesanan Penjualan, Penjualan (faktur), Daftar Kasir, Retur Penjualan, Pembayaran Piutang, History Harga Jual, Point Transaksi, dan Pengaturan Umum (Umum 1, Umum 2, Penjualan). Tidak ada data yang disimpan di iPOS; semua formulir dibatalkan.

Jawaban pemilik atas lima pertanyaan (2026-12-22, "ikut usulan"): (1) Hapus = Batalkan, Ubah dokumen terposting = batalkan lalu draf baru; (2) akun Kredit dan Uang Muka tetap dari Setting Perkiraan; (3) dua kolom biaya tetap, masing-masing diberi akun; (4) Penentuan Harga Jual dari Pengaturan dibuat, bawaannya mati; (5) retur tanpa faktur tanpa sales.

## Layar dan isiannya

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Pesanan Penjualan: pelanggan, gudang, barang, potongan, pajak, biaya, DP, tanggal kirim, sales | Pesanan Penjualan | Ada |
| Pesanan: jenis Penjualan atau Konsinyasi (tidak aktif di iPOS) | - | **Belum ada**, sama dengan pembelian |
| Panel keterangan pelanggan (nama, alamat, kota, telepon, kontak, keterangan) | Panel di bawah isian kepala pesanan dan faktur, ditambah grup, limit, lama kredit, dan piutang berjalan | Ditambahkan 2026-12-22 |
| Sales: sampai 4 sales dengan komisi | Sampai 4 sales, komisi diketik untuk sales tanpa sistem komisi | Ada |
| Detail Item: potongan persen atau Rp | Pilihan % atau Rp/sat di tiap baris pesanan dan faktur (pemegang hak ubah harga jual) | Ditambahkan 2026-12-22 |
| Detail Item: history jual dan beli | Tautan History harga (jual, tersaring pelanggan) dan History beli | History beli ditambahkan 2026-12-22 |
| Lihat Harga: daftar harga per level | Tautan Lihat harga di kolom satuan: level, mulai jumlah, harga | Ditambahkan 2026-12-22 |
| Data Rakitan | Rincian rakitan tetap di menu Item | Tidak di formulir |
| Tombol item baru | Tombol Item baru (tab baru) | Ditambahkan 2026-12-22 |
| Sub Total jumlah item | Jumlah barang (baris dan total jumlah) di kaki formulir | Ditambahkan 2026-12-22 |
| Faktur: tombol akun di Potongan, Pajak, Biaya Lain | Akun potongan nota, akun pajak, akun biaya lain dan biaya ditanggung toko | Ditambahkan 2026-12-22 |
| Faktur: tombol akun di DP SO dan Kredit | - | Sengaja tetap dari Setting Perkiraan (jawaban 2) |
| Faktur: tombol akun Tunai | Pilihan Akun kas di baris pembayaran tunai saat posting | Ditambahkan 2026-12-22 |
| Biaya lain dan biaya ditanggung toko | Dua kolom tetap; biaya ditanggung toko boleh dibayar dari akun kas pilihan | Ditambahkan 2026-12-22 (jawaban 3) |
| Bayar: Tunai, Kredit, Kartu Debit/Kredit, E-Money | Pembayaran campuran sampai 10 baris | Ada |
| Faktur Pajak, Jatuh Tempo hari | Menu Faktur Pajak; jatuh tempo dari termin | Ada |
| Buka Laci | - | Tidak ada printer atau laci |
| Edit faktur tersimpan | Tombol "Batalkan dan ubah": faktur dibatalkan dengan jurnal pembalik, draf baru bernomor baru berisi data yang sama | Ditambahkan 2026-12-22 (jawaban 1); berbeda dari iPOS yang mengedit langsung |
| Hapus faktur tersimpan | Batalkan faktur (alasan wajib) | Ada, sengaja berbeda |
| Edit dan hapus pesanan tersimpan | Batalkan dan ubah, Batalkan pesanan | Ditambahkan 2026-12-22 |
| Daftar Pesanan: User Buat, User Ubah | "oleh ..., diubah ..." di daftar dan "Diubah oleh" di rincian pesanan dan faktur | Ditambahkan 2026-12-22 |
| DP pesanan: akun kas | Pilihan Akun kas saat terima atau kembalikan DP tunai | Ditambahkan 2026-12-22 |
| Daftar Kasir: Hanya Tampil Pending | Centang "Hanya tampil pending" di Nota Kasir | Ditambahkan 2026-12-22 |
| Retur Penjualan: masuk ke, pelanggan, no trs jual, pilih item retur | Retur dari faktur atau nota | Ada |
| Retur: sales | Retur dari faktur memakai sales fakturnya; retur tanpa faktur tanpa sales | Sengaja (jawaban 5) |
| Retur: Potongan, Pajak, Biaya Lain dengan akun | Retur dari faktur membalik pajak dan potongan ke akun pilihan faktur asal; retur tanpa faktur punya biaya lain dua cara, akun pajak, dan akun biaya | Ditambahkan 2026-12-22 |
| Retur: Tunai dengan akun, Potong Piutang | Uang kembali tunai boleh lewat akun kas pilihan; potong piutang faktur lain | Akun kas ditambahkan 2026-12-22 |
| Pembayaran Piutang: Kode Akun, Tunai/Cek-BG, Nomor | Pilihan Akun kas, BG/Cek | Akun kas ditambahkan 2026-12-22 |
| History Harga Jual, Point Transaksi | History Harga Jual, Poin | Ada |
| Pengaturan Umum 1: pemeriksaan stok 4 pilihan | Stok saat menjual | Ada |
| Umum 2: Pajak Pada Menu Penjualan | Pajak bawaan penjualan dan tarifnya; bawaan "sama dengan pajak kasir cabang" | Ditambahkan 2026-12-22 |
| Umum 2: Aktifkan Pilih Customer langsung tampil Sales | "Memilih pelanggan langsung mengisi sales pelanggan itu" | Ditambahkan 2026-12-22, bawaan mati |
| Penjualan: Penentuan Harga Jual dari Pengaturan, per pesanan, penjualan, kasir | Penentuan harga jual per menu: satu harga, per satuan, per level, per jumlah | Ditambahkan 2026-12-22, bawaan mati; cara hitungnya **[perlu dicek di iPOS]** |

## Aturan yang dipakai

- Akun pilihan diperiksa seperti di pembelian: aktif, bukan akun induk, bukan akun hutang, piutang, uang muka, atau persediaan; akun kas hanya untuk kas, akun lain bukan kas. Pesanan menolak akun pilihan.
- Kosong berarti Setting Perkiraan: potongan `JUAL_POT`, pajak `JUAL_PAJAK`, biaya `JUAL_BIAYA`, pembayar biaya ditanggung toko `BIAYA_POTONG`, tunai `JUAL_TUNAI`. Biaya lain dan biaya ditanggung toko memakai satu akun biaya yang sama.
- Retur tanpa faktur: biaya lain ditambahkan ke total berarti toko mengganti biaya pelanggan (didebit ke akun biaya atau `JUAL_BIAYA`); dibayar terpisah berarti keluar dari akun kas pilihan dan tidak ikut total **[perlu dicek di iPOS]**.
- Penentuan harga dari pengaturan: satuan yang belum punya harga sendiri memakai harga satuan dasar dikali isinya; harga yang diketik tetap menang.
- "Batalkan dan ubah" membawa harga, diskon, potongan, akun, sales, komisi yang diketik, dan nomor seri apa adanya, walau pengubah tidak punya hak harga. Semua syarat pembatalan tetap berlaku.

## Belum dicoba lewat layar

Layar baru paket ini belum dibuka di Chrome; yang diuji adalah skrip uji (`test-jual`, `test-retur-jual-bebas`, `test-pelunasan`, `test-ikut-ipos`) dan build.
