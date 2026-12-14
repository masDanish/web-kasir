import { Suspense } from "react";
import { Download, RotateCcw, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { EmptyRow } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { listBackups } from "@/lib/backup/backup";
import { hasSecret } from "@/lib/backup/file";
import { can, isAdmin, requirePermission } from "@/lib/core/auth";
import { waktu } from "@/lib/core/format";
import { makeBackup, removeBackup, runRestore } from "./actions";
import { DangerButton } from "./danger-button";
import { History, SecretNotice, ukuran } from "./parts";
import { UploadForm } from "./upload-form";

async function Isi() {
  const { user, branch } = await requirePermission("backup.view");
  const admin = isAdmin(user.role.permissions);
  const ready = hasSecret();
  const backups = await listBackups();
  return (
    <div className="flex flex-col gap-5">
      <SecretNotice />
      {ready && can(user.role.permissions, "backup.create") && (
        <section className="ipos-card">
          <div className="ipos-card-title">Backup baru</div>
          <div className="ipos-card-body">
            <ActionForm action={makeBackup} label="Buat backup sekarang">
              <label className="ipos-field">
                Catatan (boleh kosong)
                <input name="note" maxLength={100} placeholder="Misalnya: sebelum stok opname" />
                <small className="ipos-muted font-normal">
                  Berisi seluruh data semua cabang. Kasir tetap bisa berjualan selama backup dibuat.
                </small>
              </label>
            </ActionForm>
          </div>
        </section>
      )}
      <section className="ipos-card">
        <div className="ipos-card-title">Berkas backup di server</div>
        {ready && admin && (
          <div className="ipos-card-body">
            <UploadForm />
          </div>
        )}
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Daftar backup">
            <thead>
              <tr>
                <th>Dibuat</th>
                <th>Catatan</th>
                <th>Database</th>
                <th className="num">Baris data</th>
                <th className="num">Ukuran</th>
                <th>Oleh</th>
                {admin && <th>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {backups.length === 0 ? (
                <EmptyRow span={admin ? 7 : 6}>Belum ada backup.</EmptyRow>
              ) : (
                backups.map((b) => {
                  const when = b.head ? waktu(new Date(b.head.createdAt), branch.timezone) : b.name;
                  return (
                    <tr key={b.name}>
                      <td>{when}</td>
                      <td style={{ overflowWrap: "anywhere" }}>{b.problem ?? b.head?.note}</td>
                      <td>{b.head?.label ?? "-"}</td>
                      <td className="num">
                        {b.head
                          ? Object.values(b.head.counts)
                              .reduce((x, y) => x + y, 0)
                              .toLocaleString("id-ID")
                          : "-"}
                      </td>
                      <td className="num">{ukuran(b.size)}</td>
                      <td>{b.head?.by ?? "-"}</td>
                      {admin && (
                        <td>
                          <div className="flex flex-wrap gap-2">
                            <a href={`/api/backup/${b.name}`} className="ipos-link-chip" download>
                              <Download size={14} /> Unduh
                            </a>
                            {b.head && (
                              <DangerButton
                                action={runRestore}
                                name={b.name}
                                icon={<RotateCcw size={14} />}
                                label="Restore"
                                title={`Restore backup ${when}?`}
                                expected="RESTORE"
                                busyText="Menyiapkan data dan mencocokkan jumlahnya. Jangan tutup halaman ini..."
                                relogin
                              >
                                <p>
                                  Seluruh data semua cabang kembali ke keadaan saat backup itu dibuat. Transaksi
                                  sesudahnya tidak ada lagi di data yang aktif, dan semua pengguna harus masuk lagi.
                                </p>
                                <p>
                                  Data sekarang dibackup dulu dan tetap disimpan di menu Database. Pastikan tidak ada
                                  kasir yang sedang melayani.
                                </p>
                              </DangerButton>
                            )}
                            <DangerButton
                              action={removeBackup}
                              name={b.name}
                              icon={<Trash2 size={14} />}
                              label="Hapus"
                              title={`Hapus backup ${when}?`}
                              expected="HAPUS"
                              busyText="Menghapus..."
                              danger
                            >
                              <p>
                                Berkasnya dihapus dari server dan tidak bisa dikembalikan. Data yang aktif tidak
                                berubah.
                              </p>
                            </DangerButton>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {admin && (
          <p className="ipos-card-body ipos-muted">
            Unduh dan simpan salinannya di luar server. Berkasnya memuat seluruh data usaha, jadi jangan dibagikan.
          </p>
        )}
      </section>
      <History timeZone={branch.timezone} />
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/backup"
      title="Backup & Restore"
      description="Simpan salinan seluruh data, dan kembalikan bila diperlukan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
