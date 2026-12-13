import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    const unit = await prisma.unit.upsert({ where: { name: "UJI-SAT" }, update: {}, create: { name: "UJI-SAT" } });
    const cat = await prisma.category.upsert({
      where: { name: "UJI-JENIS" },
      update: {},
      create: { name: "UJI-JENIS" },
    });
    const brand = await prisma.brand.upsert({
      where: { name: "UJI-MEREK" },
      update: {},
      create: { name: "UJI-MEREK" },
    });
    const item = await prisma.item.upsert({
      where: { code: "UJI-ITEM" },
      update: {},
      create: { code: "UJI-ITEM", name: "Item uji", categoryId: cat.id, brandId: brand.id },
    });
    await prisma.itemUnit.upsert({
      where: { itemId_unitId: { itemId: item.id, unitId: unit.id } },
      update: {},
      create: { itemId: item.id, unitId: unit.id, conversion: 1 },
    });
    console.log("Data uji siap: UJI-SAT, UJI-JENIS, UJI-MEREK (dipakai UJI-ITEM)");
  } else if (mode === "hapus") {
    await prisma.itemUnit.deleteMany({ where: { item: { code: "UJI-ITEM" } } });
    await prisma.item.deleteMany({ where: { code: "UJI-ITEM" } });
    await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI-" } } });
    await prisma.category.deleteMany({ where: { name: { startsWith: "UJI-" } } });
    await prisma.brand.deleteMany({ where: { name: { startsWith: "UJI-" } } });
    console.log("Data uji dihapus");
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/master.ts isi   atau   hapus");
  }
}

main().finally(() => prisma.$disconnect());
