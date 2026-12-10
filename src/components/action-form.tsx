"use client";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
export type Result = { ok: boolean; message: string };
export function ActionForm({ action, label, children, successHref }: {
  action: (prev: Result, data: FormData) => Promise<Result>;
  label: string;
  children: React.ReactNode;
  successHref?: string;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: true, message: "" });
  const router = useRouter();
  useEffect(() => { if (state.ok && state.message && successHref) router.push(successHref); }, [state, successHref, router]);
  return <form action={formAction} className="ipos-form w-full">
    {children}
    <div className="ipos-form-actions">
      <button disabled={pending} className="ipos-btn ipos-btn-primary">{pending ? "Menyimpan..." : label}</button>
    </div>
    {state.message && <p role="status" className={state.ok ? "ipos-success" : "ipos-error"}>{state.message}</p>}
  </form>;
}
