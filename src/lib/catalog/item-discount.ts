import { prisma } from "../core/prisma";

export function loadItemDiscounts(id: number) {
  return prisma.item.findUnique({
    where: { id },
    include: { groupDiscounts: { include: { group: true }, orderBy: [{ groupId: "asc" }, { minQty: "asc" }] } },
  });
}
export type DiscountItem = NonNullable<Awaited<ReturnType<typeof loadItemDiscounts>>>;
