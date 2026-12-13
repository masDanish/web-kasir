import "dotenv/config";
import bcrypt from "bcryptjs";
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
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
