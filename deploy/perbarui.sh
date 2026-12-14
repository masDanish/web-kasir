#!/usr/bin/env bash
# Memasang versi terbaru di server. Dijalankan sebagai root: sudo bash deploy/perbarui.sh
# Aplikasi berhenti selama build (beberapa menit). Bila ada langkah yang gagal, skrip berhenti di situ.
set -euo pipefail
cd /srv/web-kasir
sebagai() { sudo -u kasir --set-home "$@"; }

sebagai node node_modules/tsx/dist/cli.mjs deploy/backup-terjadwal.ts
sebagai git pull --ff-only
systemctl stop web-kasir
sebagai npm ci
sebagai npx prisma generate --config prisma7.config.ts
sebagai npx prisma migrate deploy --config prisma7.config.ts
sebagai npm run build
systemctl start web-kasir
sleep 3
curl --fail --silent --show-error --output /dev/null http://127.0.0.1:3000/login
echo "Versi $(sebagai git rev-parse --short HEAD) berjalan."
