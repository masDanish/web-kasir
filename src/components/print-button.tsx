"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="ipos-btn">
      <Printer size={14} /> Cetak
    </button>
  );
}
