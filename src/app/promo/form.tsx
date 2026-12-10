import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { WEEKDAY_LABEL } from "@/lib/promo";
import type { Promo } from "@/generated/prisma/client";
import { submit } from "./actions";

const iso = (d: Date | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export function PromoForm({ editing }: { editing: Promo | null }) {
  return (
    <section className="ipos-card max-w-4xl">
      <div className="ipos-card-title">{editing ? `Ubah promo ${editing.name}` : "Promo baru"}</div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan promo"}>
          <div key={editing?.id ?? "baru"} className="flex flex-col gap-5">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <div className="ipos-form-grid">
              <label className="ipos-field md:col-span-2">Nama promo *
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={100} />
              </label>
              <label className="ipos-field">Tanggal mulai *
                <input name="startDate" type="date" defaultValue={iso(editing?.startDate)} />
              </label>
              <label className="ipos-field">Tanggal selesai *
                <input name="endDate" type="date" defaultValue={iso(editing?.endDate)} />
              </label>
              <label className="ipos-field">Jam mulai (kosong = sepanjang hari)
                <input name="startTime" type="time" defaultValue={editing?.startTime ?? ""} />
              </label>
              <label className="ipos-field">Jam selesai
                <input name="endTime" type="time" defaultValue={editing?.endTime ?? ""} />
              </label>
              <label className="ipos-field">Prioritas (angka besar menang)
                <input name="priority" type="number" min={0} max={999} defaultValue={editing?.priority ?? 0} />
              </label>
            </div>

            <div>
              <h3 className="mb-1 text-sm font-bold">Hari berlaku</h3>
              <p className="ipos-muted mb-2 text-xs">Tidak ada yang dicentang = berlaku setiap hari. Tanggal dan jam dibaca menurut zona waktu cabang.</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                {Object.entries(WEEKDAY_LABEL).map(([n, label]) => (
                  <label key={n} className="flex items-center gap-2">
                    <input type="checkbox" name="weekday" value={n} defaultChecked={editing?.weekdays.includes(Number(n))} /> {label}
                  </label>
                ))}
              </div>
            </div>

            {editing && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="active" defaultChecked={editing.active} /> Promo aktif
              </label>
            )}
          </div>
        </ActionForm>
        <Link href="/promo" className="mt-3 inline-block underline">Batal, kembali ke daftar promo</Link>
      </div>
    </section>
  );
}