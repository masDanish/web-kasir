import { openBills } from "@/lib/accounting/settlement";
import { apiContext } from "@/lib/core/auth";
import { tanggal } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { denied, reply } from "../context";

/** Faktur satu supplier yang masih punya sisa hutang, untuk dipotong retur. */
export async function GET(req: Request) {
  const ctx = await apiContext("returbeli.create");
  if (!ctx) return denied();
  const raw = new URL(req.url).searchParams.get("supplier") ?? "";
  const partyId = /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : 0;
  const bills = partyId ? await openBills(prisma, "hutang", { branchId: ctx.branch.id, partyId, take: 200 }) : [];
  return reply({
    rows: bills.map((b) => ({
      id: b.id,
      number: b.externalNo ? `${b.externalNo} (${b.number})` : b.number,
      due: b.dueDate ? tanggal(b.dueDate, ctx.branch.timezone) : "-",
      balance: b.balance,
    })),
  });
}
