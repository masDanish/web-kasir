import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { requireSession } from "@/lib/core/auth";
import { changePassword } from "./actions";

async function Isi() {
  const { user } = await requireSession();
  return (
    <section className="ipos-card mx-auto w-full max-w-lg">
      <div className="ipos-card-title">Ganti password · {user.username}</div>
      <div className="ipos-card-body">
        <ActionForm action={changePassword} label="Ganti password">
          <div className="flex flex-col gap-4">
            <label className="ipos-field">
              Password lama
              <input
                name="current"
                type="password"
                placeholder="Masukkan password lama"
                autoComplete="current-password"
                required
              />
            </label>
            <label className="ipos-field">
              Password baru
              <input
                name="next"
                type="password"
                placeholder="Minimal 8 karakter"
                autoComplete="new-password"
                required
              />
            </label>
            <label className="ipos-field">
              Ulangi password baru
              <input
                name="confirm"
                type="password"
                placeholder="Ketik ulang password baru"
                autoComplete="new-password"
                required
              />
            </label>
          </div>
        </ActionForm>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <AppShell active="/akun" title="Akun Saya" description="Ubah password untuk akun yang sedang masuk.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
