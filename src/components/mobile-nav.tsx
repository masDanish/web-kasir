"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";

/**
 * Tombol hamburger untuk layar kecil. Sidebar berubah menjadi drawer;
 * keadaannya dibaca CSS lewat atribut data-nav pada <body>.
 */
export function MobileNavButton() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);

  // pindah halaman = drawer menutup sendiri
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    document.body.dataset.nav = "open";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      delete document.body.dataset.nav;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="ipos-menu-button"
        aria-label="Buka menu"
        aria-expanded={open}
        aria-controls="ipos-sidebar"
        onClick={() => setOpen((v) => !v)}
      >
        <Menu size={20} />
      </button>
      {open &&
        createPortal(<div className="ipos-backdrop" onClick={() => setOpen(false)} aria-hidden />, document.body)}
    </>
  );
}
