import { prisma } from "../core/prisma";

export function loadAssembly(id: number) {
  return prisma.item.findUnique({
    where: { id },
    include: {
      components: {
        include: { component: { include: { units: { include: { unit: true } } } } },
        orderBy: { componentId: "asc" },
      },
    },
  });
}
export type AssemblyItem = NonNullable<Awaited<ReturnType<typeof loadAssembly>>>;
