import type { ReactNode } from "react";

export const inputClass = "ipos-input";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="ipos-field min-w-[220px] flex-1">
      <span>{label}</span>
      {children}
    </label>
  );
}
