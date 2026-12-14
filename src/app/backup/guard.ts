import type { Result } from "@/components/action-form";
import { BackupError } from "@/lib/backup/pg";
import { requireAdmin } from "@/lib/core/auth";
import { verifyPassword } from "@/lib/core/password";

type User = Awaited<ReturnType<typeof requireAdmin>>["user"];

/** Galat yang pesannya aman ditampilkan; selain itu dicatat di server dan dilempar lagi. */
export async function report(fn: () => Promise<string>): Promise<Result> {
  try {
    return { ok: true, message: await fn() };
  } catch (e) {
    if (e instanceof BackupError) return { ok: false, message: e.message };
    throw e;
  }
}

/** Tindakan atas seluruh data: hanya role Admin, dan passwordnya diminta lagi walaupun sudah masuk. */
export async function dangerous(form: FormData, fn: (user: User) => Promise<string>): Promise<Result> {
  const { user } = await requireAdmin();
  if (!(await verifyPassword(user, String(form.get("password") ?? ""))))
    return { ok: false, message: "Password Anda salah. Lima kali salah mengunci akun selama 15 menit." };
  return report(() => fn(user));
}
