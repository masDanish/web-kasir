"use client";

import { useActionState } from "react";

export type Result = { ok: boolean; message: string };

export function ActionForm({
  action,
  label,
  children,
}: {
  action: (prev: Result, data: FormData) => Promise<Result>;
  label: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: true, message: "" });

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3 rounded border p-3">
      {children}
      <button disabled={pending} className="rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50">
        {label}
      </button>
      {state.message && (
        <p role="status" className={state.ok ? "text-green-700" : "text-red-600"}>
          {state.message}
        </p>
      )}
    </form>
  );
}