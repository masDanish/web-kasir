import { Suspense } from "react";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { selectBranch } from "./actions";

async function Daftar() {
  const session = await requireSession();
  const links = await prisma.userBranch.findMany({
    where: { userId: session.userId, branch: { active: true } },
    include: { branch: true },
  });

  if (links.length === 0) return <p>Anda belum diberi akses cabang.</p>;

  return (
    <form action={selectBranch} className="flex flex-col gap-2">
      {links.map(({ branch }) => (
        <button key={branch.id} name="branchId" value={branch.id} className="rounded border p-3 text-left">
          {branch.code} - {branch.name}
        </button>
      ))}
    </form>
  );
}

export default function Page() {
  return (
    <main className="m-auto w-full max-w-sm p-6">
      <h1 className="mb-4 text-2xl font-bold">Pilih cabang</h1>
      <Suspense fallback={<p>Memuat...</p>}>
        <Daftar />
      </Suspense>
    </main>
  );
}