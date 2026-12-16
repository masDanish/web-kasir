// Grafik satu deret untuk laporan, digambar dengan HTML biasa supaya ikut tercetak dan mengikuti warna tema. Tabel di bawahnya memuat angka yang sama.
import { cellText } from "@/lib/report/format";
import type { Chart } from "@/lib/report/types";

/** Angka sumbu yang ringkas: 12.500.000 menjadi "12,5 jt". */
function short(n: number): string {
  const size = Math.abs(n);
  const [by, unit] = size >= 1e12 ? [1e12, " T"] : size >= 1e9 ? [1e9, " M"] : size >= 1e6 ? [1e6, " jt"] : [1, ""];
  return `${(n / by).toLocaleString("id-ID", { maximumFractionDigits: 2 })}${unit}`;
}
/** Jarak garis bantu yang bulat (1, 2, 2,5, atau 5 kali pangkat sepuluh), sekitar empat garis. */
function stepOf(range: number): number {
  const rough = range / 4;
  const base = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5, 10].find((m) => m * base >= rough) ?? 10) * base;
}

export function ReportChart({ chart }: { chart: Chart }) {
  const values = chart.points.map((p) => Number(p.value));
  const top = Math.max(0, ...values);
  const bottom = Math.min(0, ...values);
  if (top === bottom) return null; // semuanya nol, tidak ada yang bisa digambar
  const full = (i: number) => cellText(chart.points[i].value, chart.kind);
  const title = <figcaption className="ipos-chart-title">{chart.title}</figcaption>;

  if (chart.form === "bar")
    return (
      <figure className="ipos-chart">
        {title}
        <ol className="ipos-chart-bars">
          {chart.points.map((p, i) => (
            <li key={i} title={`${p.label}: ${full(i)}`}>
              <span className="ipos-chart-name">{p.label}</span>
              <span className="ipos-chart-track">
                <i style={{ width: `${(Math.max(0, values[i]) / top) * 100}%` }} />
                <b>{full(i)}</b>
              </span>
            </li>
          ))}
        </ol>
      </figure>
    );

  const round = stepOf(top - bottom);
  const step = values.every(Number.isInteger) ? Math.ceil(round) : round; // jumlah nota tidak punya pecahan
  const from = Math.floor(bottom / step) * step;
  const to = Math.ceil(top / step) * step;
  const y = (v: number) => ((v - from) / (to - from)) * 100;
  const ticks = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  const every = Math.ceil(values.length / 12); // paling banyak sekitar 12 tulisan di sumbu mendatar
  const best = values.indexOf(top);
  const width = 100 / values.length;
  return (
    <figure className="ipos-chart">
      {title}
      <div className="ipos-chart-plot">
        {ticks.map((t) => (
          <span key={t} className="ipos-chart-tick" data-zero={t === 0 || undefined} style={{ bottom: `${y(t)}%` }}>
            <small>{short(t)}</small>
          </span>
        ))}
        {chart.points.map((p, i) => (
          <span
            key={i}
            className="ipos-chart-slot"
            data-side={i > values.length / 2 ? "left" : "right"}
            style={{ left: `${i * width}%`, width: `${width}%` }}
          >
            {values[i] !== 0 && (
              <i
                data-minus={values[i] < 0 || undefined}
                style={{
                  bottom: `${y(Math.min(0, values[i]))}%`,
                  height: `${(Math.abs(values[i]) / (to - from)) * 100}%`,
                }}
              />
            )}
            {i === best && top > 0 && <b style={{ bottom: `${y(top)}%` }}>{short(top)}</b>}
            <em>
              {p.label}
              <strong>{full(i)}</strong>
            </em>
            {i % every === 0 && <small>{p.label}</small>}
          </span>
        ))}
      </div>
    </figure>
  );
}
