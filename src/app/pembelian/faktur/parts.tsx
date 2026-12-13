import { StatusBadge } from "@/components/status-badge";
import type { Prisma } from "@/generated/prisma/client";

export function InvoiceBadge({ status, balance }: { status: string; balance: Prisma.Decimal }) {
  if (status === "VOID") return <StatusBadge active tone="inactive" activeLabel="Dibatalkan" />;
  if (status === "DRAFT") return <StatusBadge active tone="inactive" activeLabel="Draf" />;
  return balance.gt(0) ? (
    <StatusBadge active tone="pending" activeLabel="Belum lunas" />
  ) : (
    <StatusBadge active activeLabel="Lunas" />
  );
}
