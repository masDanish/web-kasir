import Link from "next/link";
import { Suspense } from "react";
import { Printer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { COLS, DEFAULT_DISPLAY } from "@/lib/pos/display-layout";
import { listDisplayTypes } from "@/lib/pos/display-types";
import { LOGO_WIDTH, MAX_FEED, readPosSettings, receiptLogo, receiptLogoKey } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";
import { readCompany, sampleReceipt } from "@/lib/pos/receipt";
import { Receipt } from "../struk/receipt";
import { saveSettings } from "./actions";

async function Isi() {
  const { user, branch } = await requirePermission("kasirset.view");
  const canEdit = can(user.role.permissions, "kasirset.update");
  const s = await readPosSettings(prisma, branch.id);
  const displays = [DEFAULT_DISPLAY, ...(await listDisplayTypes(prisma))];
  const hasLogo = (await prisma.appImage.count({ where: { key: receiptLogoKey(branch.id) } })) > 0;
  const logo = await receiptLogo(prisma, branch.id, s);
  const sample = sampleReceipt(await readCompany(prisma, branch), branch.name, { mode: s.taxMode, rate: s.taxRate });
  const fields = (
    <fieldset key={JSON.stringify([s, logo, hasLogo])} className="flex flex-col gap-5" disabled={!canEdit}>
      <div className="ipos-form-grid">
        <Field label="Lebar kertas *">
          <select name="paper" defaultValue={s.paper} className={inputClass}>
            <option value={58}>58 mm</option>
            <option value={80}>80 mm</option>
          </select>
        </Field>
        <Field label="Lembar per cetak *">
          <input name="copies" type="number" min={1} max={3} required defaultValue={s.copies} className={inputClass} />
        </Field>
        <Field label="Baris kosong di akhir struk">
          <input
            name="feed"
            type="number"
            min={0}
            max={MAX_FEED}
            required
            defaultValue={s.feed}
            className={inputClass}
          />
        </Field>
        <Field label="Teks atas (di bawah alamat)">
          <textarea name="header" rows={3} maxLength={200} defaultValue={s.header} className={inputClass} />
        </Field>
        <Field label="Teks bawah">
          <textarea name="footer" rows={3} maxLength={200} defaultValue={s.footer} className={inputClass} />
        </Field>
      </div>
      <div className="ipos-form-grid">
        <Field label="Label pembulatan">
          <input name="roundingLabel" maxLength={20} defaultValue={s.roundingLabel} className={inputClass} />
        </Field>
        <Field label="Logo struk (JPEG, PNG, atau WebP, maksimal 300 KB)">
          <input name="logoFile" type="file" accept="image/jpeg,image/png,image/webp" className={inputClass} />
        </Field>
        <Field label="Lebar logo (mm)">
          <input
            name="logoWidth"
            type="number"
            min={LOGO_WIDTH.min}
            max={LOGO_WIDTH.max}
            required
            defaultValue={s.logoWidth}
            className={inputClass}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="logo" defaultChecked={s.logo} /> Cetak logo di struk
        {!hasLogo && <span className="ipos-muted">(belum ada gambar)</span>}
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="autoPrint" defaultChecked={s.autoPrint} /> Cetak otomatis setelah pembayaran
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="showSales" defaultChecked={s.showSales} /> Tampilkan nama sales di struk
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="showCustomer" defaultChecked={s.showCustomer} /> Tampilkan nama pelanggan di struk
      </label>
      <div className="ipos-form-grid">
        <Field label="Pajak penjualan kasir *">
          <select name="taxMode" defaultValue={s.taxMode} className={inputClass}>
            <option value="NONE">Tanpa pajak</option>
            <option value="EXCLUDE">Ditambahkan ke total</option>
            <option value="INCLUDE">Sudah termasuk dalam harga</option>
          </select>
        </Field>
        <Field label="Tarif pajak (%)">
          <input name="taxRate" inputMode="decimal" maxLength={6} defaultValue={s.taxRate} className={inputClass} />
        </Field>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="displayOn" defaultChecked={s.displayOn} /> Pakai layar pelanggan (customer display)
      </label>
      <div className="ipos-form-grid">
        <Field label="Teks layar pelanggan, baris 1">
          <input
            name="displayText1"
            maxLength={COLS.max}
            defaultValue={s.displayText1}
            placeholder="kosong = teks tipe layarnya"
            className={inputClass}
          />
        </Field>
        <Field label="Teks layar pelanggan, baris 2">
          <input name="displayText2" maxLength={COLS.max} defaultValue={s.displayText2} className={inputClass} />
        </Field>
        <Field label="Tipe layar pelanggan">
          <select name="displayType" defaultValue={s.displayType} className={inputClass}>
            {displays.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end">
          <Link href="/kasir/pengaturan/display" className="ipos-btn">
            Atur tipe layar
          </Link>
        </div>
      </div>
      <p className="ipos-muted">Pajak berlaku untuk transaksi berikutnya. Nota yang sudah tersimpan tidak berubah.</p>
    </fieldset>
  );
  return (
    <div className="ipos-struk-setting">
      <section className="ipos-card">
        <div className="ipos-card-title">Struk, pajak, dan layar pelanggan, {branch.name}</div>
        <div className="ipos-card-body">
          {canEdit ? (
            <ActionForm action={saveSettings} label="Simpan pengaturan">
              {fields}
            </ActionForm>
          ) : (
            fields
          )}
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Pratinjau pengaturan tersimpan</div>
        <div className="ipos-card-body flex flex-col items-center gap-4">
          <Receipt data={sample} settings={s} logo={logo} />
          <a href="/kasir/struk/uji?cetak=1" target="_blank" rel="noreferrer" className="ipos-btn">
            <Printer size={15} /> Cetak uji
          </a>
        </div>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/kasir/pengaturan"
      title="Pengaturan Kasir"
      description="Struk, pajak, dan layar pelanggan untuk cabang yang sedang aktif. Nama, alamat, dan telepon diambil dari Data Perusahaan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
