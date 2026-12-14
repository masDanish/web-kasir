# Naskah peragaan Kasir (sekitar 10 menit)

Angka di bawah dihitung dari data contoh (`CTH...`) pada stok awal, tanpa pajak, promo berlaku sampai 31 Desember 2026.

## Persiapan

1. `npx tsx prisma/data-contoh.ts` (aman diulang, stok tidak ditambah dua kali).
2. `npm run build`, lalu `npm run start`. Masuk dengan akun berhak penuh, pilih Cabang Utama.
3. **Pengaturan Kasir**: pajak "Tanpa pajak", lebar kertas 58 mm, cetak otomatis aktif.
4. Catat stok CTH001 di **Kartu Stok Barang** (awal: 240).

## 1. Tidak bisa jual tanpa shift

1. Buka **Kasir**. Layar menolak: "Shift belum dibuka".
2. **Shift Kasir**: modal awal `100000`, buka shift, kembali ke Kasir.

## 2. Penjualan lengkap dengan keyboard

| Ketik atau tekan | Yang ditunjukkan |
| --- | --- |
| `2*CTH001` Enter | Barang bergambar, 2 x 4.000 = 8.000 |
| `10*CTH004` Enter | Harga bertingkat: 3.500 menjadi 3.300, jumlah 33.000 |
| `4*CTH008` Enter | Promo otomatis 10+5, jumlah 15.390 |
| `10*CTH002` Enter | Tanpa promo: 50.000. Kolom diskon hanya menampilkan, kasir tidak bisa mengisinya |
| `F7` lalu `andi` Enter; ulangi `budi`, `citra`, `dewi` | Empat sales dalam satu nota |
| **Layar pelanggan** | Jendela kedua menampilkan barang dan total |

Total nota: **106.390**.

## 3. Tahan dan lanjutkan

1. `Ctrl+S`, ketik `Meja 1`, Enter. Keranjang kosong.
2. `Ctrl+O`, Enter. Isi nota kembali utuh, termasuk keempat sales.

## 4. Bayar gabungan

1. `F10`, lalu `F3` (QRIS), ketik `50000`.
2. `F2`, ketik `100000`, tekan Enter dua kali dengan cepat.
3. Kembalian **43.610**, hanya dari uang tunai. Hanya satu nota yang tersimpan.
4. Jendela cetak struk muncul. Enter untuk transaksi baru.

## 5. Pelanggan grosir

1. `F3`, ketik `makmur`, Enter. Lalu `2*CTH005` Enter.
2. Harga 78.000 menjadi 75.000 (level 2), diskon grup 3%, total **145.500**.
3. `F10`, `F9` (uang pas), Enter.

## 6. Stok kurang tidak menghalangi

1. `3*CTH009` Enter. Stok hanya 2, peringatan muncul, tetapi `F10` tetap bisa dipakai.
2. Tidak perlu dibayar: klik **Kosongkan**, lalu **Kosongkan** lagi di dialog. Enter di dialog itu berarti Batal, supaya keranjang tidak terhapus tanpa sengaja.

## 7. Batalkan nota

1. **Nota Kasir**, buka **Rincian** nota 106.390, isi alasan, centang, **Batalkan nota**.
2. **Kartu Stok Barang**: stok CTH001 kembali 240.
3. **Jurnal**: ada jurnal penjualan dan jurnal pembaliknya.

## 8. Tutup shift

Kas seharusnya **245.500**: modal 100.000 + nota grosir 145.500 (nota 106.390 sudah dikembalikan).
Isi uang fisik `245000` untuk memperlihatkan selisih "Kurang 500".

## Yang perlu dikatakan jujur bila ditanya

- Customer display berupa jendela browser di monitor kedua. Perangkat lewat port serial belum didukung.
- Printer, scanner, dan monitor kedua sungguhan belum pernah dicoba.
- Selisih kas saat tutup shift tidak dijurnal otomatis; dicatat lewat Kas Masuk atau Kas Keluar.
- Membatalkan nota berlaku untuk seluruh nota. Retur sebagian barang lewat Retur Penjualan.
