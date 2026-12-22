import { inputClass } from "@/components/field";
import { DAY_OPTIONS, SORTS, type Sort } from "@/lib/core/doc-list";

const auto = { width: "auto" } as const;

/** Saringan tambahan di kotak cari daftar dokumen. Gudang hanya tampil bila cabangnya punya lebih dari satu. */
export function DocFilters({
  value,
  warehouses = [],
  party = "Supplier",
  sorts,
}: {
  value: { days: number | null; warehouseId: number | null; sort: Sort };
  warehouses?: { id: number; name: string }[];
  party?: string;
  /** urutan yang ditawarkan; bawaan semuanya */
  sorts?: Sort[];
}) {
  return (
    <>
      <select
        key={`h${value.days}`}
        name="hari"
        defaultValue={value.days ?? "semua"}
        aria-label="Rentang hari"
        className={inputClass}
        style={auto}
      >
        <option value="semua">Semua tanggal</option>
        {DAY_OPTIONS.map((d) => (
          <option key={d} value={d}>
            {d} hari terakhir
          </option>
        ))}
      </select>
      {warehouses.length > 1 && (
        <select
          key={`g${value.warehouseId}`}
          name="gudang"
          defaultValue={value.warehouseId ?? ""}
          aria-label="Gudang"
          className={inputClass}
          style={auto}
        >
          <option value="">Semua gudang</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      )}
      <select
        key={`u${value.sort}`}
        name="urut"
        defaultValue={value.sort}
        aria-label="Urutan"
        className={inputClass}
        style={auto}
      >
        {Object.entries(SORTS)
          .filter(([k]) => !sorts || sorts.includes(k as Sort))
          .map(([k, label]) => (
            <option key={k} value={k}>
              {label.replace("Supplier", party)}
            </option>
          ))}
      </select>
    </>
  );
}
