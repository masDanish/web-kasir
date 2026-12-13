import "dotenv/config";
import { nextNumber } from "../../src/lib/core/numbering";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const branch = await prisma.branch.findUniqueOrThrow({ where: { code: "UTM" } });
  const numbers = await Promise.all(
    Array.from({ length: 20 }, () =>
      prisma.$transaction((tx) => nextNumber(tx, branch, "UJI"), { maxWait: 10000, timeout: 10000 }),
    ),
  );
  const unique = new Set(numbers).size;
  console.log(numbers.sort());
  console.log(unique === 20 ? "LULUS" : `GAGAL: hanya ${unique} unik`);
  await prisma.numberSequence.deleteMany({ where: { code: "UJI" } });
}

main().finally(() => prisma.$disconnect());
