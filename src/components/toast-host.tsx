"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";

type ToastMessage = {
  id: number;
  message: string;
};

const STORAGE_KEY = "ipos_success_toast";

export function ToastHost() {
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((message: string) => {
    if (!message) return;

    setToast({
      id: Date.now(),
      message,
    });

    window.setTimeout(() => {
      setToast(null);
    }, 3500);
  }, []);

  useEffect(() => {
    const stored = sessionStorage.getItem(STORAGE_KEY);

    if (stored) {
      sessionStorage.removeItem(STORAGE_KEY);
      showToast(stored);
    }

    const handleToast = (event: Event) => {
      const customEvent = event as CustomEvent<string>;

      if (!customEvent.detail) return;

      sessionStorage.removeItem(STORAGE_KEY);
      showToast(customEvent.detail);
    };

    window.addEventListener("ipos:success", handleToast);

    return () => {
      window.removeEventListener("ipos:success", handleToast);
    };
  }, [showToast]);

  if (!toast) return null;

  return (
    <div
      className="ipos-toast-viewport"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className="ipos-toast ipos-toast-success" role="status">
        <span className="ipos-toast-icon">
          <CheckCircle2 size={19} />
        </span>

        <span className="ipos-toast-message">
          {toast.message}
        </span>

        <button
          type="button"
          className="ipos-toast-close"
          onClick={() => setToast(null)}
          aria-label="Tutup notifikasi"
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}