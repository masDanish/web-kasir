import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: "UTM" } });
    const user = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
    const sup = await prisma.supplier.upsert({
      where: { code: "UJI-SUP" },
      update: {},
      create: { code: "UJI-SUP", name: "Supplier uji (punya transaksi)" },
    });
    await prisma.document.upsert({
      where: { number: "UJI-DOC-1" },
      update: {},
      create: { number: "UJI-DOC-1", type: "PURCHASE", supplierId: sup.id, userId: user.id, branchId: branch.id },
    });
    console.log("Siap: UJI-SUP punya 1 dokumen pembelian");
  } else if (mode === "banyak") {
    await prisma.supplier.createMany({
      data: Array.from({ length: 1000 }, (_, i) => ({
        code: `UJI-S${String(i + 1).padStart(4, "0")}`,
        name: `Supplier uji ${i + 1}`,
      })),
      skipDuplicates: true,
    });
    console.log("1000 supplier uji dibuat");
  } else if (mode === "hapus") {
    await prisma.document.deleteMany({ where: { number: "UJI-DOC-1" } });
    await prisma.supplier.deleteMany({ where: { code: { startsWith: "UJI-" } } });
    console.log("Data uji dihapus");
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/supplier.ts isi | banyak | hapus");
  }
}

main().finally(() => prisma.$disconnect());
