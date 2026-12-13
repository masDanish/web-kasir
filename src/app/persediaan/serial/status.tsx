import { StatusBadge } from "@/components/status-badge";
import type { SerialStatus } from "@/generated/prisma/client";
import { SERIAL_STATUS } from "@/lib/stock/serial";

export function SerialBadge({ status, transit }: { status: SerialStatus; transit?: boolean }) {
  return (
    <StatusBadge
      active
      tone={transit ? "pending" : status === "IN_STOCK" ? "active" : "inactive"}
      activeLabel={transit ? "Dalam perjalanan" : SERIAL_STATUS[status]}
    />
  );
}

/** Serial yang pernah berada di gudang cabang ini. Serial yang tidak pernah singgah di sini tidak terlihat. */
export const seenHere = (branchId: number) => ({ history: { some: { warehouse: { branchId } } } });
