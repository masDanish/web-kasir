import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    const utm = await prisma.branch.findUniqueOrThrow({ where: { code: "UTM" } });
    const cb2 = await prisma.branch.upsert({
      where: { code: "CB2" },
      update: {},
      create: { code: "CB2", name: "Cabang Dua" },
    });
    await prisma.warehouse.upsert({
      where: { code: "UJI-GDX" },
      update: {},
      create: { code: "UJI-GDX", name: "Gudang uji cabang lain", branchId: cb2.id },
    });
    const used = await prisma.warehouse.upsert({
      where: { code: "UJI-GDP" },
      update: {},
      create: { code: "UJI-GDP", name: "Gudang uji (punya stok)", branchId: utm.id },
    });
    const item = await prisma.item.upsert({
      where: { code: "UJI-ITEM-G" },
      update: {},
      create: { code: "UJI-ITEM-G", name: "Item uji gudang" },
    });
    await prisma.stockBalance.upsert({
      where: { itemId_warehouseId: { itemId: item.id, warehouseId: used.id } },
      update: {},
      create: { itemId: item.id, warehouseId: used.id, qty: 5 },
    });
    console.log("Siap: UJI-GDX (Cabang Dua), UJI-GDP (Cabang Utama, punya stok 5)");
  } else if (mode === "hapus") {
    await prisma.stockBalance.deleteMany({ where: { warehouse: { code: { startsWith: "UJI-" } } } });
    await prisma.warehouse.deleteMany({ where: { code: { startsWith: "UJI-" } } });
    await prisma.item.deleteMany({ where: { code: "UJI-ITEM-G" } });
    console.log("Data uji dihapus");
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/gudang.ts isi | hapus");
  }
}

main().finally(() => prisma.$disconnect());
