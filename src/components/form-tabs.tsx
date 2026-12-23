"use client";

import { useId, useState } from "react";

/** Tab di dalam satu formulir. Semua isian tetap ikut terkirim, termasuk yang di tab yang sedang tidak tampil. */
export function FormTabs({ label, tabs }: { label: string; tabs: { title: string; content: React.ReactNode }[] }) {
  const uid = useId();
  const [open, setOpen] = useState(0);
  const go = (to: number) => {
    const next = (to + tabs.length) % tabs.length;
    setOpen(next);
    document.getElementById(`${uid}-tab-${next}`)?.focus();
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={label}>
        {tabs.map((t, i) => (
          <button
            key={t.title}
            id={`${uid}-tab-${i}`}
            type="button"
            role="tab"
            className={i === open ? "ipos-btn ipos-btn-primary" : "ipos-btn"}
            aria-selected={i === open}
            aria-controls={`${uid}-isi-${i}`}
            tabIndex={i === open ? 0 : -1}
            onClick={() => setOpen(i)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") go(i + 1);
              else if (e.key === "ArrowLeft") go(i - 1);
            }}
          >
            {t.title}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        // isian yang tidak sah di tab tersembunyi: tabnya dibuka supaya pesannya terlihat
        <div
          key={t.title}
          id={`${uid}-isi-${i}`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-${i}`}
          hidden={i !== open}
          onInvalidCapture={() => setOpen(i)}
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
