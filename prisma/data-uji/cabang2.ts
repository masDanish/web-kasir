import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  await prisma.branch.upsert({
    where: { code: "CB2" },
    update: {},
    create: { code: "CB2", name: "Cabang Dua" },
  });
  console.log("Cabang CB2 siap");
}

main().finally(() => prisma.$disconnect());
