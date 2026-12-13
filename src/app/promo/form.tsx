import { ActionForm } from "@/components/action-form";
import { WEEKDAY_LABEL } from "@/lib/catalog/promo";
import type { Promo } from "@/generated/prisma/client";
import { submit } from "./actions";

const iso = (d: Date | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export function PromoForm({ editing }: { editing: Promo | null }) {
  return (
    <div className="max-w-4xl">
      <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan promo"} sticky cancelHref="/promo">
        <div key={editing?.id ?? "baru"} className="ipos-form-sections">
          <input type="hidden" name="intent" value="save" />
          <input type="hidden" name="id" value={editing?.id ?? ""} />

          <section className="ipos-card ipos-section">
            <div className="ipos-card-title">{editing ? `Ubah promo ${editing.name}` : "Informasi promo"}</div>
            <div className="ipos-card-body">
              <div className="ipos-form-grid">
                <label className="ipos-field md:col-span-2">
                  Nama promo *
                  <input name="name" defaultValue={editing?.name ?? ""} maxLength={100} />
                </label>
                <label className="ipos-field">
                  Tanggal mulai *
                  <input name="startDate" type="date" defaultValue={iso(editing?.startDate)} />
                </label>
                <label className="ipos-field">
                  Tanggal selesai *
                  <input name="endDate" type="date" defaultValue={iso(editing?.endDate)} />
                </label>
                <label className="ipos-field">
                  Jam mulai (kosong = sepanjang hari)
                  <input name="startTime" type="time" defaultValue={editing?.startTime ?? ""} />
                </label>
                <label className="ipos-field">
                  Jam selesai
                  <input name="endTime" type="time" defaultValue={editing?.endTime ?? ""} />
                </label>
                <label className="ipos-field">
                  Prioritas (angka besar menang)
                  <input name="priority" type="number" min={0} max={999} defaultValue={editing?.priority ?? 0} />
                </label>
              </div>
            </div>
          </section>

          <section className="ipos-card ipos-section">
            <div className="ipos-card-title">Hari berlaku</div>
            <div className="ipos-card-body">
              <p className="ipos-section-note">
                Tidak ada yang dicentang = berlaku setiap hari. Tanggal dan jam dibaca menurut zona waktu cabang.
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                {Object.entries(WEEKDAY_LABEL).map(([n, label]) => (
                  <label key={n} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="weekday"
                      value={n}
                      defaultChecked={editing?.weekdays.includes(Number(n))}
                    />{" "}
                    {label}
                  </label>
                ))}
              </div>
              {editing && (
                <label className="mt-4 flex items-center gap-2 text-sm">
                  <input type="checkbox" name="active" defaultChecked={editing.active} /> Promo aktif
                </label>
              )}
            </div>
          </section>
        </div>
      </ActionForm>
    </div>
  );
}
