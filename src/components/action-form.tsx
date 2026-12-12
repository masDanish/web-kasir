"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, LoaderCircle, Power, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ErrorOverlay } from "@/components/error-overlay";

export type Result = {
  ok: boolean;
  message: string;
};

export function ActionForm({
  action,
  label,
  children,
  successHref,
  iconOnly = false,
  switchToggle = false,
  active = false,
  itemName,
  itemKind,
  confirmMessage,
  sticky = false,
  cancelHref,
  cancelLabel = "Batal",
}: {
  action: (prev: Result, data: FormData) => Promise<Result>;
  label: string;
  children: React.ReactNode;
  successHref?: string;
  iconOnly?: boolean;
  switchToggle?: boolean;
  active?: boolean;
  /** nama data yang dihapus, dipakai pada dialog konfirmasi: Hapus Merek "X"? */
  itemName?: string;
  /** jenis data (Merek, Gudang, ...), dipakai pada dialog konfirmasi */
  itemKind?: string;
  /** ganti kalimat penjelasan pada dialog konfirmasi */
  confirmMessage?: string;
  /** tombol simpan menempel di bawah layar (untuk form panjang) */
  sticky?: boolean;
  /** bila diisi, tombol "Batal" tampil di samping tombol simpan */
  cancelHref?: string;
  cancelLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {
    ok: true,
    message: "",
  });

  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);
  // hasil error yang sudah ditutup; hasil baru (objek baru) selalu tampil lagi
  const [dismissed, setDismissed] = useState<Result | null>(null);

  // aksi yang menghapus/mengeluarkan data tampil merah dengan ikon tempat sampah, dan minta konfirmasi
  const danger = label === "Hapus" || label === "Keluarkan";
  // form isian: kesalahan tampil sebagai banner di atas form.
  // aksi di baris tabel (hapus, toggle): kesalahan tetap modal, karena biasanya serius (mis. data sedang dipakai).
  const inlineError = !iconOnly && !switchToggle;
  const showError = !state.ok && !!state.message && dismissed !== state;

  useEffect(() => {
    if (!state.ok || !state.message) return;

    sessionStorage.setItem("ipos_success_toast", state.message);

    window.dispatchEvent(
      new CustomEvent("ipos:success", {
        detail: state.message,
      })
    );

    if (successHref) {
      router.push(successHref);
    }
  }, [state, successHref, router]);

  useEffect(() => {
    if (showError && inlineError) {
      bannerRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [showError, inlineError, state]);

  const kindText = itemKind ? `${itemKind} ` : "";
  const confirmTitle = itemName
    ? `${label} ${kindText}“${itemName}”?`
    : itemKind
      ? `${label} ${itemKind} ini?`
      : `${label} data ini?`;
  const confirmBody =
    confirmMessage ??
    (label === "Keluarkan" ? "Data akan dikeluarkan dari daftar ini." : "Data yang dihapus tidak dapat dikembalikan.");

  return (
    <form
      ref={formRef}
      action={formAction}
      // React mengosongkan form setelah aksi selesai; bila ditolak, ketikan pengguna harus tetap ada
      onReset={(e) => { if (!state.ok) e.preventDefault(); }}
      className="ipos-form w-full"
    >
      {inlineError && showError && (
        <div ref={bannerRef} className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{state.message}</span>
          <button type="button" aria-label="Tutup pesan kesalahan" onClick={() => setDismissed(state)}>
            <X size={16} />
          </button>
        </div>
      )}

      {children}

      <div
        className={
          switchToggle
            ? "ipos-form-actions ipos-form-actions-switch"
            : iconOnly
              ? "ipos-form-actions ipos-form-actions-compact"
              : `ipos-form-actions${sticky ? " ipos-form-actions-sticky" : ""}`
        }
      >
        {cancelHref && !iconOnly && !switchToggle && (
          <Link href={cancelHref} className="ipos-btn ipos-form-cancel">{cancelLabel}</Link>
        )}
        <button
          type={danger ? "button" : "submit"}
          onClick={danger ? () => setConfirming(true) : undefined}
          disabled={pending}
          role={switchToggle ? "switch" : undefined}
          aria-checked={switchToggle ? active : undefined}
          className={
            switchToggle
              ? `ipos-toggle ${active ? "is-active" : "is-inactive"}`
              : iconOnly
                ? `ipos-icon-btn ipos-table-action-button ${
                    label === "Hapus"
                      ? "ipos-icon-danger"
                      : label === "Nonaktifkan"
                        ? "ipos-icon-neutral"
                        : "ipos-icon-success"
                  }`
                : "ipos-btn ipos-btn-primary"
          }
          aria-label={pending ? `${label}, sedang diproses` : label}
          aria-haspopup={danger ? "dialog" : undefined}
          title={label}
        >
          {switchToggle ? (
            <>
              <span className="ipos-toggle-thumb">
                {pending && (
                  <LoaderCircle size={11} className="ipos-spin" />
                )}
              </span>
              <span className="sr-only">{label}</span>
            </>
          ) : pending ? (
            <LoaderCircle size={16} className="ipos-spin" />
          ) : danger ? (
            <Trash2 size={16} />
          ) : label === "Nonaktifkan" ? (
            <Power size={16} />
          ) : iconOnly ? (
            <Check size={16} />
          ) : null}

          {!iconOnly &&
            !switchToggle &&
            (pending ? "Menyimpan..." : label)}
        </button>
      </div>

      {confirming && (
        <ConfirmDialog
          title={confirmTitle}
          message={confirmBody}
          confirmLabel={label}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            formRef.current?.requestSubmit();
          }}
        />
      )}

      {!inlineError && showError && (
        <ErrorOverlay message={state.message} onClose={() => setDismissed(state)} />
      )}
    </form>
  );
}
