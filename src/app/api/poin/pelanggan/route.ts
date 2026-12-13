import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { pointBalances } from "@/lib/points/points";
import { partyOptions } from "@/lib/pos/pos-catalog";
import { denied, reply } from "../../pembelian/context";

// Pilihan pelanggan beserta saldo poinnya, untuk tukar poin.
export async function GET(req: Request) {
  if (!(await apiContext("tukarpoin.create"))) return denied();
  const rows = await partyOptions("pelanggan", new URL(req.url).searchParams.get("q") ?? "");
  const balances = await pointBalances(
    prisma,
    rows.map((r) => r.id),
  );
  return reply({
    rows: rows.map((r) => ({ ...r, info: `${r.info} · ${(balances.get(r.id) ?? 0).toLocaleString("id-ID")} poin` })),
  });
}
