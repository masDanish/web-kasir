import type { Metadata } from "next";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { requireSession } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { selectBranch } from "./actions";

async function Daftar() {
  const session = await requireSession();
  const links = await prisma.userBranch.findMany({
    where: { userId: session.userId, branch: { active: true } },
    include: { branch: true },
  });
  if (!links.length) return <p className="ipos-muted">Anda belum diberi akses cabang. Hubungi administrator.</p>;
  return (
    <form action={selectBranch} className="flex flex-col gap-2">
      {links.map(({ branch }) => (
        <button key={branch.id} name="branchId" value={branch.id} className="ipos-panel-row ipos-panel-button">
          <strong>
            {branch.code} — {branch.name}
          </strong>
          <p className="ipos-muted text-xs mt-1">Pilih untuk melanjutkan ke dashboard</p>
        </button>
      ))}
    </form>
  );
}
export const metadata: Metadata = { title: "Pilih cabang" };

export default function Page() {
  return (
    <main className="min-h-screen flex items-center justify-center p-5" style={{ background: "var(--background)" }}>
      <section className="ipos-card w-full max-w-md">
        <div className="ipos-card-title">Pilih cabang</div>
        <div className="ipos-card-body">
          <p className="ipos-muted mb-4">Pilih cabang yang ingin kamu kelola.</p>
          <Suspense fallback={<Skeleton />}>
            <Daftar />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
