import { AlertCircle } from "lucide-react";
import { EmptyRow } from "@/components/list-parts";
import { StatusBadge } from "@/components/status-badge";
import { readHistory } from "@/lib/backup/backup";
import { hasSecret } from "@/lib/backup/file";
import { waktu } from "@/lib/core/format";

export const ukuran = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("id-ID")} KB`
    : `${(bytes / 1024 / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB`;

/** Cara mengisi rahasia. Nilainya diisi pemilik server sendiri, aplikasi tidak pernah menampilkannya. */
export function SecretNotice() {
  if (hasSecret()) return null;
  return (
    <div className="ipos-banner" role="alert">
      <AlertCircle size={17} />
      <span>
        BACKUP_SECRET belum diisi, jadi backup, restore, dan hapus database belum bisa dipakai. Di server, jalankan{" "}
        <code>
          node -e &quot;console.log(require(&apos;crypto&apos;).randomBytes(32).toString(&apos;hex&apos;))&quot;
        </code>
        , tulis hasilnya di berkas .env sebagai BACKUP_SECRET=..., lalu jalankan ulang aplikasi. Simpan juga nilainya di
        tempat aman: tanpa nilai yang sama, berkas backup tidak bisa di-restore.
      </span>
    </div>
  );
}

export async function History({ timeZone }: { timeZone: string }) {
  const rows = await readHistory(30);
  return (
    <section className="ipos-card">
      <div className="ipos-card-title">30 kegiatan terakhir</div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Riwayat backup dan database">
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Kegiatan</th>
              <th>Keterangan</th>
              <th>Oleh</th>
              <th>Hasil</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={5}>Belum ada kegiatan.</EmptyRow>
            ) : (
              rows.map((r, i) => (
                <tr key={i}>
                  <td>{waktu(new Date(r.at), timeZone)}</td>
                  <td>{r.action}</td>
                  <td style={{ overflowWrap: "anywhere" }}>{r.detail}</td>
                  <td>{r.by}</td>
                  <td>
                    <StatusBadge active={r.ok} activeLabel="Berhasil" inactiveLabel="Gagal" />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
