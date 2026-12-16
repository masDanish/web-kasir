"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import type { Side } from "@/lib/accounting/settlement";
import { senText, toSen } from "../kasir/money";
import { PartySelect } from "../keuangan/party-select";
import { useSave } from "../keuangan/use-save";
import { simpanFakturLama } from "./opening-actions";

/** Satu faktur lama yang belum lunas. Jatuh tempo kosong mengikuti lama kredit supplier atau pelanggan. */
type PartyRef = { id: number; name: string };
export function DebtForm({
  side,
  label,
  today,
  initial,
}: {
  side: Side;
  label: "Supplier" | "Pelanggan";
  today: string;
  initial: PartyRef | null;
}) {
  const path = `/saldo-awal/${side}`;
  const [party, setParty] = useState<PartyRef | null>(initial);
  const [doc, setDoc] = useState({ externalNo: "", date: today, dueDate: "", total: "", note: "" });
  const { busy, error, submit, fail, clear } = useSave(simpanFakturLama, (id) => `${path}/${id}`);
  const set = (patch: Partial<typeof doc>) => {
    clear();
    setDoc((d) => ({ ...d, ...patch }));
  };
  const save = () => {
    const total = toSen(doc.total);
    if (!party) return fail(`Pilih ${label.toLowerCase()}.`);
    if (total === null) return fail("Sisa tagihan belum benar. Contoh: 250000 atau 250.000");
    void submit({ side, ...doc, partyId: party.id, total: senText(total) });
  };
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body ipos-form-grid">
          <PartySelect
            kind={side === "hutang" ? "supplier" : "pelanggan"}
            label={label}
            current={party?.name ?? null}
            onPick={(row) => {
              clear();
              setParty({ id: row.id, name: row.name });
            }}
          />
          <label className="ipos-field">
            <span>Nomor faktur lama *</span>
            <input
              name="externalNo"
              value={doc.externalNo}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => set({ externalNo: e.target.value })}
            />
          </label>
          <label className="ipos-field">
            <span>Tanggal faktur *</span>
            <input type="date" value={doc.date} max={today} onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="ipos-field">
            <span>Jatuh tempo</span>
            <input type="date" value={doc.dueDate} min={doc.date} onChange={(e) => set({ dueDate: e.target.value })} />
            <small className="ipos-muted">Kosong = tanggal faktur ditambah lama kredit</small>
          </label>
          <label className="ipos-field">
            <span>Sisa yang belum dibayar (Rp) *</span>
            <input
              name="total"
              inputMode="decimal"
              maxLength={18}
              autoComplete="off"
              value={doc.total}
              onChange={(e) => set({ total: e.target.value })}
            />
          </label>
          <label className="ipos-field">
            <span>Catatan</span>
            <input value={doc.note} maxLength={200} onChange={(e) => set({ note: e.target.value })} />
          </label>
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
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={save}>
          {busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan
        </button>
      </div>
    </div>
  );
}
