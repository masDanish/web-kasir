import { StatusBadge } from "@/components/status-badge";
import { ORDER_STATE_LABEL, type OrderState } from "@/lib/purchase/purchase-order";

const TONE: Record<OrderState, "active" | "inactive" | "pending"> = {
  DRAFT: "inactive",
  WAITING: "pending",
  PARTIAL: "pending",
  DONE: "active",
  CLOSED: "inactive",
  VOID: "inactive",
};

export function OrderBadge({
  state,
  labels = ORDER_STATE_LABEL,
}: {
  state: OrderState;
  labels?: Record<OrderState, string>;
}) {
  return <StatusBadge active tone={TONE[state]} activeLabel={labels[state]} />;
}

export const tanggal = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("id-ID", { timeZone, dateStyle: "medium" }).format(at);
