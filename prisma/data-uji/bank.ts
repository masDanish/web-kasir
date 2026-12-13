import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";

async function main() {
  const mode = process.argv[2];
  if (mode === "isi") {
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: "UTM" } });
    const user = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
    const acc = await prisma.account.upsert({
      where: { code: "UJI-ACC" },
      update: {},
      create: { code: "UJI-ACC", name: "Akun uji detail aktif", type: "ASSET" },
    });
    await prisma.account.upsert({
      where: { code: "UJI-GRP" },
      update: {},
      create: { code: "UJI-GRP", name: "Akun uji induk", type: "ASSET", isGroup: true },
    });
    await prisma.account.upsert({
      where: { code: "UJI-OFF" },
      update: {},
      create: { code: "UJI-OFF", name: "Akun uji nonaktif", type: "ASSET", active: false },
    });
    const bank = await prisma.bank.upsert({
      where: { name: "UJI-BANK" },
      update: {},
      create: { name: "UJI-BANK", debitAccountId: acc.id },
    });
    const em = await prisma.eMoneyProduct.upsert({
      where: { name: "UJI-EMONEY" },
      update: {},
      create: { name: "UJI-EMONEY", accountId: acc.id },
    });
    await prisma.payment.upsert({
      where: { number: "UJI-PAY-1" },
      update: {},
      create: {
        number: "UJI-PAY-1",
        method: "DEBIT_CARD",
        amount: "1000",
        bankId: bank.id,
        branchId: branch.id,
        userId: user.id,
      },
    });
    await prisma.payment.upsert({
      where: { number: "UJI-PAY-2" },
      update: {},
      create: {
        number: "UJI-PAY-2",
        method: "EMONEY",
        amount: "1000",
        eMoneyId: em.id,
        branchId: branch.id,
        userId: user.id,
      },
    });
    console.log(
      "Siap: bank dan e-money UJI (sudah dipakai pembayaran), akun UJI-ACC, UJI-GRP (induk), UJI-OFF (nonaktif)",
    );
  } else if (mode === "hapus") {
    await prisma.payment.deleteMany({ where: { number: { startsWith: "UJI-PAY-" } } });
    await prisma.bank.deleteMany({ where: { name: { startsWith: "UJI-" } } });
    await prisma.eMoneyProduct.deleteMany({ where: { name: { startsWith: "UJI-" } } });
    await prisma.account.deleteMany({ where: { code: { startsWith: "UJI-" } } });
    console.log("Data uji dihapus");
  } else {
    console.log("Pakai: npx tsx prisma/data-uji/bank.ts isi | hapus");
  }
}

main().finally(() => prisma.$disconnect());
