import { Suspense } from "react";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function Daftar() {
  await requirePermission("user.view");
  const users = await prisma.user.findMany({ select: { id: true, username: true } });
  return <ul>{users.map((u) => <li key={u.id}>{u.username}</li>)}</ul>;
}

export default function Page() {
  return (
    <main className="p-6">
      <Suspense fallback={<p>Memuat...</p>}>
        <Daftar />
      </Suspense>
    </main>
  );
}