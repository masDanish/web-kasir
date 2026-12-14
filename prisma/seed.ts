import "dotenv/config";
import bcrypt from "bcryptjs";
import { STARTER_ACCOUNTS } from "../src/lib/accounting/starter-accounts";
import { prisma } from "../src/lib/core/prisma";

async function main() {
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) throw new Error("SEED_ADMIN_PASSWORD belum diisi");

  const branch = await prisma.branch.upsert({
    where: { code: "UTM" },
    update: {},
    create: { code: "UTM", name: "Cabang Utama" },
  });

  await prisma.warehouse.upsert({
    where: { code: "GD" },
    update: {},
    create: { code: "GD", name: "Gudang Utama", branchId: branch.id },
  });

  const role = await prisma.role.upsert({
    where: { name: "Admin" },
    update: {},
    create: { name: "Admin", permissions: ["*"] },
  });

  const user = await prisma.user.upsert({
    where: { username: "admin" },
    update: {},
    create: {
      username: "admin",
      passwordHash: await bcrypt.hash(password, 12),
      roleId: role.id,
    },
  });

  await prisma.userBranch.upsert({
    where: { userId_branchId: { userId: user.id, branchId: branch.id } },
    update: {},
    create: { userId: user.id, branchId: branch.id },
  });

  // akun awal hanya untuk pemasangan baru; daftar akun yang sudah ada tidak disentuh
  if ((await prisma.account.count()) === 0) {
    await prisma.$transaction(async (tx) => {
      for (const { code, name, type, cash, keys } of STARTER_ACCOUNTS)
        await tx.account.create({
          data: {
            code,
            name,
            type,
            isCashBank: cash ?? false,
            mappings: { create: keys.map((key) => ({ branchId: branch.id, key })) },
          },
        });
    });
    console.log(`${STARTER_ACCOUNTS.length} akun awal dan Setting Perkiraan dibuat.`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
