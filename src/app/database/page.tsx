import { Suspense } from "react";
import { ArrowLeftRight, Eraser, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { CLEAN_MODES, CLEAN_WORD } from "@/lib/backup/clean";
import { listDatabases } from "@/lib/backup/databases";
import { isAdmin, requirePermission } from "@/lib/core/auth";
import { waktu } from "@/lib/core/format";
import { DangerButton } from "../backup/danger-button";
import { History, SecretNotice } from "../backup/parts";
import { activateDatabase, addDatabase, dropDatabase, emptyDatabase } from "./actions";

async function Isi() {
  const { user, branch } = await requirePermission("database.view");
  const admin = isAdmin(user.role.permissions);
  const databases = await listDatabases();
  return (
    <div className="flex flex-col gap-5">
      <SecretNotice />
      <section className="ipos-card">
        <div className="ipos-card-title">Daftar database</div>
        <p className="ipos-card-body ipos-muted">
          Satu database berisi satu data usaha lengkap: master, transaksi, dan pengguna semua cabang. Yang aktif dipakai
          semua orang; yang lain tetap tersimpan dan bisa dipakai lagi.
        </p>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Daftar database">
            <thead>
              <tr>
                <th>Nama</th>
                <th>Status</th>
                <th>Dibuat</th>
                <th>Oleh</th>
                {admin && <th>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {databases.map((d) => (
                <tr key={d.name}>
                  <td style={{ overflowWrap: "anywhere" }}>{d.label}</td>
                  <td>
                    <StatusBadge
                      active={d.active}
                      activeLabel="Dipakai"
                      inactiveLabel={d.complete ? "Tersimpan" : "Sisa proses yang terputus"}
                      tone={d.active ? "active" : d.complete ? "inactive" : "pending"}
                    />
                  </td>
                  <td>{d.createdAt ? waktu(new Date(d.createdAt), branch.timezone) : "-"}</td>
                  <td>{d.by ?? "-"}</td>
                  {admin && (
                    <td>
                      {d.active ? (
                        <span className="ipos-muted">Tidak bisa dihapus selama dipakai</span>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {d.complete && (
                            <DangerButton
                              action={activateDatabase}
                              name={d.name}
                              icon={<ArrowLeftRight size={14} />}
                              label="Pakai"
                              title={`Pakai database ${d.label}?`}
                              expected={d.label}
                              busyText="Mengganti database. Jangan tutup halaman ini..."
                              relogin
                            >
                              <p>
                                Semua cabang dan semua pengguna langsung berpindah ke data ini dan harus masuk lagi.
                                Transaksi yang sedang diketik akan hilang.
                              </p>
                              <p>Data yang dipakai sekarang tetap tersimpan di daftar ini.</p>
                            </DangerButton>
                          )}
                          <DangerButton
                            action={dropDatabase}
                            name={d.name}
                            icon={<Trash2 size={14} />}
                            label="Hapus"
                            title={`Hapus database ${d.label}?`}
                            expected={d.label}
                            busyText="Membuat backup lalu menghapus..."
                            danger
                          >
                            <p>
                              Seluruh isinya dihapus dari server.{" "}
                              {d.complete &&
                                "Sebelumnya isinya dibackup otomatis, jadi masih bisa dikembalikan lewat menu Backup & Restore."}
                            </p>
                          </DangerButton>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {admin && (
        <section className="ipos-card">
          <div className="ipos-card-title">Database baru yang kosong</div>
          <div className="ipos-card-body">
            <ActionForm action={addDatabase} label="Buat database">
              <div className="ipos-form-grid">
                <label className="ipos-field">
                  Nama database
                  <input name="label" required maxLength={40} placeholder="Misalnya: Toko 2027" />
                </label>
                <label className="ipos-field">
                  Password Anda
                  <input name="password" type="password" required autoComplete="current-password" />
                </label>
                <label className="ipos-field">
                  Kode cabang pertama
                  <input name="branchCode" required maxLength={10} defaultValue="UTM" />
                </label>
                <label className="ipos-field">
                  Nama cabang pertama
                  <input name="branchName" required maxLength={100} defaultValue="Cabang Utama" />
                </label>
                <label className="ipos-field">
                  Kode gudang pertama
                  <input name="warehouseCode" required maxLength={10} defaultValue="GD" />
                </label>
                <label className="ipos-field">
                  Nama gudang pertama
                  <input name="warehouseName" required maxLength={100} defaultValue="Gudang Utama" />
                </label>
              </div>
              <p className="ipos-muted">
                Isinya satu cabang, satu gudang, dan akun Anda ({user.username}) sebagai Admin dengan password yang
                sama. Daftar akun, satuan, dan data lain diisi dari awal.
              </p>
            </ActionForm>
          </div>
        </section>
      )}
      {admin && (
        <section className="ipos-card">
          <div className="ipos-card-title">Kosongkan data</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p className="ipos-muted">
              Transaksi, stok, dan jurnal semua cabang dimulai dari awal. Barang, supplier, pelanggan, harga, akun,
              pengguna, dan pengaturan tetap. Data yang sekarang tidak dihapus: tersimpan di daftar di atas dan bisa
              dipakai lagi.
            </p>
            <div className="flex flex-wrap gap-2">
              <DangerButton
                action={emptyDatabase}
                name="transaksi"
                icon={<Eraser size={14} />}
                label={CLEAN_MODES.transaksi}
                title="Kosongkan semua transaksi?"
                expected={CLEAN_WORD}
                busyText="Menyalin dan mengosongkan data. Jangan tutup halaman ini..."
                relogin
                danger
              >
                <p>
                  Stok, hutang, piutang, poin, dan saldo semua akun menjadi nol. Pastikan tidak ada yang sedang
                  bertransaksi.
                </p>
              </DangerButton>
              <DangerButton
                action={emptyDatabase}
                name="saldo"
                icon={<Eraser size={14} />}
                label={CLEAN_MODES.saldo}
                title="Kosongkan transaksi dan pindahkan saldonya?"
                expected={CLEAN_WORD}
                busyText="Menyalin, mengosongkan, dan memindahkan saldo. Jangan tutup halaman ini..."
                relogin
                danger
              >
                <p>
                  Sisa stok, hutang, piutang, poin, dan saldo akun hari ini menjadi saldo awal. Laba yang sudah berjalan
                  masuk Laba Ditahan. Draf dan pesanan yang belum selesai tidak ikut.
                </p>
                <p>
                  Ditolak bila ada stok minus, kiriman antar cabang yang belum diterima, BG/cek yang belum cair, atau DP
                  yang belum terpakai.
                </p>
              </DangerButton>
            </div>
          </div>
        </section>
      )}
      <History timeZone={branch.timezone} />
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/database"
      title="Pengaturan Database"
      description="Buat data usaha baru, ganti yang dipakai, atau hapus yang tidak dipakai lagi."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
