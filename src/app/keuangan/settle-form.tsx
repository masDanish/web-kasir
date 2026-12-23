"use client";

import { useDateLocked, useLimited } from "@/components/limits";
import Link from "next/link";
import { useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import type { Side } from "@/lib/accounting/settlement";
import { senText, senView, toSen } from "../kasir/money";
import { editable } from "../pembelian/input";
import { simpanPelunasan } from "./actions";
import { SETTLE } from "./sides";
import { useSave } from "./use-save";

export type BillRow = {
  id: number;
  number: string;
  date: string;
  due: string;
  late: boolean;
  total: string;
  balance: string;
};
const read = (t: string | undefined) => (!t || t.trim() === "" ? 0 : toSen(t));

/** Isi jumlah bayar dan potongan tiap faktur. Semua angka diperiksa lagi di server terhadap sisa tagihan terbaru. */
export function SettleForm({
  side,
  party,
  bills,
  focus,
  banks,
  cashAccounts,
  today,
}: {
  side: Side;
  party: { id: number; name: string };
  bills: BillRow[];
  focus: number | null; // faktur yang langsung diisi penuh
  banks: { id: number; name: string }[];
  cashAccounts: { id: number; name: string }[]; // kosong = tunai selalu dari Setting Perkiraan
  today: string;
}) {
  const t = SETTLE[side];
  const dateLocked = useDateLocked(t.menu);
  const accountLocked = useLimited("akun");
  const [pay, setPay] = useState<Record<number, string>>(() =>
    Object.fromEntries(bills.filter((b) => b.id === focus).map((b) => [b.id, editable(b.balance)])),
  );
  const [cut, setCut] = useState<Record<number, string>>({});
  const [money, setMoney] = useState(""); // uang yang akan dibagikan ke faktur
  const [doc, setDoc] = useState({
    date: today,
    method: "CASH",
    bankId: banks[0]?.id ?? 0,
    cashAccountId: 0,
    reference: "",
    note: "",
  });
  const { busy, error: failed, submit, fail, clear } = useSave(simpanPelunasan, (id) => `${t.path}/${id}`);

  const rows = bills.map((b) => ({ b, amount: read(pay[b.id]), discount: read(cut[b.id]), left: toSen(b.balance)! }));
  const bad = rows.find((r) => r.amount === null || r.discount === null);
  const over = rows.find((r) => r.amount !== null && r.discount !== null && r.amount + r.discount > r.left);
  const total = rows.reduce((s, r) => s + (r.amount ?? 0), 0);
  const discount = rows.reduce((s, r) => s + (r.discount ?? 0), 0);
  const problem = bad
    ? `Faktur ${bad.b.number}: angka belum benar. Contoh: 40000 atau 40.000`
    : over
      ? `Faktur ${over.b.number}: bayar dan potongan melebihi sisa ${senView(over.left)}.`
      : null;

  const edit = (set: typeof setPay, patch: Record<number, string>) => {
    clear();
    set((old) => ({ ...old, ...patch }));
  };
  const spread = () => {
    let left = toSen(money);
    if (left === null || left === 0) return fail("Isi uang yang akan dibagikan. Contoh: 500000");
    const next: Record<number, string> = {};
    for (const r of rows) {
      const take = Math.min(left, Math.max(r.left - (r.discount ?? 0), 0));
      next[r.b.id] = take > 0 ? editable(senText(take)) : "";
      left -= take;
    }
    edit(setPay, next);
    if (left > 0) fail(`Uangnya lebih ${senView(left)} dari semua tagihan. Kelebihan bayar tidak bisa disimpan.`);
  };
  const save = () => {
    const used = rows.filter((r) => (r.amount ?? 0) + (r.discount ?? 0) > 0);
    if (problem) return fail(problem);
    if (used.length === 0) return fail("Isi jumlah bayar minimal satu faktur.");
    if (total === 0) return fail("Jumlah bayar harus lebih dari 0.");
    if (doc.method === "GIRO" && !doc.reference.trim()) return fail("Isi nomor BG atau cek.");
    void submit({
      side,
      partyId: party.id,
      date: doc.date,
      note: doc.note,
      money: {
        method: doc.method,
        amount: senText(total),
        bankId: doc.method === "CASH" ? null : doc.bankId,
        cashAccountId: doc.method === "CASH" && doc.cashAccountId ? doc.cashAccountId : null,
        reference: doc.reference,
      },
      lines: used.map((r) => ({ documentId: r.b.id, amount: senText(r.amount!), discount: senText(r.discount!) })),
    });
  };
  const error = problem ?? failed;

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-title">Tagihan {party.name}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="ipos-field">
              <span>Uang untuk dibagikan</span>
              <input
                inputMode="decimal"
                maxLength={18}
                autoComplete="off"
                value={money}
                onChange={(e) => {
                  clear();
                  setMoney(e.target.value);
                }}
              />
            </label>
            <button type="button" className="ipos-btn" onClick={spread}>
              Bagikan dari jatuh tempo terdekat
            </button>
            <button
              type="button"
              className="ipos-btn"
              onClick={() =>
                edit(
                  setPay,
                  Object.fromEntries(
                    rows.map((r) => [r.b.id, editable(senText(Math.max(r.left - (r.discount ?? 0), 0)))]),
                  ),
                )
              }
            >
              Lunasi semua
            </button>
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Faktur yang belum lunas">
              <thead>
                <tr>
                  <th>Faktur</th>
                  <th>Tanggal</th>
                  <th>Jatuh tempo</th>
                  <th className="text-right">Total (Rp)</th>
                  <th className="text-right">Sisa (Rp)</th>
                  <th>Bayar</th>
                  <th>Potongan</th>
                  <th className="text-right">Sisa nanti</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const wrong = r === bad || r === over;
                  return (
                    <tr key={r.b.id}>
                      <td>{r.b.number}</td>
                      <td>{r.b.date}</td>
                      <td className={r.b.late ? "ipos-danger-text" : undefined}>{r.b.due}</td>
                      <td className="num">{senView(toSen(r.b.total)!)}</td>
                      <td className="num">{senView(r.left)}</td>
                      <td>
                        <input
                          className="ipos-input ipos-buy-price"
                          style={{ minWidth: 120 }}
                          inputMode="decimal"
                          maxLength={18}
                          placeholder="0"
                          autoComplete="off"
                          aria-label={`Bayar baris ${i + 1}`}
                          aria-invalid={wrong}
                          value={pay[r.b.id] ?? ""}
                          onChange={(e) => edit(setPay, { [r.b.id]: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="ipos-input ipos-buy-price"
                          style={{ minWidth: 100 }}
                          inputMode="decimal"
                          maxLength={18}
                          placeholder="0"
                          autoComplete="off"
                          aria-label={`Potongan baris ${i + 1}`}
                          aria-invalid={wrong}
                          value={cut[r.b.id] ?? ""}
                          onChange={(e) => edit(setCut, { [r.b.id]: e.target.value })}
                        />
                      </td>
                      <td className="num">{wrong ? "-" : senView(r.left - (r.amount ?? 0) - (r.discount ?? 0))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-body ipos-buy-foot">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>Tanggal *</span>
              <input
                type="date"
                value={doc.date}
                max={today}
                readOnly={dateLocked}
                onChange={(e) => {
                  clear();
                  setDoc({ ...doc, date: e.target.value });
                }}
              />
            </label>
            <label className="ipos-field">
              <span>Cara bayar</span>
              <select
                aria-label="Cara bayar"
                value={doc.method}
                onChange={(e) => setDoc({ ...doc, method: e.target.value })}
              >
                {t.methods.map(([v, label]) => (
                  <option key={v} value={v} disabled={v !== "CASH" && banks.length === 0}>
                    {label}
                    {v !== "CASH" && banks.length === 0 ? " (belum ada bank)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {doc.method === "CASH" && !accountLocked && cashAccounts.length > 0 && (
              <label className="ipos-field">
                <span>Akun kas</span>
                <select
                  value={doc.cashAccountId}
                  onChange={(e) => setDoc({ ...doc, cashAccountId: Number(e.target.value) })}
                >
                  <option value={0}>Bawaan (Setting Perkiraan)</option>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {doc.method !== "CASH" && (
              <>
                <label className="ipos-field">
                  <span>Bank</span>
                  <select value={doc.bankId} onChange={(e) => setDoc({ ...doc, bankId: Number(e.target.value) })}>
                    {banks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ipos-field">
                  <span>{doc.method === "GIRO" ? "Nomor BG/cek *" : "Referensi"}</span>
                  <input
                    value={doc.reference}
                    maxLength={60}
                    autoComplete="off"
                    onChange={(e) => setDoc({ ...doc, reference: e.target.value })}
                  />
                </label>
              </>
            )}
            <label className="ipos-field">
              <span>Catatan</span>
              <input value={doc.note} maxLength={200} onChange={(e) => setDoc({ ...doc, note: e.target.value })} />
            </label>
          </div>
          {doc.method === "GIRO" && (
            <p className="ipos-muted">
              Sisa {t.debt} langsung berkurang. Jurnalnya baru dibuat setelah BG/cek ditandai cair.
            </p>
          )}
          <dl className="ipos-buy-total" aria-live="polite">
            <div className="ipos-buy-grand">
              <dt>{t.paid}</dt>
              <dd>{senView(total)}</dd>
            </div>
            <div>
              <dt>Potongan</dt>
              <dd>{senView(discount)}</dd>
            </div>
            <div>
              <dt>Mengurangi {t.debt}</dt>
              <dd>{senView(total + discount)}</dd>
            </div>
          </dl>
        </div>
      </section>
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href={t.path} className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={save}>
          {busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan pembayaran
        </button>
      </div>
    </div>
  );
}
