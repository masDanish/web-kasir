"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserRound } from "lucide-react";
import { Picker, type PickRow } from "../kasir/picker";

/** Tombol pilih supplier atau pelanggan. href diisi = halaman dimuat ulang untuk pihak itu; onPick = hanya mengisi formulir. */
export function PartySelect({
  kind,
  label,
  current,
  href,
  onPick,
  endpoint = "/api/keuangan/pihak",
}: {
  kind: "supplier" | "pelanggan";
  label: string;
  current: string | null;
  href?: string;
  onPick?: (row: PickRow) => void;
  endpoint?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const pick = (row: PickRow) => {
    setOpen(false);
    onPick?.(row);
    if (href) router.push(`${href}?pihak=${row.id}`);
  };
  return (
    <div className="ipos-field">
      <span>{label} *</span>
      <button
        type="button"
        className="ipos-btn justify-start"
        aria-label={`Pilih ${label.toLowerCase()}`}
        onClick={() => setOpen(true)}
      >
        <UserRound size={15} /> {current ?? `Pilih ${label.toLowerCase()}`}
      </button>
      {open && <Picker label={label} kind={kind} endpoint={endpoint} onClose={() => setOpen(false)} onPick={pick} />}
    </div>
  );
}
