"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, AlertTriangle, LoaderCircle, LogIn } from "lucide-react";
import type { Result } from "@/components/action-form";

/**
 * Tombol untuk tindakan atas seluruh data. Sebelum jalan, pengguna mengetik ulang `expected` dan passwordnya;
 * keduanya diperiksa lagi di server.
 */
export function DangerButton({
  action,
  name,
  icon,
  label,
  title,
  expected,
  busyText,
  relogin = false,
  danger = false,
  children,
}: {
  action: (prev: Result, data: FormData) => Promise<Result>;
  /** berkas atau database yang dikenai tindakan */
  name: string;
  icon: ReactNode;
  label: string;
  title: string;
  expected: string;
  busyText: string;
  /** semua sesi berakhir sesudah berhasil */
  relogin?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`ipos-link-chip${danger ? " ipos-chip-danger" : ""}`}
        onClick={() => setOpen(true)}
      >
        {icon} {label}
      </button>
      {open && (
        <Dialog
          {...{ action, name, label, title, expected, busyText, relogin, children }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// Dimuat ulang penuh, bukan lewat router, supaya halaman dari data lama yang disimpan browser ikut terbuang.
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
const reload = () => window.location.assign("/login");

function Dialog(p: {
  action: (prev: Result, data: FormData) => Promise<Result>;
  name: string;
  label: string;
  title: string;
  expected: string;
  busyText: string;
  relogin: boolean;
  children: ReactNode;
  onClose: () => void;
}) {
  const { relogin, onClose } = p;
  const [state, run, pending] = useActionState(p.action, { ok: true, message: "" });
  const [typed, setTyped] = useState("");
  const first = useRef<HTMLInputElement>(null);
  const id = useId();
  const done = state.ok && !!state.message;

  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    if (!done || relogin) return;
    sessionStorage.setItem("ipos_success_toast", state.message);
    window.dispatchEvent(new CustomEvent("ipos:success", { detail: state.message }));
    onClose();
  }, [done, relogin, state, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending && !done) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, done, onClose]);

  return createPortal(
    <div className="ipos-error-overlay" role="presentation">
      <section
        className="ipos-confirm-dialog ipos-danger-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={id}
        aria-busy={pending}
      >
        {done && relogin ? (
          <>
            <h2 id={id}>Selesai</h2>
            <p>{state.message}</p>
            <p>Semua pengguna harus masuk lagi dengan username dan password yang ada di data ini.</p>
            <div className="ipos-confirm-actions">
              <button type="button" className="ipos-btn ipos-btn-primary" onClick={() => reload()}>
                <LogIn size={16} /> Masuk lagi
              </button>
            </div>
          </>
        ) : (
          <form
            action={run}
            // ketikan tetap ada bila ditolak
            onReset={(e) => e.preventDefault()}
            className="flex flex-col gap-4"
          >
            <div className="ipos-error-icon">
              <AlertTriangle size={22} />
            </div>
            <h2 id={id}>{p.title}</h2>
            <div className="ipos-danger-text">{p.children}</div>
            {!state.ok && !pending && (
              <div className="ipos-banner" role="alert">
                <AlertCircle size={17} />
                <span>{state.message}</span>
              </div>
            )}
            <input type="hidden" name="name" value={p.name} />
            <label className="ipos-field">
              <span>
                Ketik <b>{p.expected}</b> untuk melanjutkan
              </span>
              <input
                ref={first}
                name="typed"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                readOnly={pending}
              />
            </label>
            <label className="ipos-field">
              Password Anda
              <input name="password" type="password" required autoComplete="current-password" readOnly={pending} />
            </label>
            {pending && (
              <p className="ipos-muted flex items-center gap-2" role="status">
                <LoaderCircle size={16} className="ipos-spin" /> {p.busyText}
              </p>
            )}
            <div className="ipos-confirm-actions">
              <button type="button" className="ipos-btn" onClick={onClose} disabled={pending}>
                Batal
              </button>
              <button className="ipos-btn ipos-btn-danger" disabled={pending || typed.trim() !== p.expected}>
                {p.label}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>,
    document.body,
  );
}
