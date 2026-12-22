"use client";

import { useEffect, useState } from "react";
import { Tags, X } from "lucide-react";
import { Fact, Info } from "@/components/list-parts";
import { rupiah } from "../pembelian/input";

export type CustomerInfoData = {
  name: string;
  address: string | null;
  phone: string | null;
  contact: string | null;
  note: string | null;
  group: string | null;
  creditLimit: string;
  creditDays: number;
  receivable: string;
  salesperson: { id: number; name: string; manual: boolean } | null;
};

/** Ambil keterangan pelanggan dari server; null selama memuat atau bila pelanggan umum. */
export function useCustomerInfo(customerId: number | null): CustomerInfoData | null {
  const [data, setData] = useState<{ id: number; info: CustomerInfoData } | null>(null);
  useEffect(() => {
    if (customerId === null) return;
    const ctrl = new AbortController();
    fetch(`/api/penjualan/info?pelanggan=${customerId}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<CustomerInfoData>) : null))
      .then((info) => info && setData({ id: customerId, info }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [customerId]);
  return customerId !== null && data?.id === customerId ? data.info : null;
}

/** Panel keterangan pelanggan seperti di formulir penjualan iPOS: alamat, kontak, limit, dan piutang berjalan. */
export function CustomerPanel({ info }: { info: CustomerInfoData | null }) {
  if (!info) return null;
  const limit = Number(info.creditLimit);
  const rows: [string, string | null][] = [
    ["Alamat", info.address],
    ["Telepon", info.phone],
    ["Kontak", info.contact],
    ["Grup", info.group],
    ["Keterangan", info.note],
    ["Limit kredit", limit > 0 ? `Rp ${rupiah(info.creditLimit)}` : "Tanpa limit"],
    ["Lama kredit", info.creditDays > 0 ? `${info.creditDays} hari` : "Bawaan"],
    ["Piutang berjalan", `Rp ${rupiah(info.receivable)}`],
  ];
  return (
    <Info>
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <Fact key={k} label={k}>
            {v}
          </Fact>
        ))}
    </Info>
  );
}

type Level = { level: number; minQty: string; price: string };

/** Tombol Lihat Harga: daftar harga satuan ini per level dan batas jumlah, hanya dibaca. */
export function PriceLevels({ unitId, unitName }: { unitId: number; unitName: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<{ unitId: number; list: Level[] | null; error: boolean } | null>(null);
  useEffect(() => {
    if (!open || rows?.unitId === unitId) return;
    const ctrl = new AbortController();
    fetch(`/api/penjualan/info?satuan=${unitId}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: Level[] }>) : Promise.reject()))
      .then((b) => setRows({ unitId, list: b.rows, error: false }))
      .catch((e) => (e as Error)?.name !== "AbortError" && setRows({ unitId, list: null, error: true }));
    return () => ctrl.abort();
  }, [open, unitId, rows?.unitId]);
  const shown = rows?.unitId === unitId ? rows : null;
  return (
    <>
      <button
        type="button"
        className="ipos-link"
        tabIndex={-1}
        onClick={() => setOpen((x) => !x)}
        aria-expanded={open}
        title="Lihat harga per level"
      >
        <Tags size={12} className="inline" /> Lihat harga
      </button>
      {open && (
        <div className="ipos-card mt-1" role="region" aria-label={`Daftar harga ${unitName}`}>
          <div className="ipos-card-body flex flex-col gap-1">
            <div className="flex justify-between items-center gap-2">
              <b>Harga per {unitName}</b>
              <button type="button" className="ipos-icon-btn" aria-label="Tutup" onClick={() => setOpen(false)}>
                <X size={13} />
              </button>
            </div>
            {!shown ? (
              <small className="ipos-muted">Memuat…</small>
            ) : shown.error ? (
              <small className="ipos-muted">Gagal memuat harga.</small>
            ) : shown.list!.length === 0 ? (
              <small className="ipos-muted">Belum ada harga untuk satuan ini.</small>
            ) : (
              <table className="ipos-table">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th className="text-right">Mulai jumlah</th>
                    <th className="text-right">Harga (Rp)</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.list!.map((l) => (
                    <tr key={`${l.level}-${l.minQty}`}>
                      <td>{l.level}</td>
                      <td className="num">{Number(l.minQty).toLocaleString("id-ID", { maximumFractionDigits: 4 })}</td>
                      <td className="num">{rupiah(l.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </>
  );
}
