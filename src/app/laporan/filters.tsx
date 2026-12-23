// Isian saringan laporan: rentang "dari s/d", pilihan, dan kotak centang. Semuanya formulir GET biasa, tanpa JavaScript.
import type { LoadedFilter } from "@/lib/report/context";
import type { ReportCtx, ReportDef } from "@/lib/report/types";

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, "0"),
  label: new Intl.DateTimeFormat("id-ID", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, i, 1))),
}));

function Range({
  label,
  names,
  values,
  type = "text",
  options = [],
}: {
  label: string;
  names: [string, string];
  values: [string, string];
  type?: "text" | "date" | "time";
  options?: { value: string; label: string }[];
}) {
  const list = options.length ? `daftar-${names[0]}` : undefined;
  return (
    <fieldset className="ipos-field ipos-range">
      <legend>{label}</legend>
      <div>
        <input
          name={names[0]}
          type={type}
          defaultValue={values[0]}
          maxLength={100}
          list={list}
          aria-label={`${label}, dari`}
        />
        <span aria-hidden>s/d</span>
        <input
          name={names[1]}
          type={type}
          defaultValue={values[1]}
          maxLength={100}
          list={list}
          aria-label={`${label}, sampai`}
        />
      </div>
      {list && (
        <datalist id={list}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </datalist>
      )}
    </fieldset>
  );
}

export function PeriodFields({ def, ctx, query }: { def: ReportDef; ctx: ReportCtx; query: Record<string, string> }) {
  if (def.time === "none") return null;
  if (def.time === "date")
    return (
      <label className="ipos-field">
        <span>Sampai tanggal</span>
        <input name="sampai" type="date" defaultValue={ctx.to} />
      </label>
    );
  if (def.time === "month")
    return (
      <fieldset className="ipos-field ipos-range">
        <legend>Periode</legend>
        <div>
          <select name="bulan" defaultValue={query.bulan} aria-label="Bulan">
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <input name="tahun" type="number" min={2000} max={2099} defaultValue={query.tahun} aria-label="Tahun" />
        </div>
      </fieldset>
    );
  return (
    <>
      <Range label="Periode" names={["dari", "sampai"]} values={[ctx.from, ctx.to]} type="date" />
      {def.clock && (
        <Range label="Jam" names={["jam1", "jam2"]} values={[query.jam1 ?? "", query.jam2 ?? ""]} type="time" />
      )}
    </>
  );
}

export function FilterField({ filter: f, values }: { filter: LoadedFilter; values: Record<string, string> }) {
  if (f.type === "range")
    return (
      <Range
        label={f.label}
        names={[`${f.name}1`, `${f.name}2`]}
        values={[values[`${f.name}1`], values[`${f.name}2`]]}
        type={f.input}
        options={f.choices}
      />
    );
  if (f.type === "multi") {
    const chosen = f.value.split(",");
    return (
      <fieldset className="ipos-field ipos-checks">
        <legend>
          {f.label} <small>(kosong = {f.all})</small>
        </legend>
        <div>
          {f.choices.map((o) => (
            <label key={o.value}>
              <input type="checkbox" name={f.name} value={o.value} defaultChecked={chosen.includes(o.value)} />{" "}
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (f.type === "check")
    return (
      <label className="ipos-check-line">
        <input type="checkbox" name={f.name} value="1" defaultChecked={f.value === "1"} /> {f.label}
      </label>
    );
  return (
    <label className="ipos-field">
      <span>{f.label}</span>
      {f.type === "text" ? (
        <input name={f.name} defaultValue={f.value} maxLength={100} placeholder={f.placeholder} />
      ) : (
        <select name={f.name} defaultValue={f.value}>
          {f.all !== undefined && <option value="">{f.all}</option>}
          {f.choices.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </label>
  );
}
