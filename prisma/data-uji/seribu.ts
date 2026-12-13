import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    await prisma.unit.createMany({
      data: Array.from({ length: 1000 }, (_, i) => ({ name: `UJI-${String(i + 1).padStart(4, "0")}` })),
      skipDuplicates: true,
    });
  } else if (mode === "hapus") {
    await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI-" } } });
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/seribu.ts isi   atau   hapus");
    return;
  }
  console.log("Jumlah satuan UJI-:", await prisma.unit.count({ where: { name: { startsWith: "UJI-" } } }));
}

main().finally(() => prisma.$disconnect());
