import { controlAccounts } from "../accounting/finance";
import { prisma } from "../core/prisma";

export type AccountOption = { id: number; name: string };

/**
 * Pilihan akun di formulir pembelian (tombol akun kecil di iPOS). cash = akun kas atau bank,
 * other = akun pajak atau biaya. Akun kendali (hutang, piutang, uang muka, persediaan) tidak ditawarkan;
 * server memeriksanya lagi saat menyimpan dan memposting.
 */
export async function purchaseAccountOptions(
  branchId: number,
  keep: (number | null)[] = [], // akun yang sudah terpilih tetap terlihat walau kini nonaktif
): Promise<{ cash: AccountOption[]; other: AccountOption[] }> {
  const control = await controlAccounts(prisma, branchId);
  const kept = keep.filter((x): x is number => x !== null);
  const rows = await prisma.account.findMany({
    where: { isGroup: false, OR: [{ active: true }, { id: { in: kept } }] },
    select: { id: true, code: true, name: true, isCashBank: true },
    orderBy: { code: "asc" },
  });
  const option = (a: (typeof rows)[number]) => ({ id: a.id, name: `${a.code} ${a.name}` });
  return {
    cash: rows.filter((a) => a.isCashBank && !control.has(a.id)).map(option),
    other: rows.filter((a) => !a.isCashBank && !control.has(a.id)).map(option),
  };
}
