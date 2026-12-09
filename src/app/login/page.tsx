"use client";

import { useActionState } from "react";
import { login } from "./actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, { error: "" });

  return (
    <main className="m-auto w-full max-w-sm p-6">
      <h1 className="mb-6 text-2xl font-bold">Masuk</h1>
      <form action={action} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          Username
          <input name="username" required autoFocus className="rounded border p-2" />
        </label>
        <label className="flex flex-col gap-1">
          Password
          <input name="password" type="password" required className="rounded border p-2" />
        </label>
        {state.error && <p role="alert" className="text-red-600">{state.error}</p>}
        <button disabled={pending} className="rounded bg-blue-700 p-2 text-white disabled:opacity-50">
          {pending ? "Memeriksa..." : "Masuk"}
        </button>
      </form>
    </main>
  );
}