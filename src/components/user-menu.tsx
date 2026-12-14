"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Moon, Store, Sun, UserRound } from "lucide-react";
import { THEME_KEY } from "@/components/theme";

/** Menu pengguna di topbar. Tombol Keluar dikirim dari server sebagai children (form + server action). */
export function UserMenu({ username, role, children }: { username: string; role: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggleMenu = () => {
    if (!open) setDark(document.documentElement.dataset.theme === "dark");
    setOpen((v) => !v);
  };

  const toggleTheme = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* penyimpanan diblokir: tema tetap berlaku untuk sesi ini */
    }
    setDark(!dark);
  };

  return (
    <div className="ipos-user-menu" ref={ref}>
      <button
        type="button"
        className="ipos-user-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggleMenu}
      >
        <span className="ipos-avatar">{username.slice(0, 1).toUpperCase()}</span>
        <span className="ipos-user-trigger-meta">
          <strong>{username}</strong>
          <span>{role}</span>
        </span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="ipos-menu-panel" role="menu">
          <div className="ipos-menu-head">
            <strong>{username}</strong>
            <span>{role}</span>
          </div>
          <Link href="/akun" className="ipos-menu-item" role="menuitem" onClick={() => setOpen(false)}>
            <UserRound size={16} /> Akun Saya
          </Link>
          <Link href="/pilih-cabang" className="ipos-menu-item" role="menuitem" onClick={() => setOpen(false)}>
            <Store size={16} /> Pindah cabang
          </Link>
          <button type="button" className="ipos-menu-item" role="menuitem" onClick={toggleTheme}>
            {dark ? <Sun size={16} /> : <Moon size={16} />} {dark ? "Mode terang" : "Mode gelap"}
          </button>
          <div className="ipos-menu-sep" />
          {children}
        </div>
      )}
    </div>
  );
}
