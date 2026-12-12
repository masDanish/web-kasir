import { StatusBadge } from "@/components/status-badge";
import { ORDER_STATE_LABEL, type OrderState } from "@/lib/purchase-order";

const TONE: Record<OrderState, "active" | "inactive" | "pending"> = { DRAFT: "inactive", WAITING: "pending", PARTIAL: "pending", DONE: "active", CLOSED: "inactive", VOID: "inactive" };

export function OrderBadge({ state }: { state: OrderState }) {
  return <StatusBadge active tone={TONE[state]} activeLabel={ORDER_STATE_LABEL[state]} />;
}

export const tanggal = (at: Date, timeZone: string) => new Intl.DateTimeFormat("id-ID", { timeZone, dateStyle: "medium" }).format(at);
