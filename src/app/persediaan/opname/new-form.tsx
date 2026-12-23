"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { OPNAME } from "../kinds";
import { bukaOpname } from "./actions";

export function NewOpname({
  warehouses,
  categories,
  fill,
}: {
  warehouses: { id: number; name: string }[];
  categories: { id: number; name: string }[];
  fill: "semua" | "kosong"; // model stok opname di Pengaturan Umum
}) {
  const router = useRouter();
  const clientKey = useRef<string | null>(null);
  const [doc, setDoc] = useState({ warehouseId: warehouses[0].id, fill: fill as string, note: "" });
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.busy) return;
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID(); // kunci tetap sama bila tombol ditekan lagi setelah koneksi putus
    try {
      const r = await bukaOpname({ ...doc, clientKey: clientKey.current });
      if (!r.ok) return setState({ busy: false, error: r.message });
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push(`${OPNAME.path}/${r.id}`);
    } catch {
      setState({
        busy: false,
        error: "Koneksi terputus, hasilnya belum pasti. Tekan Buka lembar lagi: dokumen tidak akan dobel.",
      });
    }
  };
  return (
    <form onSubmit={submit} className="ipos-card">
      <div className="ipos-card-body flex flex-col gap-5">
        {state.error && (
          <div className="ipos-banner" role="alert">
            <AlertCircle size={17} />
            <span>{state.error}</span>
          </div>
        )}
        <div className="ipos-form-grid">
          <label className="ipos-field">
            <span>Gudang *</span>
            <select value={doc.warehouseId} onChange={(e) => setDoc({ ...doc, warehouseId: Number(e.target.value) })}>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field">
            <span>Barang yang dimuat *</span>
            <select value={doc.fill} onChange={(e) => setDoc({ ...doc, fill: e.target.value })}>
              <option value="semua">Semua barang yang punya stok</option>
              <option value="kosong">Kosong, barang dipindai satu per satu</option>
              {categories.length > 0 && (
                <optgroup label="Satu jenis saja">
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <label className="ipos-field">
            <span>Keterangan</span>
            <input
              value={doc.note}
              maxLength={200}
              placeholder="Contoh: rak depan"
              onChange={(e) => setDoc({ ...doc, note: e.target.value })}
            />
          </label>
        </div>
        <div className="flex gap-3 justify-end">
          <Link href={OPNAME.path} className="ipos-btn">
            Batal
          </Link>
          <button type="submit" className="ipos-btn ipos-btn-primary" disabled={state.busy}>
            {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Buka lembar
          </button>
        </div>
      </div>
    </form>
  );
}
