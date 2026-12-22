import { Suspense } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { counterAccounts } from "@/lib/stock/stock-doc";
import { editorWarehouses } from "../../../pembelian/editor-data";
import { OPNAME } from "../../kinds";
import { ScanOpname } from "../scan";

async function Isi() {
  const { branch } = await requirePermission("opname.create");
  const warehouses = await editorWarehouses(branch.id);
  if (warehouses.length === 0)
    return (
      <section className="ipos-card ipos-card-body">
        Cabang ini belum punya gudang aktif.{" "}
        <Link href="/gudang" className="ipos-link">
          Atur gudang
        </Link>
      </section>
    );
  return (
    <ScanOpname
      warehouses={warehouses.map((w) => ({ id: w.id, name: w.name }))}
      accounts={await counterAccounts(prisma, branch.id)}
    />
  );
}

export default function Page() {
  return (
    <AppShell
      active={OPNAME.path}
      title="Opname Pindai"
      description="Pindai satu barang, isi jumlah fisiknya, lalu Simpan Opname. Selisihnya langsung mengubah stok."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
