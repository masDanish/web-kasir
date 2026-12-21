// Pemeriksaan bersama: DocumentLine.netTotal (dasar laporan per barang) harus berjumlah total - pajak - biaya lain di tiap dokumen.
import { prisma } from "../../src/lib/core/prisma";

/** Nomor dokumen terposting atau batal yang netTotal-nya tidak cocok. Draf dan saldo awal hutang piutang tidak punya nilai ini. */
export async function netTidakCocok(branchId: number): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ number: string; net: string; harus: string }[]>`
    SELECT d."number", COALESCE(SUM(l."netTotal"), 0)::text AS "net", (d."total" - d."tax" - CASE WHEN d."otherCostSeparate" THEN 0 ELSE d."otherCost" END - d."rounding")::text AS "harus"
    FROM "Document" d LEFT JOIN "DocumentLine" l ON l."documentId" = d."id"
    WHERE d."branchId" = ${branchId} AND d."status" <> 'DRAFT' AND d."type" NOT IN ('OPENING_PAYABLE', 'OPENING_RECEIVABLE')
    GROUP BY d."id" HAVING COALESCE(SUM(l."netTotal"), 0) <> d."total" - d."tax" - CASE WHEN d."otherCostSeparate" THEN 0 ELSE d."otherCost" END - d."rounding"`;
  return rows.map((r) => `${r.number}: netTotal ${r.net}, seharusnya ${r.harus}`);
}
