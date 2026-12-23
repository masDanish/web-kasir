"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AlertCircle, LoaderCircle, Plus, Trash2 } from "lucide-react";
import type { Side } from "@/lib/accounting/settlement";
import { senText, senView, toSen } from "../kasir/money";
import { PartySelect } from "../keuangan/party-select";
import { useSave } from "../keuangan/use-save";
import { simpanFakturLamaPihak } from "./opening-actions";

type PartyRef = { id: number; name: string };
const empty = (key: number, date: string) => ({ key, externalNo: "", date, dueDate: "", total: "", note: "" });

/**
 * Saldo Awal Hutang / Piutang per supplier atau pelanggan seperti iPOS: grid No Transaksi, Tanggal, Tanggal JT,
 * Kode Akun (hanya tampil, dari Setting Perkiraan), Jumlah. Tanggal JT kosong = tanggal ditambah lama kredit.
 */
export function DebtForm({
  side,
  label,
  today,
  party,
  account,
}: {
  side: Side;
  label: "Supplier" | "Pelanggan";
  today: string;
  party: PartyRef | null;
  /** akun hutang atau piutang dari Setting Perkiraan, mis. "2102 Hutang Usaha" */
  account: string;
}) {
  const path = `/saldo-awal/${side}`;
  const [rows, setRows] = useState([empty(0, today)]);
  const nextKey = useRef(1);
  const { busy, error, submit, fail, clear } = useSave(simpanFakturLamaPihak, (id) => `${path}/baru?pihak=${id}`);
  const patch = (key: number, p: Partial<(typeof rows)[number]>) => {
    clear();
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const used = rows.filter((r) => r.externalNo.trim() || r.total.trim());
  const total = used.reduce((s, r) => s + (toSen(r.total) ?? 0), 0);
  const save = () => {
    if (!party) return fail(`Pilih ${label.toLowerCase()}.`);
    if (used.length === 0) return fail("Isi minimal satu faktur lama.");
    const bad = used.findIndex((r) => toSen(r.total) === null);
    if (bad >= 0) return fail(`Baris ${bad + 1}: jumlah belum benar. Contoh: 250000 atau 250.000`);
    void submit({
      side,
      partyId: party.id,
      rows: used.map((r) => ({ ...r, total: senText(toSen(r.total)!) })),
    });
  };
  const input = (r: (typeof rows)[number], i: number, k: "externalNo" | "note", name: string, width: number) => (
    <td>
      <input
        className="ipos-input"
        style={{ minWidth: width }}
        maxLength={k === "externalNo" ? 60 : 200}
        autoComplete="off"
        aria-label={`${name} baris ${i + 1}`}
        value={r[k]}
        onChange={(e) => patch(r.key, { [k]: e.target.value })}
      />
    </td>
  );
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <PartySelect
              kind={side === "hutang" ? "supplier" : "pelanggan"}
              label={label}
              current={party?.name ?? null}
              href={`${path}/baru`}
            />
          </div>
          {party && (
            <>
              <div className="ipos-table-wrap ipos-table-scroll">
                <table className="ipos-table ipos-buy-table" aria-label="Faktur lama baru">
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>No Transaksi *</th>
                      <th>Tanggal *</th>
                      <th>Tanggal JT</th>
                      <th>Kode Akun</th>
                      <th>Jumlah (Rp) *</th>
                      <th>Keterangan</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.key}>
                        <td>{i + 1}</td>
                        {input(r, i, "externalNo", "No Transaksi", 140)}
                        <td>
                          <input
                            type="date"
                            className="ipos-input"
                            value={r.date}
                            max={today}
                            aria-label={`Tanggal baris ${i + 1}`}
                            onChange={(e) => patch(r.key, { date: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type="date"
                            className="ipos-input"
                            value={r.dueDate}
                            min={r.date}
                            aria-label={`Tanggal JT baris ${i + 1}`}
                            onChange={(e) => patch(r.key, { dueDate: e.target.value })}
                          />
                        </td>
                        <td className="ipos-muted">{account}</td>
                        <td>
                          <input
                            className="ipos-input ipos-buy-price"
                            style={{ minWidth: 130 }}
                            inputMode="decimal"
                            maxLength={18}
                            placeholder="0"
                            autoComplete="off"
                            aria-label={`Jumlah baris ${i + 1}`}
                            value={r.total}
                            onChange={(e) => patch(r.key, { total: e.target.value })}
                          />
                        </td>
                        {input(r, i, "note", "Keterangan", 160)}
                        <td>
                          <button
                            type="button"
                            className="ipos-btn"
                            title="Hapus Detail"
                            aria-label={`Hapus Detail baris ${i + 1}`}
                            disabled={rows.length === 1}
                            onClick={() => {
                              clear();
                              setRows((rs) => rs.filter((x) => x.key !== r.key));
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5}>
                        <b>Total</b>
                      </td>
                      <td className="num">
                        <b>{senView(total)}</b>
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div>
                <button
                  type="button"
                  className="ipos-btn"
                  onClick={() => setRows((rs) => [...rs, empty(nextKey.current++, today)])}
                >
                  <Plus size={14} /> Tambah baris
                </button>
              </div>
              <p className="ipos-muted">
                Jumlah = sisa yang belum dibayar. Tanggal JT kosong = tanggal ditambah lama kredit {label.toLowerCase()}
                . Kode Akun mengikuti Setting Perkiraan dan tidak bisa diganti.
              </p>
            </>
          )}
        </div>
      </section>
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href={path} className="ipos-btn">
          Tutup
        </Link>
        {party && (
          <>
            <button
              type="button"
              className="ipos-btn"
              onClick={() => {
                clear();
                setRows([empty(nextKey.current++, today)]);
              }}
            >
              Batal
            </button>
            <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={save}>
              {busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan
            </button>
          </>
        )}
      </div>
    </div>
  );
}
