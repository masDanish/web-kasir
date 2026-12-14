# Naskah peragaan Utilitas (sekitar 15 menit)

Bagian 4 dan 5 mengganti isi database yang dipakai semua orang. Peragakan di komputer sendiri, bukan di server yang sedang dipakai berjualan. Beberapa aturan masih sementara, lihat tanda **[perlu dicek di iPOS]** di `CLAUDE.md`.

## Persiapan

1. Isi `BACKUP_SECRET` di `.env`. Nilainya dibuat sendiri dengan perintah berikut, minimal 32 karakter:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   Simpan salinannya di tempat aman. Tanpa nilai yang sama, berkas backup tidak bisa di-restore.
2. `npx prisma migrate deploy --config prisma7.config.ts`, lalu `npx tsx prisma/data-contoh.ts`.
3. `npm run build`, lalu `npm run start`. Masuk dengan role Admin.
4. Siapkan satu pengguna dengan role bukan Admin untuk bagian 6.

## 1. Pengaturan Umum, tema, dan background

1. **Pengaturan > Pengaturan Umum**: ganti nama aplikasi dan baris per halaman menjadi 10. Menu, judul tab, dan halaman masuk ikut berubah; daftar item menjadi 10 baris.
2. **Pengaturan > Tema & Background**: pilih warna dan background lain, lalu unggah foto sebagai background. Semua pengguna ikut berubah. Mode terang atau gelap tetap pilihan tiap orang.

## 2. Import Excel

1. **Pengaturan > Import Excel**, data **Item**, tekan **Unduh templat Item**. Isinya tiga baris contoh: dua satuan Teh Melati dan satu Gula Pasir.
2. Buka di Excel, ganti harga jual di baris 2 menjadi tulisan `murah` dan kosongkan nama di baris 4. Simpan, lalu pilih berkasnya.
3. Tampil **2 kesalahan**: baris 2 kolom Harga jual dan baris 4 kolom Nama. Tombol Simpan mati dan tidak ada yang tersimpan.
4. Perbaiki kedua sel, simpan, lalu pilih lagi berkasnya. Tampil **Data baru 2**, tekan **Simpan 2 data**. Cari `BRG001` di Daftar Item: satuannya pcs dan dus isi 24.
5. Pilih berkas yang sama sekali lagi: **Dilewati 2**, tombol Simpan mati. Ganti pilihannya menjadi **Perbarui yang kodenya sudah ada**: **Diperbarui 2**.

## 3. Import dari iPos 3.x

1. **Pengaturan > Import iPos 3.x**. Berkasnya diekspor dulu dari iPos 3.x ke Excel.
2. Tanpa berkas asli, pakai templat tadi dengan judul kolom yang diganti, misalnya `KD`, `URAIAN`, `SAT`. Aplikasi meminta kolom wajib dipasangkan.
3. Pasangkan Kode, Nama, dan Satuan, periksa contoh isinya, lalu simpan.

**Belum teruji dengan ekspor iPos 3.x asli**, karena contoh berkasnya belum ada.

## 4. Backup dan restore

1. **Pengaturan > Backup & Restore**: isi catatan `Sebelum peragaan`, tekan **Buat backup sekarang**. Catat angka di kolom **Baris data**.
2. Tekan **Unduh** untuk menyimpan salinannya di luar server.
3. Tambah satu supplier baru, misalnya `COBA`.
4. Tekan **Restore** pada backup tadi, ketik `RESTORE`, isi password. Pesan selesai menyebut jumlah baris yang **sama** dengan catatan di langkah 1.
5. Masuk lagi. Supplier `COBA` tidak ada. Di daftar muncul backup **Otomatis sebelum restore**, dan di **Pengaturan Database** data sebelum restore masih tersimpan.

## 5. Pengaturan database

1. **Pengaturan > Pengaturan Database**: isi nama `Toko Baru` dan password, tekan **Buat database**.
2. Tekan **Pakai** pada `Toko Baru`, ketik namanya, isi password. Semua orang harus masuk lagi. Daftar item kosong dan cabangnya hanya satu.
3. Kembali ke data semula dengan cara yang sama.
4. Tekan **Hapus** pada `Toko Baru`. Databasenya hilang, dan backup otomatisnya ada di **Backup & Restore**.

## 6. Hak akses

1. Masuk sebagai bukan Admin yang dicentang semua hak `backup` dan `database`: daftarnya terlihat dan backup bisa dibuat, tetapi tidak ada tombol Unduh, Restore, Pakai, atau Hapus.
2. Server juga menolak permintaan yang dikirim langsung. Pemeriksaannya ada di `requireAdmin` (`src/app/backup/guard.ts`).
