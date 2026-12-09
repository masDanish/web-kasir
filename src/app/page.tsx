import { Suspense } from "react";
import { requireBranch } from "@/lib/auth";
import { logout } from "./login/actions";
import Link from "next/link";

async function Beranda() {
  const { user, branch } = await requireBranch();

  return (
    <main className="p-6">
      <p className="mb-4">
        Halo, {user.username} ({user.role.name}) di {branch.name}
      </p>
      <nav className="mb-4 flex gap-4 underline">
        <Link href="/pengguna">Pengguna</Link>
        <Link href="/role">Role</Link>
        <Link href="/perusahaan">Perusahaan</Link>
      </nav>
      <form action={logout}>
        <button className="rounded border px-4 py-2">Keluar</button>
      </form>
    </main>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<p className="p-6">Memuat...</p>}>
      <Beranda />
    </Suspense>
  );
}