"use client";

import { createContext, useContext } from "react";
import { dateLimit } from "@/lib/core/limits";

/** Batasan role pengguna untuk layar. Hanya merapikan tampilan: server memeriksanya lagi saat menyimpan. */
const Limits = createContext<string[]>([]);
export const LimitsProvider = Limits.Provider;

export const useLimited = (key: string) => useContext(Limits).includes(key);
export const useDateLocked = (menu: string) => useLimited(dateLimit(menu));

/** Tampilkan isinya hanya bila role tidak dibatasi pada butir itu. */
export function Unless({ limit, children }: { limit: string; children: React.ReactNode }) {
  return useLimited(limit) ? null : children;
}
