"use client";
import { useEffect, useState } from "react";
import { ItemImage } from "@/components/item-image";

type Hit = {
  itemId: number; code: string; name: string; type: string; baseUnit: string | null;
  scannedUnit: string | null; imageVersion: number | null; rank: string;
};

const TYPE: Record<string, string> = { GOODS: "Barang", SERVICE: "Jasa", ASSEMBLY: "Rakitan", NON_INVENTORY: "Non Inventory" };

export function QuickSearch() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Hit[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  useEffect(() => {
    if (!q.trim()) {
      setItems([]);
      setState("idle");
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setState("loading");
      try {
        const res = await fetch(`/api/item/cari?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { items: Hit[] };
        setItems(data.items);
        setState("idle");
      } catch (e) {
        if ((e as Error).name !== "AbortError") setState("error");
      }
    }, 200); // tunggu pengguna berhenti mengetik
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">Cari item (kode, nama, atau barcode)</div>
      <div className="ipos-card-body flex flex-col gap-3">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ketik atau pindai barcode..."
          aria-label="Cari item"
          className="ipos-input"
          maxLength={100}
        />
        {state === "error" && <p className="ipos-error">Pencarian gagal. Coba lagi.</p>}
        {q.trim() && state === "idle" && items.length === 0 && <p className="ipos-muted">Tidak ada item yang cocok.</p>}
        <ul className="flex flex-col divide-y">
          {items.map((it) => (
            <li key={it.itemId} className="flex items-center gap-3 py-2">
              <ItemImage itemId={it.itemId} version={it.imageVersion} name={it.name} size={40} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{it.name}</div>
                <div className="ipos-muted text-xs">
                  <span className="font-mono">{it.code}</span> · {TYPE[it.type] ?? it.type} · satuan {it.scannedUnit ?? it.baseUnit ?? "-"}
                  {it.rank === "barcode" && " · cocok barcode"}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}