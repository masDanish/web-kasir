import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { baseUnitOf } from "@/lib/catalog/item";
import type { AssemblyItem } from "@/lib/catalog/item-assembly";
import { submit } from "./actions";

type Part = AssemblyItem["components"][number];

export function ComponentForm({ assembly, editing }: { assembly: AssemblyItem; editing: Part | null }) {
  const back = `/item/${assembly.id}/rakitan`;
  const baseName = editing ? (baseUnitOf(editing.component.units)?.unit.name ?? "satuan dasar") : "satuan dasar";

  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">
        {editing ? `Ubah jumlah komponen ${editing.component.code}` : "Tambah komponen"} · {assembly.code}{" "}
        {assembly.name}
      </div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan komponen"}>
          <div key={editing?.componentId ?? "baru"} className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="assemblyId" value={assembly.id} />
            <input type="hidden" name="componentId" value={editing?.componentId ?? ""} />
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Komponen (kode item atau barcode) *
                {editing ? (
                  <input value={`${editing.component.code} ${editing.component.name}`} readOnly aria-label="Komponen" />
                ) : (
                  <input name="componentCode" maxLength={40} autoComplete="off" />
                )}
              </label>
              <label className="ipos-field">
                Jumlah per 1 rakitan ({baseName}) *
                <input name="qty" type="number" step="any" min={0} defaultValue={editing?.qty.toString() ?? ""} />
              </label>
            </div>
            <p className="ipos-muted text-xs">
              Jumlah selalu dalam satuan dasar komponen. Komponen boleh Barang atau Rakitan lain, tetapi tidak boleh
              melingkar.
            </p>
          </div>
        </ActionForm>
        <Link href={back} className="mt-3 inline-block underline">
          Batal, kembali ke daftar komponen
        </Link>
      </div>
    </section>
  );
}
