"use client";

import { useEffect, useRef } from "react";
import { Printer } from "lucide-react";

/**
 * Pembungkus struk: menetapkan ukuran halaman cetak setinggi isi struk (kertas gulung), lalu mencetak sendiri bila diminta.
 * Ukuran kertas hanya bisa ditetapkan lewat @page, dan tingginya baru diketahui setelah struk tampil.
 */
export function Sheet({ paper, auto, children }: { paper: number; auto: boolean; children: React.ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const printed = useRef(false);

  useEffect(() => {
    const style = document.createElement("style");
    document.head.append(style);
    let alive = true;
    // logo ikut menentukan tinggi struk; gambar yang gagal dimuat tidak menahan cetakan
    const images = [...(boxRef.current?.querySelectorAll("img") ?? [])].map((i) => i.decode().catch(() => {}));
    Promise.all([document.fonts.ready, ...images]).then(() => {
      const first = boxRef.current?.querySelector(".ipos-struk");
      if (!alive || !first) return;
      const height = Math.ceil((first.getBoundingClientRect().height * 25.4) / 96) + 2;
      // tinggi dibuat lebih dari lebar supaya halaman tidak dianggap mendatar
      style.textContent = `@page { size: ${paper}mm ${Math.max(height, paper + 1)}mm; margin: 0; }`;
      if (auto && !printed.current) {
        printed.current = true;
        window.print();
      }
    });
    return () => {
      alive = false;
      style.remove();
    };
  }, [paper, auto]);

  return (
    <main className="ipos-struk-page">
      <div className="ipos-struk-tools">
        <button type="button" className="ipos-btn ipos-btn-primary" onClick={() => window.print()}>
          <Printer size={15} /> Cetak
        </button>
      </div>
      <div ref={boxRef} className="ipos-struk-sheets">
        {children}
      </div>
    </main>
  );
}
