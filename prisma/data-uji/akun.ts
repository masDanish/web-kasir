import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: "UTM" } });
    const group = await prisma.account.upsert({
      where: { code: "UJI-1" },
      update: {},
      create: { code: "UJI-1", name: "Induk uji", type: "ASSET", isGroup: true },
    });
    const used = await prisma.account.upsert({
      where: { code: "UJI-1-1" },
      update: {},
      create: { code: "UJI-1-1", name: "Akun uji (sudah dijurnal)", type: "ASSET", parentId: group.id },
    });
    const journal = await prisma.journal.upsert({
      where: { number: "UJI-JRN-1" },
      update: {},
      create: { number: "UJI-JRN-1", date: new Date(), refType: "UJI", branchId: branch.id },
    });
    if ((await prisma.journalLine.count({ where: { journalId: journal.id } })) === 0) {
      await prisma.journalLine.create({ data: { journalId: journal.id, accountId: used.id, debit: "1000" } });
    }
    console.log("Siap: UJI-1 (induk) > UJI-1-1 (detail, sudah dijurnal)");
  } else if (mode === "hapus") {
    await prisma.journalLine.deleteMany({ where: { journal: { number: "UJI-JRN-1" } } });
    await prisma.journal.deleteMany({ where: { number: "UJI-JRN-1" } });
    await prisma.account.deleteMany({ where: { code: { startsWith: "UJI-" }, parentId: { not: null } } });
    await prisma.account.deleteMany({ where: { code: { startsWith: "UJI-" } } });
    console.log("Data uji dihapus");
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/akun.ts isi | hapus");
  }
}

main().finally(() => prisma.$disconnect());
