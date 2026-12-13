import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { submit } from "./actions";

type Doc = { id: number; date: string; warehouseId: number | null; note: string | null };

export function HeaderForm({
  warehouses,
  today,
  editing,
}: {
  warehouses: { id: number; code: string; name: string }[];
  today: string;
  editing: Doc | null;
}) {
  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">{editing ? "Ubah saldo awal item" : "Saldo awal item baru"}</div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan dan lanjut isi baris"}>
          <div className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Tanggal saldo awal *
                <input name="date" type="date" defaultValue={editing?.date ?? today} required />
              </label>
              <label className="ipos-field">
                Gudang *
                <select name="warehouseId" defaultValue={editing?.warehouseId ?? ""}>
                  <option value="">(Pilih gudang)</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} - {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ipos-field">
                Catatan
                <input name="note" defaultValue={editing?.note ?? ""} maxLength={200} />
              </label>
            </div>
          </div>
        </ActionForm>
        <Link href={editing ? `/saldo-awal/${editing.id}` : "/saldo-awal"} className="ipos-link mt-3 inline-block">
          Batal
        </Link>
      </div>
    </section>
  );
}
