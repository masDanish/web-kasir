# Panduan deploy ke VPS

Untuk Ubuntu Server 24.04, satu server berisi aplikasi dan PostgreSQL. Perlu: RAM minimal 2 GB, penyimpanan 20 GB, dan satu domain.

> **Status:** pemasangan dari klon bersih, build, migrasi, data awal, dan login lewat hasil build sudah diuji di Windows. Langkah khusus Linux di bawah (systemd, Caddy, timer) **belum pernah dijalankan**, karena VPS belum ada. Uji dulu sebelum diandalkan.

Hosting biasa dan layanan serverless tidak cocok: fitur backup memakai `pg_dump`, menulis ke folder tetap, dan mengganti nama database.

## 1. Domain dan paket

1. Arahkan catatan DNS `A` domain Anda ke alamat IP server.
2. Pasang paket:

   ```bash
   sudo apt update && sudo apt install -y git curl postgresql caddy
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
   sudo apt install -y nodejs
   node --version   # v24
   ```

3. Buka hanya port yang perlu. PostgreSQL (5432) dan aplikasi (3000) tidak dibuka ke internet.

   ```bash
   sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
   ```

4. Bila RAM hanya 2 GB, tambahkan swap supaya build tidak kehabisan memori:

   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
   sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

## 2. Database

```bash
sudo -u postgres createuser --createdb --pwprompt kasir
sudo -u postgres createdb --owner=kasir web_kasir
```

Hak `CREATEDB` dipakai restore dan Pengaturan Database. Jangan memakai akun `postgres` untuk aplikasi.

## 3. Aplikasi

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin kasir
sudo mkdir -p /srv/web-kasir /var/lib/web-kasir/backup
sudo chown kasir: /srv/web-kasir /var/lib/web-kasir /var/lib/web-kasir/backup
sudo chmod 700 /var/lib/web-kasir/backup
sudo -u kasir git clone https://github.com/masDanish/web-kasir.git /srv/web-kasir
```

Bila repo dibuat privat, pakai deploy key hanya-baca dari GitHub.

Buat `/srv/web-kasir/.env`, lalu kunci berkasnya:

```env
DATABASE_URL="postgresql://kasir:PASSWORD_DATABASE@localhost:5432/web_kasir"
SEED_ADMIN_PASSWORD="password-admin-yang-panjang"
BACKUP_SECRET="64-huruf-acak"
BACKUP_DIR="/var/lib/web-kasir/backup"
```

```bash
openssl rand -hex 32     # untuk BACKUP_SECRET, simpan salinannya di luar server
sudo chown kasir: /srv/web-kasir/.env && sudo chmod 600 /srv/web-kasir/.env
```

Karakter khusus di password database harus ditulis dalam bentuk URL, misalnya `@` menjadi `%40`.

Pasang dan build. Jangan menyetel `NODE_ENV=production` di sini: alat build ada di `devDependencies`.

```bash
cd /srv/web-kasir
sudo -u kasir --set-home npm ci
sudo -u kasir --set-home npx prisma generate --config prisma7.config.ts
sudo -u kasir --set-home npx prisma migrate deploy --config prisma7.config.ts
sudo -u kasir --set-home npx tsx prisma/seed.ts
sudo -u kasir --set-home npm run build
```

`seed.ts` membuat cabang dan gudang pertama, pengguna `admin`, serta 29 akun awal dengan Setting Perkiraannya.

## 4. Jalankan

```bash
sudo cp deploy/web-kasir.service deploy/web-kasir-backup.service deploy/web-kasir-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now web-kasir web-kasir-backup.timer
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile   # ganti dulu nama domainnya
sudo systemctl reload caddy
```

## 5. Periksa

| Periksa | Hasil yang benar |
|---|---|
| `systemctl status web-kasir` | active (running) |
| `curl -I https://DOMAIN/item` | halaman tidak berisi data, browser diarahkan ke `/login` |
| `curl -I http://DOMAIN` | dialihkan ke `https://` |
| `curl -m 5 http://IP_SERVER:3000` | tidak tersambung |
| Masuk sebagai `admin` | sampai ke dashboard |
| `sudo systemctl start web-kasir-backup && journalctl -u web-kasir-backup -n 5` | "Dibuat: backup-..." |
| Pengaturan > Backup & Restore | berkas tadi ada di daftar |

Sesudah berhasil masuk: ganti password admin di **Akun Saya**, lalu hapus baris `SEED_ADMIN_PASSWORD` dari `.env`.

Login gagal tanpa pesan salah password biasanya berarti situsnya dibuka lewat `http://`. Cookie login hanya dikirim lewat HTTPS.

## 6. Data demo

Hanya untuk server peragaan. Jangan dijalankan di server yang dipakai toko sungguhan.

```bash
echo 'DEMO_PASSWORD="password-demo"' | sudo -u kasir tee -a .env > /dev/null
sudo -u kasir --set-home npx tsx prisma/data-contoh.ts
sudo -u kasir --set-home npx tsx prisma/data-demo.ts
```

Penguji diberi akun `demo-kasir`, `demo-gudang`, dan `demo-akuntansi`. Akun `admin` jangan dibagikan, karena bisa me-restore dan menghapus database.

## 7. Memperbarui

```bash
sudo bash /srv/web-kasir/deploy/perbarui.sh
```

Skrip ini membuat backup, mengambil versi terbaru, memasang migrasi, build, lalu menyalakan lagi aplikasinya.

## 8. Backup

- Timer membuat backup tiap pukul 02.00 WIB dan menyimpan 14 yang terbaru. Backup yang dibuat lewat layar tidak ikut dihapus.
- Berkasnya masih di server yang sama. Unduh salinannya secara berkala, dan simpan `BACKUP_SECRET` di tempat terpisah. Tanpa rahasia yang sama, berkasnya tidak bisa di-restore.

## 9. Deploy ulang dari awal

1. Unduh backup terakhir dan catat `BACKUP_SECRET`.
2. Ulangi bagian 1 sampai 5 di server baru, dengan `BACKUP_SECRET` yang sama.
3. **Pengaturan > Backup & Restore**: unggah berkasnya, lalu **Restore**.

Di komputer pengembangan, pemasangan dari database kosong diuji dengan `npm run uji -- pasang`.
