# Naskah peragaan Penjualan (sekitar 12 menit)

Angka di bawah dihitung dari data contoh (`CTH...`). Semua aturan yang bertanda **[perlu dicek di iPOS]** di `CLAUDE.md` masih sementara.

## Persiapan

1. `npx tsx prisma/data-contoh.ts` (aman diulang).
2. `npm run build`, lalu `npm run start`. Masuk dengan akun berhak penuh, pilih Cabang Utama.
3. "Toko Berkah Contoh" punya limit kredit 1.000.000 dan termin 14 hari. Angka piutang di naskah ini berlaku bila pelanggan itu belum punya piutang lain.
4. Isi nama dan alamat di **Pengaturan > Data Perusahaan**, supaya tercetak di penawaran.

## 1. Pesanan penjualan

**Penjualan > Pesanan Penjualan > Buat pesanan**.

1. **Pilih pelanggan**: ketik `berkah`, Enter.
2. Di **Tambah barang** ketik `mi`: gambar, harga, dan stok tiap item tampil. Hapus ketikannya.
3. Ketik `2000000001001` (barcode dus) Enter. Satuan dus terpilih sendiri, harga 96.000 terisi otomatis.
4. Jumlah `10` Enter, harga Enter, diskon `10+5` Enter. Jumlah baris: 820.800.
5. Ketik `CTH004` Enter, jumlah `20` Enter, Enter, Enter. Harganya turun sendiri menjadi 3.300 karena jumlahnya di atas 10. Jumlah baris: 66.000.
6. **Tambah sales**: `Andi`, lalu `Citra`. Bisa sampai 4 orang.
7. Pajak **Ditambahkan ke total**, tarif `11`. Total **984.348**.
8. **Simpan draf**.

## 2. Cetak sebagai penawaran harga

1. **Cetak penawaran**: judulnya Penawaran Harga. Klik **Cetak**, pilih printer atau simpan sebagai PDF.
2. **Ganti ke pesanan**: dokumen yang sama sebagai Pesanan Penjualan, bertanda DRAF.
3. Kembali ke rincian, **Posting pesanan**. Status: Menunggu pengiriman. Harga sekarang terkunci.

## 3. Uang muka (DP)

Isi `200000`, klik **Terima DP**. Sisa DP: 200.000. Selama masih ada sisa DP, pesanan tidak bisa ditutup atau dibatalkan.

## 4. Kirim sebagian

1. **Kirim barang**. Ubah dus menjadi `11`, **Simpan draf**: ditolak karena melebihi sisa pesanan.
2. Ubah dus menjadi `4`, mi menjadi `0`, biaya lain `15000`. Total **379.435,2**.
3. **Simpan draf**. DP 200.000 diusulkan sendiri, "Menjadi piutang: Rp179.435,2". Klik **Posting faktur**.
4. Komisi: Andi 1.641,6 dan Citra 3.283,2.
5. Buka pesanannya: **Dikirim sebagian**, dus dikirim 4 sisa 6.

## 5. Limit kredit

1. **Faktur Penjualan > Jual langsung**, pelanggan `berkah`, barang `CTH005` jumlah `12`. Total 936.000. **Simpan draf**.
2. Piutang sekarang 179.435,2, jadi faktur ini melewati limit 1.000.000. Pemegang hak melihat centang persetujuan; pengguna tanpa hak `limitkredit.update` ditolak.
3. Jangan dicentang. Isi bayar `200000`, cara bayar transfer: peringatannya hilang karena piutang menjadi di bawah limit. **Posting faktur**. Sisa piutang **736.000**.

## 6. Retur

1. Buka faktur pertama, **Retur barang**. Coba dus `5`: ditolak karena hanya 4 yang dijual.
2. Ubah menjadi `1`. Total retur **91.108,8**, seluruhnya memotong piutang. **Posting retur**.
3. Sisa piutang faktur pertama menjadi **88.326,4**.
4. Nota kasir juga bisa diretur: buka **Nota Kasir**, pilih nota, **Retur barang**.

## 7. History harga jual

**Penjualan > History Harga Jual**, barang `CTH001`: harga 96.000, diskon 10+5, harga bersih 82.080.

## 8. Pembatalan

1. Buka faktur pertama: belum bisa dibatalkan karena sudah punya retur.
2. Buka returnya, isi alasan, **Batalkan retur**. Sisa piutang kembali 179.435,2.
3. Batalkan faktur pertama. Pesanan kembali **Menunggu pengiriman** dan sisa DP kembali 200.000.
4. **Jurnal**: setiap pembatalan punya jurnal pembalik, jurnal lama tidak dihapus.

## Yang perlu dikatakan jujur bila ditanya

- Pelunasan piutang belum ada (menunggu Modul 9). Pembayaran baru bisa dicatat saat faktur diposting, satu cara bayar per faktur.
- Faktur penjualan belum bisa dicetak; yang bisa dicetak adalah pesanan, penawaran, dan struk kasir.
- Penawaran dari draf belum mengikat harga. Harga terkunci setelah pesanan diposting.
- Uang retur nota kasir tidak mengurangi hitungan laci shift.
- Barang bernomor seri belum bisa dijual.
