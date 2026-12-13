"use client";

import { useEffect } from "react";
import { AlertCircle, X } from "lucide-react";

export function ErrorOverlay({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    if (!message) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [message, onClose]);

  if (!message) return null;

  return (
    <div
      className="ipos-error-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="ipos-error-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ipos-error-title"
        aria-describedby="ipos-error-message"
      >
        <button
          type="button"
          className="ipos-error-close"
          onClick={onClose}
          aria-label="Tutup notifikasi error"
          title="Tutup"
        >
          <X size={20} />
        </button>
        <div className="ipos-error-icon">
          <AlertCircle size={28} />
        </div>
        <h2 id="ipos-error-title">Terjadi kesalahan</h2>
        <p id="ipos-error-message">{message}</p>
        <button type="button" className="ipos-btn ipos-btn-primary ipos-error-confirm" onClick={onClose}>
          Mengerti
        </button>
      </section>
    </div>
  );
}
