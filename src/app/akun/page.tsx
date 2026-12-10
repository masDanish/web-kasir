import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { requireSession } from "@/lib/auth";
import { changePassword } from "./actions";

async function Isi() {
  const { user } = await requireSession();
  return (
    <div className="flex max-w-sm flex-col gap-3">
      <p>Akun: {user.username}</p>
      <ActionForm action={changePassword} label="Ganti password">
        <div className="flex flex-col gap-3">
          <input name="current" type="password" placeholder="Password lama"
            autoComplete="current-password" className="rounded border p-2" required />
          <input name="next" type="password" placeholder="Password baru (min. 8)"
            autoComplete="new-password" className="rounded border p-2" required />
          <input name="confirm" type="password" placeholder="Ulangi password baru"
            autoComplete="new-password" className="rounded border p-2" required />
        </div>
      </ActionForm>
    </div>
  );
}

export default function Page() {
  return (
    <main className="p-6">
      <h1 className="mb-4 text-2xl font-bold">Akun saya</h1>
      <Suspense fallback={<Skeleton />}><Isi /></Suspense>
    </main>
  );
}