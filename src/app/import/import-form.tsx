"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, LoaderCircle } from "lucide-react";
import type { ImportPreview } from "@/app/api/import/route";
import { Fact, Info } from "@/components/list-parts";
import {
  FIELDS,
  KINDS,
  MAX_FILE_BYTES,
  MAX_ROWS,
  MODES,
  type Kind,
  type Mapping,
  type Mode,
  type Source,
} from "@/lib/import/fields";
import { toCsv } from "@/lib/report/csv";

const SHOWN = 100; // baris salah di layar, selebihnya lewat unduhan
const angka = (n: number) => n.toLocaleString("id-ID");

export function ImportForm({ kinds, source }: { kinds: { kind: Kind; canUpdate: boolean }[]; source: Source }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const clientKey = useRef("");
  const turn = useRef(0); // jawaban pratinjau lama diabaikan bila pengguna sudah mengganti pilihannya
  const [kind, setKind] = useState<Kind>(kinds[0].kind);
  const [mode, setMode] = useState<Mode>("lewati");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState<"periksa" | "simpan" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async (f: File, k: Kind, m: Mode, mapping: Mapping | null, commit: boolean) => {
    const body = new FormData();
    body.set("file", f);
    body.set("kind", k);
    body.set("mode", m);
    body.set("source", source);
    if (mapping) body.set("mapping", JSON.stringify(mapping));
    if (commit) {
      body.set("commit", "1");
      body.set("clientKey", clientKey.current);
    }
    const res = await fetch("/api/import", { method: "POST", body });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message ?? "Server tidak bisa memproses berkas ini.");
    return data;
  };

  const check = async (f: File | null, k: Kind, m: Mode, mapping: Mapping | null) => {
    const mine = ++turn.current;
    setMessage(null);
    if (!f) return setPreview(null);
    if (f.size > MAX_FILE_BYTES) {
      setPreview(null);
      return setMessage({ ok: false, text: `Berkas maksimal ${MAX_FILE_BYTES / 1024 / 1024} MB.` });
    }
    setBusy("periksa");
    clientKey.current = crypto.randomUUID();
    try {
      const data = await send(f, k, m, mapping, false);
      if (mine === turn.current) setPreview(data);
    } catch (e) {
      if (mine !== turn.current) return;
      setPreview(null);
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      if (mine === turn.current) setBusy(null);
    }
  };

  const reset = () => {
    turn.current++;
    if (input.current) input.current.value = "";
    setFile(null);
    setPreview(null);
  };

  const save = async () => {
    if (!file || !preview || busy) return;
    setBusy("simpan");
    setMessage(null);
    try {
      const r = await send(file, kind, mode, preview.mapping, true);
      setMessage({
        ok: true,
        text: `Import selesai: ${angka(r.created)} baru, ${angka(r.updated)} diperbarui, ${angka(r.skipped)} dilewati.`,
      });
      reset();
      router.refresh();
    } catch (e) {
      const putus = e instanceof TypeError;
      setMessage({
        ok: false,
        text: putus
          ? "Koneksi terputus, hasilnya belum pasti. Tekan Simpan lagi: data tidak akan dobel."
          : (e as Error).message,
      });
    } finally {
      setBusy(null);
    }
  };

  const fields = FIELDS[kind];
  const canUpdate = kinds.find((k) => k.kind === kind)?.canUpdate ?? false;
  const result = preview?.result ?? null;
  const ready = !!result && result.errorCount === 0 && result.created + result.updated > 0;
  const used = preview ? fields.map((f, i) => ({ f, i })).filter(({ f }) => f.key in preview.mapping) : [];

  const downloadErrors = () => {
    if (!result) return;
    const csv = toCsv(
      [{ header: "Baris" }, { header: "Kolom" }, { header: "Isi" }, { header: "Masalah" }],
      result.errors.map((e) => [String(e.row), e.column, e.value, e.message]),
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "baris-salah.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="ipos-card">
      <div className="ipos-card-title">Berkas</div>
      <div className="ipos-card-body ipos-form">
        <div className="ipos-form-grid">
          <label className="ipos-field">
            Data yang diimpor
            <select
              value={kind}
              disabled={busy === "simpan"}
              onChange={(e) => {
                const k = e.target.value as Kind;
                const m = kinds.find((x) => x.kind === k)?.canUpdate ? mode : "lewati";
                setKind(k);
                setMode(m);
                void check(file, k, m, null);
              }}
            >
              {kinds.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {KINDS[k.kind]}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field">
            Bila kode sudah ada
            <select
              value={mode}
              disabled={busy === "simpan"}
              onChange={(e) => {
                const m = e.target.value as Mode;
                setMode(m);
                void check(file, kind, m, preview?.mapping ?? null);
              }}
            >
              {Object.entries(MODES).map(([key, label]) => (
                <option key={key} value={key} disabled={key === "perbarui" && !canUpdate}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field" htmlFor={id}>
            Berkas Excel (.xlsx)
            <input
              id={id}
              ref={input}
              type="file"
              accept=".xlsx"
              disabled={busy === "simpan"}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                void check(f, kind, mode, null);
              }}
            />
            <small className="ipos-muted font-normal">
              Maksimal {angka(MAX_ROWS)} baris dan {MAX_FILE_BYTES / 1024 / 1024} MB. Yang dibaca lembar pertama, baris
              teratas berisi judul kolom.
            </small>
          </label>
          <div className="ipos-field">
            Belum punya berkasnya?
            <a href={`/api/import/templat?kind=${kind}`} className="ipos-btn self-start" download>
              <Download size={15} /> Unduh templat {KINDS[kind]}
            </a>
          </div>
        </div>

        {message && (
          <div className={message.ok ? "ipos-success" : "ipos-banner"} role={message.ok ? "status" : "alert"}>
            {!message.ok && <AlertCircle size={17} />}
            <span>{message.text}</span>
          </div>
        )}
        {busy === "periksa" && (
          <p className="ipos-muted flex items-center gap-2" role="status">
            <LoaderCircle size={16} className="ipos-spin" /> Memeriksa berkas...
          </p>
        )}

        {preview && (
          <>
            <details className="ipos-panel-row" open={source === "IPOS3" || !!preview.issue} key={preview.sheet + kind}>
              <summary className="cursor-pointer font-semibold">
                Pasangan kolom ({used.length} dari {fields.length} isian)
              </summary>
              <p className="ipos-muted my-3">
                Kolom dipasangkan menurut judulnya. Perbaiki di sini bila ada yang keliru atau belum dipasangkan.
              </p>
              <div className="ipos-form-grid">
                {fields.map((f) => (
                  <label key={f.key} className="ipos-field">
                    <span>
                      {f.label}
                      {f.required && <b style={{ color: "var(--danger)" }}> *</b>}
                    </span>
                    <select
                      value={preview.mapping[f.key] ?? ""}
                      disabled={!!busy}
                      onChange={(e) => {
                        const rest = Object.fromEntries(
                          Object.entries(preview.mapping).filter(([key]) => key !== f.key),
                        );
                        const next = e.target.value === "" ? rest : { ...rest, [f.key]: Number(e.target.value) };
                        void check(file, kind, mode, next);
                      }}
                    >
                      <option value="">(tidak diimpor)</option>
                      {preview.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `Kolom ke-${i + 1}`}
                        </option>
                      ))}
                    </select>
                    {f.note && <small className="ipos-muted font-normal">{f.note}</small>}
                  </label>
                ))}
              </div>
            </details>

            {preview.issue && (
              <div className="ipos-banner" role="alert">
                <AlertCircle size={17} />
                <span>{preview.issue}</span>
              </div>
            )}

            {result && (
              <>
                <Info>
                  <Fact label="Lembar">{preview.sheet}</Fact>
                  <Fact label="Baris data">{angka(preview.rows)}</Fact>
                  <Fact label="Data baru" strong>
                    {angka(result.created)}
                  </Fact>
                  <Fact label="Diperbarui" strong>
                    {angka(result.updated)}
                  </Fact>
                  <Fact label="Dilewati">{angka(result.skipped)}</Fact>
                  <Fact label="Kesalahan" strong>
                    {angka(result.errorCount)}
                  </Fact>
                </Info>
                {(
                  [
                    ["Satuan", result.units],
                    ["Jenis", result.categories],
                    ["Merek", result.brands],
                  ] as const
                )
                  .filter(([, list]) => list.length > 0)
                  .map(([label, list]) => (
                    <p key={label}>
                      <strong>
                        {label} baru yang ikut dibuat ({list.length}):
                      </strong>{" "}
                      {list.slice(0, 20).join(", ")}
                      {list.length > 20 && `, dan ${list.length - 20} lainnya`}
                    </p>
                  ))}
                {result.notes.map((n) => (
                  <p key={n} style={{ color: "var(--warning)" }}>
                    {n}
                  </p>
                ))}

                {result.errorCount > 0 ? (
                  <>
                    <div className="ipos-banner" role="alert">
                      <AlertCircle size={17} />
                      <span>
                        Ada {angka(result.errorCount)} kesalahan. Tidak ada yang disimpan sampai semuanya benar.
                        Perbaiki berkasnya di Excel, lalu pilih lagi.
                      </span>
                    </div>
                    <div className="ipos-table-wrap">
                      <table className="ipos-table" aria-label="Baris yang salah">
                        <thead>
                          <tr>
                            <th className="num">Baris</th>
                            <th>Kolom</th>
                            <th>Isi</th>
                            <th>Masalah</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.errors.slice(0, SHOWN).map((e, i) => (
                            <tr key={i}>
                              <td className="num">{e.row}</td>
                              <td>{e.column}</td>
                              <td style={{ overflowWrap: "anywhere" }}>{e.value || "(kosong)"}</td>
                              <td>{e.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" className="ipos-btn" onClick={downloadErrors}>
                        <Download size={15} /> Unduh daftar kesalahan
                      </button>
                      {result.errorCount > SHOWN && (
                        <span className="ipos-muted">Yang tampil {SHOWN} kesalahan pertama.</span>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="ipos-table-wrap">
                    <table className="ipos-table" aria-label="Contoh isi berkas">
                      <thead>
                        <tr>
                          <th className="num">Baris</th>
                          {used.map(({ f }) => (
                            <th key={f.key} className={f.type === "text" ? undefined : "num"}>
                              {f.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {preview.sample.map((r) => (
                          <tr key={r.row}>
                            <td className="num">{r.row}</td>
                            {used.map(({ f, i }) => (
                              <td key={f.key} className={f.type === "text" ? undefined : "num"}>
                                {r.cells[i]}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            <div className="ipos-form-actions">
              <button type="button" className="ipos-btn" onClick={reset} disabled={busy === "simpan"}>
                Batal
              </button>
              <button type="button" className="ipos-btn ipos-btn-primary" onClick={save} disabled={!ready || !!busy}>
                {busy === "simpan" ? <LoaderCircle size={16} className="ipos-spin" /> : <CheckCircle2 size={16} />}
                {busy === "simpan"
                  ? "Menyimpan..."
                  : `Simpan ${angka((result?.created ?? 0) + (result?.updated ?? 0))} data`}
              </button>
            </div>
          </>
        )}
        {!preview && !busy && !message && (
          <p className="ipos-muted flex items-center gap-2">
            <FileSpreadsheet size={16} /> Pilih berkas untuk melihat pratinjau. Belum ada yang disimpan sebelum Anda
            menekan Simpan.
          </p>
        )}
      </div>
    </section>
  );
}
