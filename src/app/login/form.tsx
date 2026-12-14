"use client";
import { useActionState, useState, type ReactNode } from "react";
import { AlertCircle, Eye, EyeOff, Building2 } from "lucide-react";
import { login } from "./actions";

export function LoginForm({ name }: { name: ReactNode }) {
  const [state, action, pending] = useActionState(login, { error: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  return (
    <main className="ipos-login min-h-screen">
      <section className="ipos-login-brand" aria-label="Tentang aplikasi">
        <div className="ipos-login-brand-content">
          <span className="ipos-brand-mark">
            <Building2 size={21} />
          </span>
          <h1>{name}</h1>
          <p>Sistem terpadu untuk mengelola penjualan dan persediaan bisnis.</p>
        </div>
      </section>
      <section className="ipos-login-panel">
        <div className="ipos-card ipos-login-card">
          <div className="ipos-login-heading">
            <div className="ipos-brand-mark">
              <Building2 size={19} />
            </div>
            <h2>Masuk ke {name}</h2>
            <p className="ipos-muted">Masukkan akun Anda untuk melanjutkan.</p>
          </div>
          <form action={action} className="p-6 flex flex-col gap-4">
            <label className="ipos-field">
              Username
              <input name="username" required autoFocus autoComplete="username" placeholder="Masukkan username" />
            </label>
            <label className="ipos-field">
              Password
              <span className="ipos-password-field">
                <input
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  placeholder="Masukkan password"
                  onKeyDown={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                  onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                />
                <button
                  type="button"
                  className="ipos-password-toggle"
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>
            {capsLock && (
              <p className="ipos-caps-lock" role="status">
                Caps Lock aktif
              </p>
            )}
            {state.error && (
              <div className="ipos-banner" role="alert">
                <AlertCircle size={17} />
                <span>{state.error}</span>
              </div>
            )}
            <button disabled={pending} className="ipos-btn ipos-btn-primary w-full">
              {pending ? "Memeriksa..." : "Masuk"}
            </button>
          </form>
          <div className="text-center text-xs ipos-muted pb-5">© {name}</div>
        </div>
      </section>
    </main>
  );
}
