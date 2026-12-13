import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { COLS, ROWS, type DisplayType } from "@/lib/pos/display-layout";
import { submitDisplay } from "./actions";

const BACK = "/kasir/pengaturan/display";

export function DisplayForm({ type }: { type?: DisplayType }) {
  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">{type ? "Ubah tipe layar" : "Tipe layar baru"}</div>
      <div className="ipos-card-body">
        <ActionForm action={submitDisplay} label="Simpan" successHref={BACK} cancelHref={BACK}>
          {type && <input type="hidden" name="id" value={type.id} />}
          <div className="ipos-form-grid">
            <Field label="Nama tipe *">
              <input
                name="name"
                required
                maxLength={60}
                autoFocus
                defaultValue={type?.name}
                placeholder="Contoh: Monitor 8 x 32"
                className={inputClass}
              />
            </Field>
            <div />
            <Field label={`Jumlah baris (${ROWS.min} sampai ${ROWS.max}) *`}>
              <input
                name="rows"
                type="number"
                required
                min={ROWS.min}
                max={ROWS.max}
                defaultValue={type?.rows ?? 8}
                className={inputClass}
              />
            </Field>
            <Field label={`Karakter per baris (${COLS.min} sampai ${COLS.max}) *`}>
              <input
                name="cols"
                type="number"
                required
                min={COLS.min}
                max={COLS.max}
                defaultValue={type?.cols ?? 32}
                className={inputClass}
              />
            </Field>
            <Field label="Teks sambutan (saat tidak ada transaksi)">
              <textarea
                name="welcome"
                rows={3}
                maxLength={400}
                defaultValue={type?.welcome ?? "Selamat datang"}
                className={inputClass}
              />
            </Field>
            <Field label="Teks terima kasih (setelah bayar, perlu lebih dari 2 baris)">
              <textarea
                name="thanks"
                rows={3}
                maxLength={400}
                defaultValue={type?.thanks ?? "Terima kasih"}
                className={inputClass}
              />
            </Field>
          </div>
        </ActionForm>
      </div>
    </section>
  );
}
