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
  const s = await readPosSettings(prisma, branch.id);
  if (!s.displayOn) return <p className="p-6">Layar pelanggan dimatikan di Pengaturan Kasir cabang ini.</p>;
  const type = await findDisplayType(prisma, s.displayType);
  const welcome = [s.displayText1, s.displayText2].join("\n").trim();
  // sama dengan storageKey layar kasir, jadi hanya menampilkan transaksi kasir ini
  return <LiveDisplay channel={`kasir:${branch.id}:${user.id}`} type={welcome ? { ...type, welcome } : type} />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Isi />
    </Suspense>
  );
}
