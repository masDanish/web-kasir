import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Fact, Info } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { readGeneral } from "@/lib/core/app-settings";
import { requireBranch } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { version } from "../../../package.json";

async function Isi() {
  const { user, branch } = await requireBranch();
  const [{ appName }, company] = await Promise.all([readGeneral(), readCompany(prisma, branch)]);
  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">{appName}</div>
      <div className="ipos-card-body flex flex-col gap-4">
        <p>
          Aplikasi kasir dan pembukuan untuk usaha dengan banyak cabang dan gudang: pembelian, penjualan, persediaan,
          dan akuntansi dalam satu tempat.
        </p>
        <Info>
          <Fact label="Versi">{version}</Fact>
          <Fact label="Nama usaha">{company.name}</Fact>
          <Fact label="Cabang aktif">
            {branch.name} ({branch.code})
          </Fact>
          <Fact label="Zona waktu cabang">{branch.timezone}</Fact>
          <Fact label="Pengguna">{user.username}</Fact>
          <Fact label="Kelompok akses">{user.role.name}</Fact>
        </Info>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <AppShell active="/informasi" title="Informasi" description="Tentang program dan sesi yang sedang dipakai.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
