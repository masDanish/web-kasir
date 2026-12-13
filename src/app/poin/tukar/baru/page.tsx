import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Fact, Info } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { pointBalance } from "@/lib/points/points";
import { PartySelect } from "../../../keuangan/party-select";
import { editorWarehouses, pageId } from "../../../pembelian/editor-data";
import { poin } from "../../text";
import { RedeemForm } from "./redeem-form";

type SP = Promise<{ pihak?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("tukarpoin.create");
  const id = pageId(first((await searchParams).pihak));
  const customer =
    id === null
      ? null
      : await prisma.customer.findFirst({ where: { id, active: true }, select: { id: true, code: true, name: true } });
  const balance = customer ? await pointBalance(prisma, customer.id) : 0;
  const warehouses = await editorWarehouses(branch.id);
  const rewards = await prisma.pointReward.findMany({
    where: { active: true, itemUnit: { item: { active: true } } },
    include: {
      itemUnit: {
        include: {
          unit: true,
          item: {
            include: {
              image: { select: { updatedAt: true } },
              balances: { where: { warehouseId: { in: warehouses.map((w) => w.id) } } },
            },
          },
        },
      },
    },
    orderBy: [{ points: "asc" }, { id: "asc" }],
    take: 200,
  });
  const reason = !customer
    ? "Pilih pelanggan untuk melihat saldo dan hadiahnya."
    : balance <= 0
      ? "Pelanggan ini belum punya poin yang bisa ditukar."
      : rewards.length === 0
        ? "Belum ada hadiah yang berlaku. Atur di Aturan Poin & Hadiah."
        : warehouses.length === 0
          ? "Cabang ini belum punya gudang aktif."
          : null;
  return (
    <div className="flex flex-col gap-5">
      <Link href="/poin/tukar" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar tukar poin
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <PartySelect
              kind="pelanggan"
              label="Pelanggan"
              current={customer?.name ?? null}
              href="/poin/tukar/baru"
              endpoint="/api/poin/pelanggan"
            />
          </div>
          {customer && (
            <Info>
              <Fact label="Kode">{customer.code}</Fact>
              <Fact label="Saldo poin" strong>
                {poin(balance)}
              </Fact>
            </Info>
          )}
          {reason && <p className="ipos-muted">{reason}</p>}
        </div>
      </section>
      {customer && !reason && (
        <RedeemForm
          key={customer.id}
          customerId={customer.id}
          balance={balance}
          warehouses={warehouses}
          rewards={rewards.map(({ points, itemUnit: u }) => ({
            itemUnitId: u.id,
            itemId: u.itemId,
            code: u.item.code,
            name: u.item.name,
            unit: u.unit.name,
            conversion: Number(u.conversion),
            imageVersion: u.item.image?.updatedAt.getTime() ?? null,
            points,
            useSerial: u.item.useSerial,
            stock: Object.fromEntries(
              u.item.balances.map((b) => [b.warehouseId, b.qty.div(u.conversion).floor().toNumber()]),
            ),
          }))}
        />
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/poin/tukar" title="Tukar Poin Baru">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
