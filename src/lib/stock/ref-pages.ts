import { can } from "../core/auth";
import { prisma } from "../core/prisma";

/** Halaman rincian dan menu tiap jenis dokumen yang menggerakkan stok. */
export const REF_PAGES: Record<string, [path: string, menu: string]> = {
  OPENING: ["/saldo-awal", "saldoawal"],
  PURCHASE: ["/pembelian/faktur", "pembelian"],
  PURCHASE_RETURN: ["/pembelian/retur", "returbeli"],
  SALE: ["/penjualan/faktur", "penjualan"],
  POS_SALE: ["/kasir/nota", "kasir"],
  SALES_RETURN: ["/penjualan/retur", "returjual"],
  ITEM_IN: ["/persediaan/masuk", "itemmasuk"],
  ITEM_OUT: ["/persediaan/keluar", "itemkeluar"],
  OPNAME: ["/persediaan/opname", "opname"],
  TRANSFER: ["/persediaan/transfer", "transfer"],
  POINT_REDEEM: ["/poin/tukar", "poin"],
  TRANSFER_TERIMA: ["/persediaan/transfer", "transfer"],
};

/** Alamat rincian satu dokumen, atau null bila jenisnya tidak punya halaman atau pengguna tidak berhak melihatnya. */
export function refHref(refType: string, id: number, permissions: string[]): string | null {
  const page = REF_PAGES[refType.replace(/_VOID$/, "")];
  return page && can(permissions, `${page[1]}.view`) ? `${page[0]}/${id}` : null;
}

/** Alamat rincian menurut nomor dokumen, hanya dokumen yang boleh dilihat cabang ini. */
export async function refLinks(
  branchId: number,
  permissions: string[],
  refs: { refType: string; refNo: string | null }[],
): Promise<Map<string, string>> {
  const numbers = [...new Set(refs.flatMap((r) => r.refNo ?? []))];
  if (numbers.length === 0) return new Map();
  const here = { branchId };
  const select = { id: true, number: true } as const;
  const [docs, stockDocs] = await Promise.all([
    prisma.document.findMany({ where: { number: { in: numbers }, ...here }, select }),
    // transfer antar cabang dilihat kedua cabang
    prisma.stockDocument.findMany({
      where: { number: { in: numbers }, OR: [here, { type: "TRANSFER", toWarehouse: here }] },
      select,
    }),
  ]);
  const ids = new Map([...docs, ...stockDocs].map((d) => [d.number, d.id]));
  return new Map(
    refs.flatMap((r): [string, string][] => {
      const id = r.refNo === null ? undefined : ids.get(r.refNo);
      const href = id === undefined ? null : refHref(r.refType, id, permissions);
      return href ? [[r.refNo!, href]] : [];
    }),
  );
}
