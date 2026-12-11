"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, Power, Trash2 } from "lucide-react";
import { ErrorOverlay } from "@/components/error-overlay";

export type Result = {
  ok: boolean;
  message: string;
};

function DismissibleError({ message }: { message: string }) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <ErrorOverlay
      message={message}
      onClose={() => setDismissed(true)}
    />
  );
}

export function ActionForm({
  action,
  label,
  children,
  successHref,
  iconOnly = false,
  switchToggle = false,
  active = false,
}: {
  action: (prev: Result, data: FormData) => Promise<Result>;
  label: string;
  children: React.ReactNode;
  successHref?: string;
  iconOnly?: boolean;
  switchToggle?: boolean;
  active?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {
    ok: true,
    message: "",
  });

  const router = useRouter();
  // aksi yang menghapus/mengeluarkan data tampil merah dengan ikon tempat sampah
  const danger = label === "Hapus" || label === "Keluarkan";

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
  }, [state.message, state.ok, successHref, router]);

  return (
    <form action={formAction} className="ipos-form w-full">
      {children}

      <div
        className={
          switchToggle
            ? "ipos-form-actions ipos-form-actions-switch"
            : iconOnly
              ? "ipos-form-actions ipos-form-actions-compact"
              : "ipos-form-actions"
        }
      >
        <button
          type="submit"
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

      {!state.ok && state.message && (
        <DismissibleError
          key={state.message}
          message={state.message}
        />
      )}
    </form>
  );
}