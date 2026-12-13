"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle } from "lucide-react";

/** Dialog konfirmasi untuk tindakan yang tidak bisa dibatalkan (hapus, keluarkan). */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // fokus awal ke "Batal" supaya Enter tidak langsung menghapus
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  // di-portal ke body agar tidak terpotong tabel (overflow) atau terkena transform leluhur
  return createPortal(
    <div
      className="ipos-error-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section
        className="ipos-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ipos-confirm-title"
        aria-describedby="ipos-confirm-message"
      >
        <div className="ipos-error-icon">
          <AlertTriangle size={22} />
        </div>
        <h2 id="ipos-confirm-title">{title}</h2>
        <p id="ipos-confirm-message">{message}</p>
        <div className="ipos-confirm-actions">
          <button ref={cancelRef} type="button" className="ipos-btn" onClick={onCancel}>
            Batal
          </button>
          <button type="button" className="ipos-btn ipos-btn-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
