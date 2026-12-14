import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { PAGE_SIZES, readGeneral } from "@/lib/core/app-settings";
import { can, requirePermission } from "@/lib/core/auth";
import { saveGeneral } from "./actions";

const LAIN = [
  ["/perusahaan", "Data Perusahaan", "nama, alamat, dan NPWP di cetakan", "perusahaan.view"],
  ["/nomor", "Nomor Transaksi", "pola nomor tiap dokumen", "nomor.view"],
  ["/perkiraan", "Setting Perkiraan", "akun yang dipakai jurnal otomatis", "perkiraan.view"],
  ["/kasir/pengaturan", "Pengaturan Kasir", "struk, pajak, dan layar pelanggan", "kasirset.view"],
];

async function Isi() {
  const { user } = await requirePermission("umum.view");
  const general = await readGeneral();
  const permissions = user.role.permissions;
  const editable = can(permissions, "umum.update");
  const fields = (
    <fieldset disabled={!editable} key={JSON.stringify(general)} className="ipos-form-grid w-full">
      <label className="ipos-field">
        Nama aplikasi
        <input name="appName" defaultValue={general.appName} maxLength={30} required />
        <small className="ipos-muted font-normal">Tampil di menu, halaman masuk, dan judul tab.</small>
      </label>
      <label className="ipos-field">
        Baris per halaman
        <select name="pageSize" defaultValue={general.pageSize}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n} baris
            </option>
          ))}
        </select>
        <small className="ipos-muted font-normal">Berlaku di semua daftar, kecuali halaman Laporan.</small>
      </label>
    </fieldset>
  );
  const links = LAIN.filter(([, , , permission]) => can(permissions, permission));
  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <section className="ipos-card">
        <div className="ipos-card-title">Berlaku untuk semua cabang</div>
        <div className="ipos-card-body">
          {editable ? (
            <ActionForm action={saveGeneral} label="Simpan perubahan">
              {fields}
            </ActionForm>
          ) : (
            fields
          )}
        </div>
      </section>
      {links.length > 0 && (
        <section className="ipos-card">
          <div className="ipos-card-title">Pengaturan lain</div>
          <ul className="ipos-card-body flex flex-col gap-3">
            {links.map(([href, label, note]) => (
              <li key={href}>
                <Link href={href} className="ipos-link">
                  {label}
                </Link>
                <span className="ipos-muted">: {note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/pengaturan/umum"
      title="Pengaturan Umum"
      description="Nama aplikasi dan kebiasaan tampilan daftar."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
