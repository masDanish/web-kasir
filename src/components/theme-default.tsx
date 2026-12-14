"use client";

import { useEffect } from "react";
import { THEME_DEFAULT_KEY, THEME_KEY } from "@/components/theme";

/** Mode bawaan perusahaan. Dicatat di browser supaya kunjungan berikutnya langsung tepat; pilihan pribadi selalu menang. */
export function ThemeDefault({ theme }: { theme: "system" | "light" | "dark" }) {
  useEffect(() => {
    try {
      localStorage.setItem(THEME_DEFAULT_KEY, theme);
      if (localStorage.getItem(THEME_KEY)) return;
    } catch {
      /* penyimpanan diblokir: bawaan tetap dipasang untuk halaman ini */
    }
    const dark = theme === "system" ? window.matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [theme]);
  return null;
}
