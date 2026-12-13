import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: "UTM" } });
    const user = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
    const cus = await prisma.customer.upsert({
      where: { code: "UJI-PLG" },
      update: {},
      create: { code: "UJI-PLG", name: "Pelanggan uji (punya transaksi)" },
    });
    await prisma.document.upsert({
      where: { number: "UJI-DOC-2" },
      update: {},
      create: { number: "UJI-DOC-2", type: "SALE", customerId: cus.id, userId: user.id, branchId: branch.id },
    });
    console.log("Siap: UJI-PLG punya 1 dokumen penjualan");
  } else if (mode === "banyak") {
    await prisma.customer.createMany({
      data: Array.from({ length: 1000 }, (_, i) => ({
        code: `UJI-C${String(i + 1).padStart(4, "0")}`,
        name: `Pelanggan uji ${i + 1}`,
      })),
      skipDuplicates: true,
    });
    console.log("1000 pelanggan uji dibuat");
  } else if (mode === "hapus") {
    await prisma.document.deleteMany({ where: { number: "UJI-DOC-2" } });
    await prisma.customer.deleteMany({ where: { code: { startsWith: "UJI-" } } });
    console.log("Data uji dihapus");
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/pelanggan.ts isi | banyak | hapus");
  }
}

main().finally(() => prisma.$disconnect());
