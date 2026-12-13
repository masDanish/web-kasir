import type { Metadata } from "next";
import { Suspense } from "react";
import { requirePermission } from "@/lib/core/auth";
import { findDisplayType } from "@/lib/pos/display-types";
import { readPosSettings } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";
import { LiveDisplay } from "./live";

export const metadata: Metadata = { title: "Layar pelanggan" };

async function Isi() {
  const { user, branch } = await requirePermission("kasir.create");
  const { displayType } = await readPosSettings(prisma, branch.id);
  // sama dengan storageKey layar kasir, jadi hanya menampilkan transaksi kasir ini
  return <LiveDisplay channel={`kasir:${branch.id}:${user.id}`} type={await findDisplayType(prisma, displayType)} />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Isi />
    </Suspense>
  );
}
