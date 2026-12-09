"use client";
import { useActionState } from "react";
export type Result = { ok: boolean; message: string };
export function ActionForm({ action, label, children }: {
  action: (prev: Result, data: FormData) => Promise<Result>;
  label: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: true, message: "" });
  return <form action={formAction} className="ipos-form w-full">
    {children}
    <div className="ipos-form-actions">
      <button disabled={pending} className="ipos-btn ipos-btn-primary">{pending ? "Menyimpan..." : label}</button>
    </div>
    {state.message && <p role="status" className={state.ok ? "ipos-success" : "ipos-error"}>{state.message}</p>}
  </form>;
}
