// Uji layanan pembelian, Modul 6. Memakai cabang uji sendiri (UJI6), dihapus otomatis.
//   npx tsx prisma/uji/test-beli.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { JournalError } from "../../src/lib/accounting/journal";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import {
  parseDraft,
  parseMoneyInput,
  PurchaseError,
  readVoidReason,
  type PurchaseCtx,
} from "../../src/lib/purchase/purchase";
import {
  deleteInvoice,
  payableOf,
  postInvoice,
  saveInvoice,
  voidInvoice,
} from "../../src/lib/purchase/purchase-invoice";
import {
  closeOrder,
  deleteOrder,
  depositOf,
  moveDeposit,
  orderState,
  postOrder,
  saveOrder,
  voidOrder,
} from "../../src/lib/purchase/purchase-order";
import {
  loadReturnable,
  parseFreeReturn,
  parseReturn,
  postFreeReturn,
  postReturn,
  quoteReturn,
  voidReturn,
} from "../../src/lib/purchase/purchase-return";
import { postStockOut, StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";

const D = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
async function tolak(nama: string, fn: () => unknown, potongan: string) {
  try {
    await fn();
    gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const ok =
      (e instanceof PurchaseError || e instanceof JournalError || e instanceof StockError) &&
      e.message.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function bersihkan() {
  const branch = { code: { startsWith: "UJI6" } };
  const item = { code: { startsWith: "UJI6" } };
  const document = { branch };
  await prisma.depositUsage.deleteMany({ where: { orderDocument: { branch } } });
  await prisma.returnOffset.deleteMany({ where: { returnDocument: { branch } } });
  await prisma.paymentAllocation.deleteMany({ where: { payment: { branch } } });
  await prisma.payment.deleteMany({ where: { branch } });
  await prisma.documentLine.deleteMany({ where: { document } });
  await prisma.document.deleteMany({ where: { branch } });
  await prisma.journalLine.deleteMany({ where: { journal: { branch } } });
  await prisma.journal.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.journal.deleteMany({ where: { branch } });
  const refs = await prisma.stockMovement.findMany({
    where: { item },
    select: { refType: true, refNo: true },
    distinct: ["refType", "refNo"],
  });
  for (const r of refs) await prisma.stockPosting.deleteMany({ where: r });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { item } } });
  await prisma.stockMovement.deleteMany({ where: { item } });
  await prisma.stockLayer.deleteMany({ where: { item } });
  await prisma.stockBalance.deleteMany({ where: { item } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI6" } } });
  await prisma.supplier.deleteMany({ where: { code: { startsWith: "UJI6" } } });
  await prisma.bank.deleteMany({ where: { name: { startsWith: "UJI6" } } });
  await prisma.accountMapping.deleteMany({ where: { branch } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI6" } } });
  await prisma.numberSequence.deleteMany({ where: { branch } });
  await prisma.warehouse.deleteMany({ where: { branch } });
  await prisma.user.deleteMany({ where: { username: { startsWith: "uji6" } } });
  await prisma.role.deleteMany({ where: { name: { startsWith: "UJI6" } } });
  await prisma.branch.deleteMany({ where: branch });
}

async function main() {
  await bersihkan();
  const cab = await prisma.branch.create({ data: { code: "UJI6", name: "Cabang uji" } });
  const lain = await prisma.branch.create({ data: { code: "UJI6B", name: "Cabang uji lain" } });
  const gd = await prisma.warehouse.create({ data: { code: "UJI6-GD", name: "Gudang uji", branchId: cab.id } });
  const gdLain = await prisma.warehouse.create({ data: { code: "UJI6-GL", name: "Gudang lain", branchId: lain.id } });
  const role = await prisma.role.create({ data: { name: "UJI6", permissions: [] } });
  const user = await prisma.user.create({ data: { username: "uji6a", passwordHash: "-", roleId: role.id } });
  const akun: Record<string, number> = {};
  const KUNCI = [
    "PO_KAS",
    "PO_DP",
    "BELI_TUNAI",
    "BELI_KREDIT",
    "BELI_PAJAK",
    "RB_TUNAI",
    "RB_PAJAK",
    "RB_BIAYA",
    "ITEM_PERS",
    "ITEM_HPP",
    "ITEM_JASA",
    "ITEM_NONINVENTORY",
  ];
  for (const k of [...KUNCI, "BANK"]) {
    akun[k] = (await prisma.account.create({ data: { code: `UJI6-${k}`, name: k, type: "ASSET" } })).id;
    if (k !== "BANK") await prisma.accountMapping.create({ data: { branchId: cab.id, key: k, accountId: akun[k] } });
  }
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "RB_KREDIT", accountId: akun.BELI_KREDIT } }); // akun hutang yang sama
  // akun pilihan per dokumen (ikut iPOS 2026-12-21)
  const KAS2 = (
    await prisma.account.create({ data: { code: "UJI6-KAS2", name: "Kas kecil 2", type: "ASSET", isCashBank: true } })
  ).id;
  const PAJAK2 = (await prisma.account.create({ data: { code: "UJI6-PAJAK2", name: "PPN masukan 2", type: "ASSET" } }))
    .id;
  const BIAYA2 = (
    await prisma.account.create({ data: { code: "UJI6-BIAYA2", name: "Ongkos angkut", type: "EXPENSE" } })
  ).id;
  const INDUK = (
    await prisma.account.create({ data: { code: "UJI6-INDUK", name: "Induk", type: "EXPENSE", isGroup: true } })
  ).id;
  const bank = await prisma.bank.create({ data: { name: "UJI6-bank", debitAccountId: akun.BANK } });
  const bankKosong = await prisma.bank.create({ data: { name: "UJI6-bank2" } });
  const sup = await prisma.supplier.create({ data: { code: "UJI6-S", name: "Supplier uji", creditDays: 30 } });
  const pcs = await prisma.unit.create({ data: { name: "UJI6-pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJI6-dus" } });
  const mk = async (
    code: string,
    type: "GOODS" | "SERVICE" | "ASSEMBLY",
    x: { useSerial?: boolean; active?: boolean } = {},
  ) => {
    const it = await prisma.item.create({
      data: {
        code: `UJI6-${code}`,
        name: code,
        type,
        costPrice: "900",
        ...x,
        units: {
          create: [
            { unitId: pcs.id, conversion: "1" },
            { unitId: dus.id, conversion: "12" },
          ],
        },
      },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    return { id: it.id, unit: it.units[0].id, dus: it.units[1].id };
  };
  const A = await mk("A", "GOODS");
  const B = await mk("B", "GOODS");
  const J = await mk("J", "SERVICE");
  const R = await mk("R", "ASSEMBLY");
  const SN = await mk("SN", "GOODS", { useSerial: true });

  const ctx: PurchaseCtx = { branch: { id: cab.id, code: cab.code, timezone: cab.timezone }, userId: user.id };
  const ctxLain: PurchaseCtx = { branch: { id: lain.id, code: lain.code, timezone: lain.timezone }, userId: user.id };
  const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 30_000, maxWait: 10_000 });
  const hariIni = localDate(new Date(), cab.timezone);
  const geser = (n: number) => localDate(new Date(Date.now() + n * 86_400_000), cab.timezone);
  type Baris = { itemUnitId: number; qty: string; price: string; discount?: string };
  const isi = (lines: Baris[], x: Record<string, unknown> = {}) =>
    parseDraft({
      supplierId: sup.id,
      warehouseId: gd.id,
      date: hariIni,
      lines,
      discount: "",
      otherCost: "0",
      taxMode: "NONE",
      note: "",
      ...x,
    });
  const simpan = (
    lines: Baris[],
    x: Record<string, unknown> = {},
    id: number | null = null,
    clientKey: string = randomUUID(),
    c = ctx,
  ) => tx((t) => saveOrder(t, c, { id, clientKey, input: isi(lines, x) }));
  const pesan = async (lines: Baris[], x: Record<string, unknown> = {}) => {
    const d = await simpan(lines, x);
    await tx((t) => postOrder(t, ctx, d.id));
    return d;
  };
  const dok = (id: number) =>
    prisma.document.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  const status = async (id: number) => orderState(await dok(id));
  const saldo = async (k: string) => {
    const r = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountId: akun[k] },
    });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(0);
  };
  const tunai = (amount: string) => parseMoneyInput({ method: "CASH", amount });
  const transfer = (amount: string, bankId = bank.id) => parseMoneyInput({ method: "TRANSFER", bankId, amount });
  const dp = (id: number, money: ReturnType<typeof tunai>, seenBalance: string, kind: "PAY" | "RETURN" = "PAY") =>
    tx((t) => moveDeposit(t, ctx, { id, kind, money, seenBalance }));

  // ---- 1. isian dari browser
  const b1 = { itemUnitId: A.unit, qty: "10", price: "1000" };
  await tolak("tanpa supplier", () => isi([b1], { supplierId: null }), "supplier");
  await tolak("tanpa barang", () => isi([]), "Belum ada barang");
  await tolak("jumlah 0", () => isi([{ ...b1, qty: "0" }]), "Baris 1: jumlah");
  await tolak(
    "jumlah berupa angka, bukan teks",
    () => isi([{ ...b1, qty: 10 as unknown as string }]),
    "Baris 1: jumlah",
  );
  await tolak("harga negatif", () => isi([{ ...b1, price: "-1" }]), "harga");
  await tolak("diskon salah", () => isi([{ ...b1, discount: "abc" }]), "Baris 1: diskon");
  await tolak("cara pajak asing", () => isi([b1], { taxMode: "PPN" }), "Cara pajak");
  await tolak("pajak 150%", () => isi([b1], { taxMode: "EXCLUDE", taxRate: "150" }), "Tarif pajak");
  await tolak("uang 0", () => tunai("0"), "lebih dari 0");
  await tolak("transfer tanpa bank", () => parseMoneyInput({ method: "TRANSFER", amount: "1" }), "Pilih bank");
  await tolak("alasan kosong", () => readVoidReason("  "), "Alasan");

  // ---- 2. simpan draf
  const kunci = randomUUID();
  const kembar = await Promise.all([1, 2, 3].map(() => simpan([b1], {}, null, kunci)));
  cek("simpan 3 kali bersamaan dengan kunci sama: satu pesanan", new Set(kembar.map((k) => k.id)).size, 1);
  const po = kembar[0];
  await simpan(
    [
      { ...b1, discount: "10" },
      { itemUnitId: B.dus, qty: "2", price: "24000" },
      { itemUnitId: J.unit, qty: "1", price: "5000" },
    ],
    { discount: "10", otherCost: "1000", taxMode: "EXCLUDE", taxRate: "11" },
    po.id,
  );
  const d1 = await dok(po.id);
  // 9.000 + 48.000 + 5.000 = 62.000; diskon 10% = 55.800; pajak 11% = 6.138; biaya 1.000
  cek(
    "ubah draf: nomor tetap, total dihitung server",
    `${d1.number === po.number} ${d1.lines.length} baris ${d1.subtotal} ${d1.tax} ${d1.total}`,
    "true 3 baris 62000 6138 62938",
  );
  cek("konversi disalin", d1.lines[1].conversion, "12");
  await tolak("tanggal besok", () => simpan([b1], { date: geser(1) }), "hari ini");
  await tolak("tanggal tidak ada", () => simpan([b1], { date: "2026-02-30" }), "Tanggal tidak valid");
  await tolak("gudang cabang lain", () => simpan([b1], { warehouseId: gdLain.id }), "bukan milik cabang");
  await tolak("rakitan", () => simpan([{ ...b1, itemUnitId: R.unit }]), "rakitan");
  const sn = await simpan([{ ...b1, itemUnitId: SN.unit }]);
  cek("barang berseri boleh dipesan", (await dok(sn.id)).lines[0].itemId, SN.id);
  await tx((t) => deleteOrder(t, ctx, sn.id));
  await tolak(
    "cabang lain mengubah",
    () => simpan([b1], { warehouseId: gdLain.id }, po.id, randomUUID(), ctxLain),
    "tidak ditemukan",
  );
  await tolak("DP untuk draf", () => dp(po.id, tunai("1000"), "0"), "sudah diposting");
  const kirim = (deliveryDate: string | null, id: number | null = null) =>
    tx((t) => saveOrder(t, ctx, { id, clientKey: randomUUID(), input: isi([b1]), deliveryDate }));
  const tk = await kirim(geser(3));
  const tglKirim = async () => (await dok(tk.id)).deliveryDate;
  cek("tanggal kirim boleh sesudah hari ini", localDate((await tglKirim())!, cab.timezone), geser(3));
  await kirim(null, tk.id);
  cek("tanggal kirim bisa dikosongkan lagi", await tglKirim(), null);
  await tolak("tanggal kirim sebelum tanggal pesanan", () => kirim(geser(-1), tk.id), "Tanggal kirim");
  await tolak("tanggal kirim tidak ada", () => kirim("2026-02-30", tk.id), "Tanggal kirim");
  await tx((t) => deleteOrder(t, ctx, tk.id));
  const buang = await simpan([b1]);
  await tx((t) => deleteOrder(t, ctx, buang.id));
  cek("hapus draf", await prisma.document.count({ where: { id: buang.id } }), 0);

  // ---- 3. posting
  await prisma.item.update({ where: { id: B.id }, data: { active: false } });
  await tolak("posting dengan item yang baru dinonaktifkan", () => tx((t) => postOrder(t, ctx, po.id)), "nonaktif");
  await prisma.item.update({ where: { id: B.id }, data: { active: true } });
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "24" } });
  await tolak("posting saat isi dus berubah", () => tx((t) => postOrder(t, ctx, po.id)), "isi satuan berubah");
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "12" } });
  await tx((t) => postOrder(t, ctx, po.id));
  cek("status setelah posting", await status(po.id), "WAITING");
  cek(
    "PO tidak mengubah stok dan tidak dijurnal",
    `${await prisma.stockMovement.count({ where: { itemId: { in: [A.id, B.id] } } })} ${await prisma.journal.count({ where: { branchId: cab.id } })}`,
    "0 0",
  );
  await tolak("posting dua kali", () => tx((t) => postOrder(t, ctx, po.id)), "sudah diposting");
  await tolak("ubah setelah posting", () => simpan([b1], {}, po.id), "draf");
  await tolak("hapus setelah posting", () => tx((t) => deleteOrder(t, ctx, po.id)), "tidak bisa dihapus");

  // ---- 4. DP
  const p1 = await dp(po.id, tunai("20000"), "0");
  cek("DP pertama", `${p1.number === `${po.number}-DP1`} sisa ${p1.balance}`, "true sisa 20000");
  const ganda = await Promise.allSettled([1, 2].map(() => dp(po.id, transfer("10000"), "20000")));
  cek(
    "klik bayar dua kali: satu yang tercatat",
    `${ganda.filter((g) => g.status === "fulfilled").length} sisa ${(await depositOf(prisma, po.id)).balance}`,
    "1 sisa 30000",
  );
  cek(
    "jurnal DP: uang muka, kas, bank",
    `${await saldo("PO_DP")} ${await saldo("PO_KAS")} ${await saldo("BANK")}`,
    "30000 -20000 -10000",
  );
  await tolak("DP melebihi total", () => dp(po.id, tunai("32938.01"), "30000"), "Paling banyak 32938.00");
  await tolak("bank tanpa akun", () => dp(po.id, transfer("100", bankKosong.id), "30000"), "belum punya akun");
  await tolak("kembali melebihi sisa", () => dp(po.id, tunai("30000.01"), "30000", "RETURN"), "Sisa DP hanya 30000.00");
  await tolak(
    "cabang lain membayar DP",
    () => tx((t) => moveDeposit(t, ctxLain, { id: po.id, kind: "PAY", money: tunai("1"), seenBalance: "30000" })),
    "tidak ditemukan",
  );
  const pay = await prisma.payment.findUniqueOrThrow({ where: { id: p1.paymentId } });
  cek("pembayaran mencatat supplier dan arah", `${pay.supplierId === sup.id} ${pay.direction}`, "true OUT");
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: cab.id, key: "PO_DP" } } });
  await tolak("akun DP belum diatur", () => dp(po.id, tunai("1"), "30000"), "PO_DP");
  cek("penolakan tidak meninggalkan pembayaran", await prisma.payment.count({ where: { branchId: cab.id } }), 2);
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "PO_DP", accountId: akun.PO_DP } });

  // ---- 5. tutup dan batal
  await tolak("batal saat masih ada DP", () => tx((t) => voidOrder(t, ctx, po.id, "salah pesan")), "sisa DP 30000.00");
  await tolak("tutup saat masih ada DP", () => tx((t) => closeOrder(t, ctx, po.id, true)), "sisa DP 30000.00");
  await dp(po.id, tunai("20000"), "30000", "RETURN");
  await dp(po.id, transfer("10000"), "10000", "RETURN");
  cek("DP kembali: semua akun nol", `${await saldo("PO_DP")} ${await saldo("PO_KAS")} ${await saldo("BANK")}`, "0 0 0");
  await tx((t) => closeOrder(t, ctx, po.id, true));
  cek("ditutup", await status(po.id), "CLOSED");
  await tolak("DP setelah ditutup", () => dp(po.id, tunai("1"), "0"), "selesai atau ditutup");
  await tolak("tutup dua kali", () => tx((t) => closeOrder(t, ctx, po.id, true)), "menunggu barang");
  await tx((t) => closeOrder(t, ctx, po.id, false));
  cek("dibuka lagi", await status(po.id), "WAITING");
  await tx((t) => voidOrder(t, ctx, po.id, "salah pesan"));
  const batal = await dok(po.id);
  cek(
    "batal mencatat siapa dan alasan",
    `${batal.status} ${batal.voidedById === user.id} ${batal.voidReason}`,
    "VOID true salah pesan",
  );
  await tolak("batal dua kali", () => tx((t) => voidOrder(t, ctx, po.id, "lagi")), "sudah dibatalkan");
  await tolak("DP setelah batal", () => dp(po.id, tunai("1"), "0"), "sudah diposting");

  // DP dan pembatalan bersamaan: hanya satu yang menang, uang tidak pernah menggantung di pesanan batal
  const akhir: string[] = [];
  for (let i = 0; i < 10; i++) {
    const x = await pesan([b1]);
    const aksi = [() => dp(x.id, tunai("1000"), "0"), () => tx((t) => voidOrder(t, ctx, x.id, "bersamaan"))];
    const r = await Promise.allSettled((i % 2 ? aksi.reverse() : aksi).map((f) => f()));
    const sisa = (await depositOf(prisma, x.id)).balance;
    akhir.push(`${r.filter((y) => y.status === "fulfilled").length} ${(await dok(x.id)).status} ${sisa}`);
    if (sisa.gt(0)) await dp(x.id, tunai(sisa.toFixed(2)), sisa.toString(), "RETURN");
  }
  const sah = ["1 VOID 0", "1 POSTED 1000"];
  cek(
    "DP bersamaan dengan batal, 10 kali: selalu tepat satu yang berhasil",
    akhir.filter((a) => !sah.includes(a)).join(", ") || "sah",
    "sah",
  );
  console.log(
    `      (DP menang ${akhir.filter((a) => a === sah[1]).length}, batal menang ${akhir.filter((a) => a === sah[0]).length})`,
  );

  // ---- 6. faktur langsung, tanpa pesanan
  type Isi = { x?: Record<string, unknown>; po?: number; id?: number; kunci?: string; tempo?: string };
  const draf = (lines: (Baris & { sourceLineId?: number })[], o: Isi = {}) =>
    tx((t) =>
      saveInvoice(t, ctx, {
        id: o.id ?? null,
        clientKey: o.kunci ?? randomUUID(),
        orderId: o.po ?? null,
        dueDate: o.tempo ?? null,
        input: isi(lines, o.x),
      }),
    );
  const post = (id: number, deposit = "0", payment: ReturnType<typeof tunai> | null = null) =>
    tx((t) => postInvoice(t, ctx, { id, deposit, payment }));
  const faktur = async (
    lines: (Baris & { sourceLineId?: number })[],
    o: Isi = {},
    deposit = "0",
    payment: ReturnType<typeof tunai> | null = null,
  ) => {
    const d = await draf(lines, o);
    await post(d.id, deposit, payment);
    return d;
  };
  const batalkan = (id: number) => tx((t) => voidInvoice(t, ctx, id, "salah input"));
  const stok = async (itemId: number) =>
    new D(
      (await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId: gd.id } } }))?.qty ??
        0,
    ).toString();
  const pokok = async (id: number) => (await prisma.item.findUniqueOrThrow({ where: { id } })).costPrice.toString();
  const akunSemua = async () =>
    (await Promise.all([...KUNCI, "BANK"].map(async (k) => `${k} ${await saldo(k)}`)))
      .filter((v) => !v.endsWith(" 0"))
      .join(", ") || "semua nol";
  const nilaiStok = async () =>
    (await prisma.stockLayer.findMany({ where: { item: { code: { startsWith: "UJI6" } } } }))
      .reduce((n, l) => n.add(l.qtyRemaining.mul(l.unitCost)), new D(0))
      .toFixed(0);
  const keluar = (itemId: number, qty: string, refNo: string) =>
    tx((t) =>
      postStockOut(t, {
        branch: ctx.branch,
        refType: "POS_SALE",
        refNo,
        date: new Date(),
        lines: [{ itemId, warehouseId: gd.id, qty }],
      }),
    );

  const f1 = await draf([{ itemUnitId: A.unit, qty: "10", price: "10000" }], {
    x: { discount: "10", otherCost: "5000", taxMode: "EXCLUDE", taxRate: "11" },
  });
  const tempo = (await dok(f1.id)).dueDate!;
  cek("jatuh tempo dari lama kredit supplier (30 hari)", localDate(tempo, cab.timezone), geser(30));
  cek(
    "draf belum mengubah apa pun",
    `stok ${await stok(A.id)} hutang ${(await payableOf(prisma, f1.id)).balance} ${await akunSemua()}`,
    "stok 0 hutang 0 semua nol",
  );
  await tolak("bayar melebihi tagihan", () => post(f1.id, "0", tunai("104900.01")), "Paling banyak 104900.00");
  await tolak("DP tanpa pesanan", () => post(f1.id, "1"), "dari pesanan");
  const bersama = await Promise.allSettled([1, 2, 3].map(() => post(f1.id, "0", tunai("4900"))));
  cek(
    "posting 3 kali bersamaan: satu yang berhasil",
    `${bersama.filter((r) => r.status === "fulfilled").length} stok ${await stok(A.id)}`,
    "1 stok 10",
  );
  cek("hutang = total dikurangi bayar", (await payableOf(prisma, f1.id)).balance, "100000");
  cek("jurnal faktur", await akunSemua(), "BELI_TUNAI -4900, BELI_KREDIT -100000, BELI_PAJAK 9900, ITEM_PERS 95000");
  cek("harga pokok master mengikuti pembelian", await pokok(A.id), "9500");
  await tolak("hapus faktur terposting", () => tx((t) => deleteInvoice(t, ctx, f1.id)), "tidak bisa dihapus");
  await tolak("cabang lain membatalkan", () => tx((t) => voidInvoice(t, ctxLain, f1.id, "coba")), "tidak ditemukan");
  const bb = await Promise.allSettled([1, 2].map(() => batalkan(f1.id)));
  cek("batal 2 kali bersamaan: satu yang berhasil", bb.filter((r) => r.status === "fulfilled").length, 1);
  cek(
    "batal: stok, akun, dan uang kembali",
    `stok ${await stok(A.id)} ${await akunSemua()} bayar ${(await payableOf(prisma, f1.id)).paid}`,
    "stok 0 semua nol bayar 0",
  );

  await tolak("jatuh tempo sebelum faktur", () => draf([b1], { tempo: geser(-1) }), "Jatuh tempo");
  const bonus = await faktur(
    [
      { itemUnitId: B.dus, qty: "2", price: "24000" },
      { itemUnitId: B.unit, qty: "6", price: "0" },
      { itemUnitId: J.unit, qty: "1", price: "5000" },
    ],
    {},
    "0",
    transfer("53000"),
  );
  cek(
    "dus, bonus, dan jasa: lunas lewat bank",
    `stok ${await stok(B.id)} hutang ${(await payableOf(prisma, bonus.id)).balance} | ${await akunSemua()}`,
    "stok 30 hutang 0 | ITEM_PERS 48000, ITEM_HPP 5000, BANK -53000",
  );
  cek("bonus tidak mengubah harga pokok master", await pokok(B.id), "2000");
  await batalkan(bonus.id);
  const jasa = await faktur([{ itemUnitId: J.unit, qty: "1", price: "5000" }]);
  await batalkan(jasa.id);
  cek("faktur jasa saja bisa diposting dan dibatalkan", await akunSemua(), "semua nol");

  // ---- 6b. pilihan seperti iPOS: akun per faktur, biaya lain terpisah, potongan Rp per satuan
  const saldoId = async (id: number) => {
    const r = await prisma.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { accountId: id } });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(0);
  };
  const akunPilihan = async () =>
    `KAS2 ${await saldoId(KAS2)} PAJAK2 ${await saldoId(PAJAK2)} BIAYA2 ${await saldoId(BIAYA2)}`;
  const sepuluh = [{ itemUnitId: A.unit, qty: "10", price: "1000" }];
  await tolak(
    "pesanan dengan akun pilihan",
    () => simpan(sepuluh, { accounts: { taxAccountId: PAJAK2 } }),
    "hanya ada di faktur",
  );
  await tolak(
    "biaya terpisah tanpa akun kas",
    () => draf(sepuluh, { x: { otherCost: "1000", accounts: { otherCostSeparate: true } } }),
    "Pilih akun kas",
  );
  await tolak(
    "biaya terpisah dari akun bukan kas",
    () => draf(sepuluh, { x: { otherCost: "1000", accounts: { otherCostSeparate: true, otherCostFromId: PAJAK2 } } }),
    "bukan akun kas",
  );
  await tolak(
    "akun pajak = akun hutang",
    () => draf(sepuluh, { x: { accounts: { taxAccountId: akun.BELI_KREDIT } } }),
    "akun hutang",
  );
  await tolak("akun induk", () => draf(sepuluh, { x: { accounts: { otherCostAccountId: INDUK } } }), "akun induk");
  await tolak(
    "akun biaya berupa kas",
    () => draf(sepuluh, { x: { accounts: { taxAccountId: KAS2 } } }),
    "kas atau bank",
  );
  const pisah = await draf(sepuluh, {
    x: {
      otherCost: "1000",
      taxMode: "EXCLUDE",
      taxRate: "11",
      accounts: { otherCostSeparate: true, otherCostFromId: KAS2, taxAccountId: PAJAK2 },
    },
  });
  cek("draf baru belum punya pengubah", (await dok(pisah.id)).updatedById, null);
  await tx((t) =>
    saveInvoice(t, ctx, {
      id: pisah.id,
      clientKey: randomUUID(),
      orderId: null,
      dueDate: null,
      input: isi(sepuluh, {
        otherCost: "1000",
        taxMode: "EXCLUDE",
        taxRate: "11",
        accounts: { otherCostSeparate: true, otherCostFromId: KAS2, taxAccountId: PAJAK2 },
      }),
    }),
  );
  cek("draf diubah: pengubah tercatat", (await dok(pisah.id)).updatedById, user.id);
  await post(
    pisah.id,
    "0",
    parseMoneyInput({ method: "CASH", amount: "1000", cashAccountId: KAS2 }, undefined, { cashAccount: true }),
  );
  // barang 10.000 + pajak 1.100 = 11.100 ke supplier; biaya 1.000 dibayar kas sendiri tapi tetap masuk HPP
  cek(
    "biaya terpisah: total, hutang, dan jurnal",
    `${(await dok(pisah.id)).total} hutang ${(await payableOf(prisma, pisah.id)).balance} | ${await akunSemua()} | ${await akunPilihan()}`,
    "11100 hutang 10100 | BELI_KREDIT -10100, ITEM_PERS 11000 | KAS2 -2000 PAJAK2 1100 BIAYA2 0",
  );
  cek("harga pokok master termasuk biaya terpisah", await pokok(A.id), "1100");
  cek(
    "tunai dicatat dengan akun kasnya",
    (await prisma.payment.findFirstOrThrow({ where: { number: `${pisah.number}-1` } })).cashAccountId,
    KAS2,
  );
  await batalkan(pisah.id);
  cek(
    "batal biaya terpisah: semua kembali",
    `${await akunSemua()} | ${await akunPilihan()}`,
    "semua nol | KAS2 0 PAJAK2 0 BIAYA2 0",
  );
  cek(
    "uang kembali ke akun kas yang sama",
    (await prisma.payment.findFirstOrThrow({ where: { number: `${pisah.number}-V1` } })).cashAccountId,
    KAS2,
  );
  const sendiri = await faktur(sepuluh, { x: { otherCost: "1000", accounts: { otherCostAccountId: BIAYA2 } } });
  cek(
    "biaya ke akun sendiri: masuk hutang, tidak masuk HPP",
    `hutang ${(await payableOf(prisma, sendiri.id)).balance} | ${await akunSemua()} | ${await akunPilihan()} | pokok ${await pokok(A.id)}`,
    "hutang 11000 | BELI_KREDIT -11000, ITEM_PERS 10000 | KAS2 0 PAJAK2 0 BIAYA2 1000 | pokok 1000",
  );
  const rSendiri = await tx(async (t) => {
    const inv = await loadReturnable(t, cab.id, sendiri.id);
    return postReturn(
      t,
      ctx,
      parseReturn({
        clientKey: randomUUID(),
        invoiceId: sendiri.id,
        warehouseId: gd.id,
        lines: [{ sourceLineId: inv.lines[0].id, qty: "5" }],
      }),
      null,
    );
  });
  cek(
    "retur faktur berbiaya sendiri: biaya tetap, barang kembali seharga beli",
    `${rSendiri.total} | ${await akunSemua()} | ${await akunPilihan()}`,
    "5000 | BELI_KREDIT -6000, ITEM_PERS 5000 | KAS2 0 PAJAK2 0 BIAYA2 1000",
  );
  await tx((t) => voidReturn(t, ctx, rSendiri.id, "uji"));
  await batalkan(sendiri.id);
  const nominal = await faktur([{ ...sepuluh[0], discount: "", discountPerUnit: "100" } as Baris]);
  const nl = (await dok(nominal.id)).lines[0];
  cek(
    "potongan Rp100 per satuan",
    `${nl.discount} ${nl.discountPerUnit} ${nl.total} pokok ${await pokok(A.id)}`,
    "null 100 9000 pokok 900",
  );
  await batalkan(nominal.id);
  cek(
    "semua faktur pilihan dibatalkan",
    `${await akunSemua()} | ${await akunPilihan()}`,
    "semua nol | KAS2 0 PAJAK2 0 BIAYA2 0",
  );

  // ---- 7. dari pesanan: 10, terima 6 lalu 4, dengan DP
  const po2 = await pesan([{ itemUnitId: A.unit, qty: "10", price: "1000" }]);
  const L = (await dok(po2.id)).lines[0].id;
  await dp(po2.id, tunai("7000"), "0");
  const dari = (qty: string, price = "1000") => [{ itemUnitId: A.unit, qty, price, sourceLineId: L }];
  await tolak(
    "barang di luar pesanan",
    () => draf([{ itemUnitId: B.unit, qty: "1", price: "1" }], { po: po2.id }),
    "tidak ada di pesanan",
  );
  await tolak(
    "satuan berbeda",
    () => draf([{ itemUnitId: A.dus, qty: "1", price: "1", sourceLineId: L }], { po: po2.id }),
    "satuan berbeda",
  );
  await tolak("melebihi pesanan", () => draf(dari("10.5"), { po: po2.id }), "melebihi sisa pesanan (10)");
  await tolak(
    "melebihi pesanan lewat dua baris",
    () => draf([...dari("6"), ...dari("5")], { po: po2.id }),
    "melebihi sisa pesanan (10)",
  );
  const t6 = await draf(dari("6"), { po: po2.id });
  const t5 = await draf(dari("5"), { po: po2.id });
  await tolak("DP melebihi total faktur", () => post(t6.id, "6000.01"), "melebihi total faktur");
  await post(t6.id, "5000");
  cek("terima 6: sebagian", `${await status(po2.id)} stok ${await stok(A.id)}`, "PARTIAL stok 6");
  cek("hutang = total - DP", (await payableOf(prisma, t6.id)).balance, "1000");
  cek("sisa DP", (await depositOf(prisma, po2.id)).balance, "2000");
  await tolak("draf 5 ditolak saat posting, sisa tinggal 4", () => post(t5.id), "melebihi sisa pesanan (4)");
  await tx((t) => deleteInvoice(t, ctx, t5.id));
  const t4 = await draf(dari("4"), { po: po2.id });
  await tolak("DP tidak bisa dipotong dua kali", () => post(t4.id, "2000.01"), "Sisa DP pesanan hanya 2000.00");
  await post(t4.id, "2000");
  cek(
    "terima 4: selesai",
    `${await status(po2.id)} stok ${await stok(A.id)} hutang ${(await payableOf(prisma, t4.id)).balance} sisa DP ${(await depositOf(prisma, po2.id)).balance}`,
    "DONE stok 10 hutang 2000 sisa DP 0",
  );
  cek("akun uang muka habis, hutang 3.000", `${await saldo("PO_DP")} ${await saldo("BELI_KREDIT")}`, "0 -3000");
  await tolak("faktur lagi dari pesanan selesai", () => draf(dari("1"), { po: po2.id }), "sudah selesai");
  await tolak(
    "batal pesanan yang sudah diterima",
    () => tx((t) => voidOrder(t, ctx, po2.id, "coba")),
    "sudah diterima",
  );
  await batalkan(t4.id);
  cek(
    "batal faktur: pesanan terbuka lagi dan DP tersedia lagi",
    `${await status(po2.id)} sisa DP ${(await depositOf(prisma, po2.id)).balance} uang muka ${await saldo("PO_DP")}`,
    "PARTIAL sisa DP 2000 uang muka 2000",
  );

  // ---- 8. dua faktur dari pesanan yang sama diposting bersamaan
  const [k1, k2] = [await draf(dari("3"), { po: po2.id }), await draf(dari("3"), { po: po2.id })];
  const balap = await Promise.allSettled([post(k1.id, "2000"), post(k2.id, "2000")]);
  cek(
    "balapan: jumlah dan DP tidak dobel",
    `${balap.filter((r) => r.status === "fulfilled").length} diterima ${(await dok(po2.id)).lines[0].fulfilledQty} sisa DP ${(await depositOf(prisma, po2.id)).balance}`,
    "1 diterima 9 sisa DP 0",
  );

  // ---- 9. stok minus, barang terpakai, dan tanggal mundur
  const lama = await nilaiStok();
  cek("nilai persediaan = akun persediaan", lama, await saldo("ITEM_PERS"));
  await keluar(A.id, "12", "UJI6-J1");
  await prisma.journal.deleteMany({ where: { refNo: "UJI6-J1" } });
  await tolak("batal faktur yang barangnya sudah terjual", () => batalkan(t6.id), "sudah terpakai");
  const hppSebelum = await saldo("ITEM_HPP");
  // 3 buah minus memakai harga pokok master 1.000; pembelian berikutnya 1.500, selisih 1.500 masuk HPP
  const tutup = await faktur([{ itemUnitId: A.unit, qty: "5", price: "1500" }]);
  cek(
    "menutup stok minus: selisih HPP dijurnal",
    `stok ${await stok(A.id)} HPP +${new D(await saldo("ITEM_HPP")).sub(hppSebelum)}`,
    "stok 2 HPP +1500",
  );
  await tolak("batal faktur yang menutup stok minus", () => batalkan(tutup.id), "menutup stok minus");
  await tolak(
    "tanggal mundur setelah ada penjualan dan pembatalan",
    () => faktur([b1], { x: { date: geser(-1) } }),
    "pembatalan",
  );
  const mundur = await faktur([{ itemUnitId: B.unit, qty: "4", price: "700" }], { x: { date: geser(-1) } });
  // B sudah pernah masuk lalu dibatalkan hari ini: pembatalan itu tidak boleh menghalangi faktur pengganti bertanggal kemarin
  cek(
    "tanggal mundur setelah pembatalan, tanpa penjualan, boleh",
    `${localDate((await dok(mundur.id)).date, cab.timezone) === geser(-1)} stok ${await stok(B.id)}`,
    "true stok 4",
  );
  await prisma.closedPeriod.create({ data: { period: "2020-01" } });
  await tolak(
    "periode ditutup",
    () => faktur([{ itemUnitId: B.unit, qty: "1", price: "1" }], { x: { date: "2020-01-15" } }),
    "Periode 2020-01 sudah ditutup",
  );
  await prisma.closedPeriod.delete({ where: { period: "2020-01" } });

  // ---- 10. penolakan di tengah jalan tidak meninggalkan jejak
  const hitung = async () =>
    [
      await prisma.stockMovement.count({ where: { item: { code: { startsWith: "UJI6" } } } }),
      await prisma.payment.count({ where: { branchId: cab.id } }),
      await prisma.journal.count({ where: { branchId: cab.id } }),
      await pokok(B.id),
    ].join(" ");
  const sebelum = await hitung();
  const gagalan = await draf([{ itemUnitId: B.unit, qty: "1", price: "9999" }]);
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: cab.id, key: "BELI_KREDIT" } } });
  await tolak("akun hutang belum diatur", () => post(gagalan.id, "0", tunai("1")), "BELI_KREDIT");
  cek("semua dibatalkan bersama", `${(await hitung()) === sebelum} ${(await dok(gagalan.id)).status}`, "true DRAFT");
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "BELI_KREDIT", accountId: akun.BELI_KREDIT } });
  // ---- 11. retur
  const C = await mk("C", "GOODS");
  const E = await mk("E", "GOODS");
  const retur = (
    invoiceId: number,
    lines: { sourceLineId: number; qty: string }[],
    refund: ReturnType<typeof tunai> | null = null,
    o: { kunci?: string; gudang?: number; c?: PurchaseCtx } = {},
  ) =>
    tx((t) =>
      postReturn(
        t,
        o.c ?? ctx,
        parseReturn({ clientKey: o.kunci ?? randomUUID(), invoiceId, warehouseId: o.gudang ?? gd.id, lines, note: "" }),
        refund,
      ),
    );
  const batalRetur = (id: number) => tx((t) => voidReturn(t, ctx, id, "salah retur"));
  const hutang = async (id: number) => (await payableOf(prisma, id)).balance.toString();
  const baris = async (id: number) => (await dok(id)).lines.map((l) => l.id);
  const beda = async (fn: () => Promise<unknown>) => {
    const ambil = async () => Promise.all([...KUNCI, "BANK"].map(async (k) => [k, new D(await saldo(k))] as const));
    const a = await ambil();
    await fn();
    return (
      (await ambil())
        .map(([k, v], i) => `${k} ${v.sub(a[i][1])}`)
        .filter((v) => !v.endsWith(" 0"))
        .join(", ") || "tidak berubah"
    );
  };
  await tolak(
    "retur tanpa jumlah",
    () => parseReturn({ clientKey: randomUUID(), invoiceId: 1, warehouseId: 1, lines: [] }),
    "Isi jumlah",
  );
  await tolak(
    "baris retur ganda",
    () =>
      parseReturn({
        clientKey: randomUUID(),
        invoiceId: 1,
        warehouseId: 1,
        lines: [
          { sourceLineId: 1, qty: "1" },
          { sourceLineId: 1, qty: "1" },
        ],
      }),
    "lebih dari sekali",
  );

  // lapisan lama lebih murah: retur harus mengambil lapisan fakturnya sendiri, bukan yang tertua
  await faktur([{ itemUnitId: C.unit, qty: "5", price: "8000" }]);
  const rf = await faktur([{ itemUnitId: C.unit, qty: "10", price: "10000" }], {
    x: { discount: "10", otherCost: "5000", taxMode: "EXCLUDE", taxRate: "11" },
  });
  const [rl] = await baris(rf.id);
  await tolak(
    "retur melebihi beli",
    () => retur(rf.id, [{ sourceLineId: rl, qty: "10.5" }]),
    "melebihi sisa yang bisa diretur (10)",
  );
  await tolak("baris faktur lain", () => retur(rf.id, [{ sourceLineId: rl + 999, qty: "1" }]), "tidak ada di faktur");
  await tolak(
    "cabang lain meretur",
    () => retur(rf.id, [{ sourceLineId: rl, qty: "1" }], null, { c: ctxLain }),
    "Faktur tidak ditemukan",
  );
  await tolak(
    "gudang cabang lain",
    () => retur(rf.id, [{ sourceLineId: rl, qty: "1" }], null, { gudang: gdLain.id }),
    "bukan milik cabang",
  );
  await tolak(
    "uang kembali padahal masih ada hutang",
    () => retur(rf.id, [{ sourceLineId: rl, qty: "1" }], tunai("9990")),
    "seluruhnya memotong hutang",
  );
  const kr = randomUUID();
  let r4 = { id: 0, total: new D(0) };
  // 4 buah: barang 36.000 + pajak 3.960 = 39.960; biaya stok 4 x 9.500 = 38.000, selisih biaya lain 2.000 ke HPP
  cek(
    "jurnal retur 4 buah",
    await beda(async () => {
      const r = await Promise.all(
        [1, 2].map(() => retur(rf.id, [{ sourceLineId: rl, qty: "4" }], null, { kunci: kr })),
      );
      cek("klik dua kali: satu retur", new Set(r.map((x) => x.id)).size, 1);
      r4 = r[0];
    }),
    "BELI_KREDIT 39960, RB_PAJAK -3960, ITEM_PERS -38000, ITEM_HPP 2000",
  );
  cek(
    "retur mengurangi stok dan hutang",
    `${r4.total} stok ${await stok(C.id)} hutang ${await hutang(rf.id)}`,
    "39960 stok 11 hutang 64940",
  );
  cek(
    "lapisan lama tidak tersentuh",
    (await prisma.stockLayer.findMany({ where: { itemId: C.id }, orderBy: { id: "asc" } }))
      .map((l) => l.qtyRemaining.toString())
      .join(" "),
    "5 6",
  );
  await tolak("retur kedua melebihi sisa", () => retur(rf.id, [{ sourceLineId: rl, qty: "7" }]), "bisa diretur (6)");
  await tolak("batal faktur yang punya retur", () => batalkan(rf.id), "sudah punya retur");
  const balapR = await Promise.allSettled([1, 2].map(() => retur(rf.id, [{ sourceLineId: rl, qty: "4" }])));
  cek(
    "dua retur 4 bersamaan dari sisa 6: satu yang berhasil",
    `${balapR.filter((r) => r.status === "fulfilled").length} stok ${await stok(C.id)}`,
    "1 stok 7",
  );
  await retur(rf.id, [{ sourceLineId: rl, qty: "2" }]);
  cek("retur habis: hutang tersisa tinggal biaya lain", await hutang(rf.id), "5000");
  await tolak("retur setelah habis", () => retur(rf.id, [{ sourceLineId: rl, qty: "1" }]), "bisa diretur (0)");
  cek(
    "batal retur mengembalikan jurnal",
    await beda(() => batalRetur(r4.id)),
    "BELI_KREDIT -39960, RB_PAJAK 3960, ITEM_PERS 38000, ITEM_HPP -2000",
  );
  cek(
    "batal retur: stok dan hutang kembali",
    `stok ${await stok(C.id)} hutang ${await hutang(rf.id)}`,
    "stok 9 hutang 44960",
  );
  await tolak("batal retur dua kali", () => batalRetur(r4.id), "sudah dibatalkan");
  await retur(rf.id, [{ sourceLineId: rl, qty: "4" }]);
  cek("retur lagi setelah dibatalkan", await hutang(rf.id), "5000");

  // faktur sebagian lunas: kelebihan kembali sebagai uang
  const lf = await faktur([{ itemUnitId: E.unit, qty: "10", price: "1000" }], {}, "0", tunai("8000"));
  const [ll] = await baris(lf.id);
  await tolak("uang kembali belum diisi", () => retur(lf.id, [{ sourceLineId: ll, qty: "5" }]), "harus 3000.00");
  await tolak(
    "uang kembali salah",
    () => retur(lf.id, [{ sourceLineId: ll, qty: "5" }], tunai("5000")),
    "harus 3000.00",
  );
  let rk = 0;
  cek(
    "retur 5.000 dengan hutang 2.000: 3.000 kembali lewat bank",
    await beda(async () => {
      rk = (await retur(lf.id, [{ sourceLineId: ll, qty: "5" }], transfer("3000"))).id;
    }),
    "BELI_KREDIT 2000, ITEM_PERS -5000, BANK 3000",
  );
  cek("hutang faktur habis", await hutang(lf.id), "0");
  cek("batal retur berikut uangnya", await beda(() => batalRetur(rk)), "BELI_KREDIT -2000, ITEM_PERS 5000, BANK -3000");
  cek(
    "batal faktur setelah returnya batal",
    await beda(() => batalkan(lf.id)),
    "BELI_TUNAI 8000, BELI_KREDIT 2000, ITEM_PERS -10000",
  );

  // barang sudah terjual: tidak bisa dikirim balik
  const ef = await faktur([{ itemUnitId: E.dus, qty: "1", price: "12000" }]);
  const [el] = await baris(ef.id);
  await keluar(E.id, "10", "UJI6-J2");
  await tolak(
    "stok kurang untuk diretur",
    () => retur(ef.id, [{ sourceLineId: el, qty: "1" }]),
    "hanya 2, kurang untuk diretur 12",
  );

  // nilai tidak habis dibagi dan pajak termasuk harga: diretur satu per satu harus tepat habis
  const gf = await faktur(
    [
      { itemUnitId: C.unit, qty: "7", price: "3333.33", discount: "3.3" },
      { itemUnitId: C.unit, qty: "3", price: "0" },
      { itemUnitId: J.unit, qty: "3", price: "1000" },
    ],
    { x: { discount: "7", taxMode: "INCLUDE", taxRate: "11" } },
  );
  const gl = await baris(gf.id);
  const semula = await loadReturnable(prisma, cab.id, gf.id);
  cek(
    "pratinjau retur penuh = total faktur",
    quoteReturn(semula, [
      { sourceLineId: gl[0], qty: "7" },
      { sourceLineId: gl[1], qty: "3" },
      { sourceLineId: gl[2], qty: "3" },
    ]).total.toString(),
    (await dok(gf.id)).total.toString(),
  );
  for (let i = 0; i < 7; i++)
    await retur(gf.id, [
      { sourceLineId: gl[0], qty: "1" },
      ...(i < 3
        ? [
            { sourceLineId: gl[1], qty: "1" },
            { sourceLineId: gl[2], qty: "1" },
          ]
        : []),
    ]);
  cek("7 retur kecil menghabiskan hutang tanpa sisa sen", await hutang(gf.id), "0");

  // ---- 12. retur tanpa faktur, dan potong hutang faktur lain
  const F = await mk("F", "GOODS");
  const b1f = await faktur([{ itemUnitId: F.unit, qty: "10", price: "1000" }]);
  const b2f = await faktur([{ itemUnitId: F.unit, qty: "10", price: "1200" }]);
  const bebas = (
    lines: { itemUnitId: number; qty: string; price: string; discount?: string; serials?: string[] }[],
    offsets: { documentId: number; amount: string }[] = [],
    refund: ReturnType<typeof tunai> | null = null,
    o: { kunci?: string; gudang?: number; c?: PurchaseCtx; x?: object } = {},
  ) =>
    tx((t) =>
      postFreeReturn(
        t,
        o.c ?? ctx,
        parseFreeReturn({
          clientKey: o.kunci ?? randomUUID(),
          supplierId: sup.id,
          warehouseId: o.gudang ?? gd.id,
          date: hariIni,
          lines,
          discount: "",
          otherCost: "0",
          taxMode: "NONE",
          note: "",
          offsets,
          ...o.x,
        }),
        refund,
      ),
    );
  const empat = [{ itemUnitId: F.unit, qty: "4", price: "1100" }];
  await tolak("tanpa faktur: uang kembali belum pas", () => bebas(empat, [], tunai("4000")), "harus 4400.00");
  await tolak(
    "tanpa faktur: potongan melebihi nilai retur",
    () => bebas(empat, [{ documentId: b2f.id, amount: "4401" }]),
    "melebihi nilai retur",
  );
  await tolak(
    "tanpa faktur: potongan melebihi sisa hutang",
    () =>
      bebas(
        [{ itemUnitId: F.unit, qty: "15", price: "1000" }],
        [{ documentId: b1f.id, amount: "10001" }],
        tunai("4999"),
      ),
    "melebihi sisa hutang (10000.00)",
  );
  await tolak(
    "tanpa faktur: stok kurang",
    () => bebas([{ itemUnitId: F.unit, qty: "21", price: "1" }], [], tunai("21")),
    "kurang untuk diretur 21",
  );
  await tolak(
    "tanpa faktur: faktur supplier lain",
    async () => {
      const s2 = await prisma.supplier.create({ data: { code: "UJI6-S2", name: "Supplier lain" } });
      return bebas(empat, [{ documentId: b1f.id, amount: "4400" }], null, { x: { supplierId: s2.id } });
    },
    "bukan milik supplier",
  );
  await tolak(
    "tanpa faktur: faktur yang sama dua kali",
    () =>
      bebas(empat, [
        { documentId: b1f.id, amount: "1" },
        { documentId: b1f.id, amount: "1" },
      ]),
    "dua kali",
  );
  // ikut iPOS: diskon nota dan biaya lain. 4 x 1.100 - 10% = 3.960, biaya 100 ditambah ke total = 4.060, dibayar supplier
  let dn = 0;
  cek(
    "tanpa faktur: diskon nota dan biaya lain ditambah ke total",
    await beda(async () => {
      const r = await bebas(empat, [], tunai("4060"), { x: { discount: "10", otherCost: "100" } });
      dn = r.id;
      cek("tanpa faktur: total termasuk biaya", r.total, "4060");
    }),
    "RB_TUNAI 4060, RB_BIAYA -100, ITEM_PERS -4000, ITEM_HPP 40",
  );
  const dnDoc = await dok(dn);
  cek(
    "tanpa faktur: diskon dan biaya tersimpan",
    `${dnDoc.discount} ${dnDoc.otherCost} ${dnDoc.subtotal}`,
    "10 100 4400",
  );
  await batalRetur(dn);
  // dibayar terpisah dari kas pilihan ke akun biaya pilihan, tidak masuk total
  const kas2 = new D(await saldoId(KAS2));
  cek(
    "tanpa faktur: biaya dibayar terpisah",
    await beda(async () => {
      const r = await bebas(empat, [], tunai("4400"), {
        x: {
          otherCost: "100",
          accounts: {
            otherCostSeparate: true,
            otherCostFromId: KAS2,
            otherCostAccountId: BIAYA2,
            taxAccountId: PAJAK2,
          },
        },
      });
      dn = r.id;
    }),
    "RB_TUNAI 4400, ITEM_PERS -4000, ITEM_HPP -400",
  );
  cek(
    "tanpa faktur: kas pilihan membayar biaya",
    `${new D(await saldoId(KAS2)).sub(kas2)} ${await saldoId(BIAYA2)}`,
    "-100 100",
  );
  await batalRetur(dn);
  await tolak(
    "tanpa faktur: biaya terpisah tanpa kas",
    () => bebas(empat, [], tunai("4400"), { x: { otherCost: "100", accounts: { otherCostSeparate: true } } }),
    "Pilih akun kas",
  );
  await tolak(
    "tanpa faktur: gudang cabang lain",
    () => bebas(empat, [], tunai("4400"), { gudang: gdLain.id }),
    "bukan milik cabang",
  );
  // 4 x 1.100 = 4.400: 3.000 memotong faktur kedua, 1.400 tunai; biaya FIFO 4 x 1.000, selisih 400 mengurangi HPP
  let bebasId = 0;
  const kb = randomUUID();
  cek(
    "tanpa faktur: jurnal",
    await beda(async () => {
      const r = await Promise.all(
        [1, 2].map(() => bebas(empat, [{ documentId: b2f.id, amount: "3000" }], tunai("1400"), { kunci: kb })),
      );
      cek("tanpa faktur: klik dua kali satu retur", new Set(r.map((x) => x.id)).size, 1);
      bebasId = r[0].id;
    }),
    "BELI_KREDIT 3000, RB_TUNAI 1400, ITEM_PERS -4000, ITEM_HPP -400",
  );
  cek(
    "tanpa faktur: hutang dan stok",
    `${await hutang(b1f.id)} ${await hutang(b2f.id)} stok ${await stok(F.id)} asal ${(await dok(bebasId)).sourceId}`,
    "10000 9000 stok 16 asal null",
  );
  await tolak("faktur yang dipotong retur lain tidak bisa dibatalkan", () => batalkan(b2f.id), "dipotong retur lain");
  await batalRetur(bebasId);
  cek(
    "tanpa faktur: batal mengembalikan hutang dan stok",
    `${await hutang(b2f.id)} stok ${await stok(F.id)}`,
    "12000 stok 20",
  );
  // pajak 11% di atas harga: 1.000 + 110
  const pj = await bebas(
    [{ itemUnitId: F.unit, qty: "1", price: "1000" }],
    [{ documentId: b1f.id, amount: "1110" }],
    null,
    {
      x: { taxMode: "EXCLUDE", taxRate: "11" },
    },
  );
  cek("tanpa faktur: pajak ikut", `${pj.total} ${(await dok(pj.id)).tax} ${await hutang(b1f.id)}`, "1110 110 8890");
  // retur dari faktur lunas memotong faktur lain
  const l1 = await faktur([{ itemUnitId: F.unit, qty: "5", price: "1000" }], {}, "0", tunai("5000"));
  const [bl] = await baris(l1.id);
  const dari1 = (offsets: { documentId: number; amount: string }[], refund: ReturnType<typeof tunai> | null) =>
    tx((t) =>
      postReturn(
        t,
        ctx,
        parseReturn({
          clientKey: randomUUID(),
          invoiceId: l1.id,
          warehouseId: gd.id,
          lines: [{ sourceLineId: bl, qty: "3" }],
          note: "",
          offsets,
        }),
        refund,
      ),
    );
  await tolak(
    "faktur asal tidak boleh dipilih lagi",
    () => dari1([{ documentId: l1.id, amount: "1000" }], tunai("2000")),
    "faktur asal",
  );
  await dari1([{ documentId: b2f.id, amount: "2500" }], tunai("500"));
  cek("retur faktur lunas memotong faktur lain", `${await hutang(l1.id)} ${await hutang(b2f.id)}`, "0 9500");

  const barang = [A.id, B.id, C.id, E.id, F.id];
  cek(
    "saldo dan lapisan stok konsisten",
    `${(await verifyBalances(prisma, barang)).length} ${(await verifyLayers(prisma, barang)).length}`,
    "0 0",
  );
  const j = await prisma.journal.findMany({ where: { branchId: cab.id }, include: { lines: true } });
  cek(
    `${j.length} jurnal semuanya seimbang`,
    j.filter((x) => !x.lines.reduce((n, l) => n.add(l.debit).sub(l.credit), new D(0)).isZero()).length,
    0,
  );
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan().catch((e) => {
      gagal++;
      console.error(e);
    });
    console.log(gagal ? `\n${gagal} GAGAL` : "\nSEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
    await prisma.$disconnect();
  });
