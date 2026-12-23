import type { Metadata } from "next";
import { readGeneral } from "@/lib/core/app-settings";
import { viewOptionsOf } from "@/components/view-options";
import { waktu } from "@/lib/core/format";
import Link from "next/link";
import { Suspense } from "react";
import { FreshPage } from "@/components/fresh-page";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { readPosSettings } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";
import { findOpenShift } from "@/lib/pos/shift";
import { PosLoader } from "./pos-loader";

export const metadata: Metadata = { title: "Kasir" };

function Info({ title, text, href, label }: { title: string; text: string; href: string; label: string }) {
  return (
    <main className="ipos-pos-info">
      <section className="ipos-card">
        <div className="ipos-card-title">{title}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <p>{text}</p>
          <div className="flex gap-3">
            <Link href={href} className="ipos-btn ipos-btn-primary" autoFocus>
              {label}
            </Link>
            <Link href="/" className="ipos-btn">
              Dashboard
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

async function Isi() {
  const { user, branch } = await requirePermission("kasir.create");
  const shift = await findOpenShift(prisma, branch.id, user.id);
  if (!shift)
    return (
      <Info
        title="Shift belum dibuka"
        text="Penjualan hanya bisa dilakukan saat shift terbuka."
        href="/kasir/shift"
        label="Buka shift"
      />
    );
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, active: true },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  if (warehouses.length === 0)
    return (
      <Info
        title="Gudang belum ada"
        text="Cabang ini belum punya gudang aktif, jadi stok tidak bisa dikurangi."
        href="/gudang"
        label="Atur gudang"
      />
    );
  const heldCount = await prisma.document.count({
    where: { type: "POS_SALE", status: "DRAFT", branchId: branch.id, userId: user.id },
  });
  const pick = { where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" as const } };
  const banks = await prisma.bank.findMany(pick);
  const wallets = await prisma.eMoneyProduct.findMany(pick);
  const { autoPrint, displayOn } = await readPosSettings(prisma, branch.id);
  return (
    <PosLoader
      storageKey={`kasir:${branch.id}:${user.id}`}
      branchName={branch.name}
      cashier={user.username}
      shiftSince={waktu(shift.openedAt, branch.timezone)}
      warehouses={warehouses}
      heldCount={heldCount}
      banks={banks}
      wallets={wallets}
      autoPrint={autoPrint}
      display={displayOn}
      view={viewOptionsOf(await readGeneral())}
      limits={user.role.permissions.includes("*") ? [] : user.role.limits}
    />
  );
}

export default function Page() {
  return (
    <FreshPage>
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </FreshPage>
  );
}
