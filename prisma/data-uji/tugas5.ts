import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    const group = await prisma.customerGroup.upsert({
      where: { name: "UJI-GRUP" },
      update: {},
      create: { name: "UJI-GRUP" },
    });
    const sales = await prisma.salesperson.upsert({
      where: { code: "UJI-SLS" },
      update: {},
      create: { code: "UJI-SLS", name: "Sales uji" },
    });
    const parent =
      (await prisma.region.findFirst({ where: { name: "UJI-WIL", parentId: null } })) ??
      (await prisma.region.create({ data: { name: "UJI-WIL" } }));
    const sub =
      (await prisma.region.findFirst({ where: { name: "UJI-SUBWIL", parentId: parent.id } })) ??
      (await prisma.region.create({ data: { name: "UJI-SUBWIL", parentId: parent.id } }));
    await prisma.customer.upsert({
      where: { code: "UJI-CUS" },
      update: {},
      create: { code: "UJI-CUS", name: "Pelanggan uji", groupId: group.id, regionId: sub.id, salespersonId: sales.id },
    });
    console.log("Siap: UJI-GRUP, UJI-SLS, UJI-WIL > UJI-SUBWIL, semuanya dipakai pelanggan UJI-CUS");
  } else if (mode === "hapus") {
    await prisma.customer.deleteMany({ where: { code: "UJI-CUS" } });
    await prisma.region.deleteMany({ where: { name: { startsWith: "UJI-" }, parentId: { not: null } } });
    await prisma.region.deleteMany({ where: { name: { startsWith: "UJI-" } } });
    await prisma.customerGroup.deleteMany({ where: { name: { startsWith: "UJI-" } } });
    await prisma.salesperson.deleteMany({ where: { code: { startsWith: "UJI-" } } });
    console.log("Data uji dihapus");
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/tugas5.ts isi | hapus");
  }
}

main().finally(() => prisma.$disconnect());
