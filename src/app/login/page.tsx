"use client";
import { useActionState } from "react";
import { login } from "./actions";
export default function LoginPage() {
  const [state, action, pending] = useActionState(login, { error: "" });
  return <main className="min-h-screen flex items-center justify-center p-5" style={{background:"#eef0f4"}}>
    <section className="ipos-card w-full max-w-sm shadow-sm">
      <div className="p-6 text-center border-b" style={{borderColor:"var(--border)"}}>
        <div className="ipos-brand-mark mx-auto mb-3">◆</div><h1 className="text-xl font-bold">iPos Web</h1><p className="ipos-muted mt-1 text-xs">Masuk ke sistem kasir</p>
      </div>
      <form action={action} className="p-6 flex flex-col gap-4">
        <label className="ipos-field">Username<input name="username" required autoFocus autoComplete="username" placeholder="Masukkan username" /></label>
        <label className="ipos-field">Password<input name="password" type="password" required autoComplete="current-password" placeholder="Masukkan password" /></label>
        {state.error && <p role="alert" className="ipos-error">{state.error}</p>}
        <button disabled={pending} className="ipos-btn ipos-btn-primary w-full">{pending ? "Memeriksa..." : "Masuk"}</button>
      </form>
      <div className="text-center text-xs ipos-muted pb-5">© {new Date().getFullYear()} iPos Web</div>
    </section>
  </main>;
}
