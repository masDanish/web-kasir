// Uji gabungan acak persediaan (Modul 8): item masuk, keluar, opname, transfer dalam dan antar cabang, terima, tolak, pembelian, kasir,
// dan pembatalannya, sebagian bersamaan. Saldo dihitung ulang dari dokumen lalu dicocokkan dengan stok dan buku besar.
// Cabang uji UJI9R, dihapus otomatis.   npx tsx prisma/uji/test-persediaan-acak.ts [jumlah langkah] [benih]
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { JournalError } from "../../src/lib/accounting/journal";
import { localDate } from "../../src/lib/core/dates";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { prisma } from "../../src/lib/core/prisma";
import { parseDraft, PurchaseError } from "../../src/lib/purchase/purchase";
import { postInvoice, saveInvoice, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { openShift } from "../../src/lib/pos/shift";
import { StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import {
  parseStockDraft,
  postItemIn,
  postItemOut,
  saveStockDraft,
  voidStockDoc,
  type FormType,
} from "../../src/lib/stock/stock-doc";
import { addOpnameItem, countOpnameLine, createOpname, opnameDiff, postOpname } from "../../src/lib/stock/stock-opname";
import { postTransfer, receiveTransfer, rejectTransfer, voidTransfer } from "../../src/lib/stock/stock-send";
import { konteks, persediaanTidakCocok, stokTidakCocok } from "./periksa-laporan";
import { bersihkan, cek, hitung, saldo, siapkan, tx } from "./uji-stok-data";

const P = "UJI9R";
const D = Prisma.Decimal;
const LANGKAH = Number(process.argv[2] ?? 300);
let s = Number(process.argv[3] ?? 20261220);
const acak = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const bulat = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
const pilih = <T>(x: readonly T[]): T => x[Math.floor(acak() * x.length)];

async function main() {
  const d = await siapkan(P);
  const cabang = [d.A, d.B];
  const hariIni = localDate(new Date(), "Asia/Jakarta");
  for (const c of cabang)
    await tx((t) => openShift(t, { branchId: c.ctx.branch.id, userId: c.ctx.userId, openingCash: new D(0) }));

  const baris = () =>
    Array.from({ length: bulat(1, 3) }, () => {
      const b = pilih(d.barang);
      const besar = acak() < 0.3;
      return {
        itemUnitId: besar ? b.dus : b.pcs,
        qty: besar ? String(bulat(1, 3)) : `${bulat(1, 20)}${pilih(["", "", ".5", ".3333"])}`,
        cost: `${bulat(0, 3000)}.${pilih(["00", "33", "57"])}`,
      };
    });
  const formulir = (type: FormType, c: typeof d.A, to?: number, dari = pilih(c.gudang)) =>
    tx((t) =>
      saveStockDraft(t, c.ctx, type, {
        id: null,
        clientKey: randomUUID(),
        input: parseStockDraft({ warehouseId: dari, toWarehouseId: to, date: hariIni, lines: baris() }, type),
      }),
    );
  const dok = (type: "ITEM_IN" | "ITEM_OUT" | "OPNAME" | "TRANSFER", c: typeof d.A) =>
    prisma.stockDocument.findMany({
      where: { type, status: "POSTED", branchId: c.ctx.branch.id },
      orderBy: { id: "asc" },
    });
  const jalan = (c: typeof d.A) =>
    prisma.stockDocument.findMany({
      where: {
        type: "TRANSFER",
        status: "POSTED",
        receivedAt: null,
        branchId: { not: c.ctx.branch.id },
        toWarehouse: { branchId: c.ctx.branch.id },
      },
      orderBy: { id: "asc" },
    });
  const nota = (type: "POS_SALE" | "PURCHASE", c: typeof d.A) =>
    prisma.document.findMany({ where: { type, status: "POSTED", branchId: c.ctx.branch.id }, orderBy: { id: "asc" } });
  const ambil = <T>(x: T[]): T => {
    if (x.length === 0) throw new StockError("(belum ada dokumen)");
    return acak() < 0.6 ? x[x.length - 1] : pilih(x);
  }; // yang terbaru lebih sering, karena barangnya biasanya belum terpakai
  const jual = async (c: typeof d.A, dobel = 1) => {
    const lines = Array.from({ length: dobel }, () => ({ itemUnitId: pilih(d.barang).pcs, qty: String(bulat(1, 12)) }));
    const total = String(lines.reduce((x, l) => x + Number(l.qty) * 5000, 0));
    await tx((t) =>
      postSale(
        t,
        { branch: c.ctx.branch, userId: c.ctx.userId, canDiscount: false },
        parseSale({
          clientKey: randomUUID(),
          warehouseId: pilih(c.gudang),
          expectedTotal: total,
          payments: [{ method: "CASH", amount: total }],
          lines,
        }),
      ),
    );
  };
  const aksi: Record<string, (c: typeof d.A) => Promise<unknown>> = {
    masuk: async (c) => {
      const x = await formulir("ITEM_IN", c);
      await tx((t) => postItemIn(t, c.ctx, x.id));
    },
    keluar: async (c) => {
      const x = await formulir("ITEM_OUT", c);
      await tx((t) => postItemOut(t, c.ctx, x.id));
    },
    pindah: async () => {
      const x = await formulir("TRANSFER", d.A, d.A.gudang[1], d.A.gudang[0]);
      await tx((t) => postTransfer(t, d.A.ctx, x.id));
    },
    kirim: async (c) => {
      const x = await formulir("TRANSFER", c, pilih(cabang.find((y) => y !== c)!.gudang));
      await tx((t) => postTransfer(t, c.ctx, x.id));
    },
    terima: async (c) => {
      const x = ambil(await jalan(c));
      await tx((t) => receiveTransfer(t, c.ctx, x.id));
    },
    tolakKiriman: async (c) => {
      const x = ambil(await jalan(c));
      await tx((t) => rejectTransfer(t, c.ctx, x.id, "acak"));
    },
    batalTransfer: async (c) => {
      const x = ambil(await dok("TRANSFER", c));
      await tx((t) => voidTransfer(t, c.ctx, x.id, "acak"));
    },
    opname: async (c) => {
      const warehouseId = pilih(c.gudang);
      const o = await tx((t) => createOpname(t, c.ctx, { clientKey: randomUUID(), warehouseId, note: null }));
      for (const b of d.barang.filter(() => acak() < 0.7))
        await tx((t) => addOpnameItem(t, c.ctx, o.id, acak() < 0.8 ? b.pcs : b.dus));
      for (const l of await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: o.id } })) {
        // menghitung sambil kasir berjualan
        await Promise.all([
          tx((t) =>
            countOpnameLine(
              t,
              c.ctx,
              o.id,
              l.id,
              l.conversion.eq(1) ? `${bulat(0, 40)}${pilih(["", ".25"])}` : String(bulat(0, 3)),
            ),
          ),
          acak() < 0.5 ? jual(c) : null,
        ]);
      }
      await tx((t) => postOpname(t, c.ctx, o.id));
    },
    batalMasuk: async (c) => {
      const x = ambil(await dok("ITEM_IN", c));
      await tx((t) => voidStockDoc(t, c.ctx, "ITEM_IN", x.id, "acak"));
    },
    batalKeluar: async (c) => {
      const x = ambil(await dok("ITEM_OUT", c));
      await tx((t) => voidStockDoc(t, c.ctx, "ITEM_OUT", x.id, "acak"));
    },
    batalOpname: async (c) => {
      const x = ambil(await dok("OPNAME", c));
      await tx((t) => voidStockDoc(t, c.ctx, "OPNAME", x.id, "acak"));
    },
    jual: (c) => jual(c, bulat(1, 3)),
    batalJual: async (c) => {
      const x = ambil(await nota("POS_SALE", c));
      await tx((t) => voidSale(t, c.ctx, { id: x.id, reason: "acak" }));
    },
    beli: async (c) => {
      const b = pilih(d.barang);
      const input = parseDraft({
        supplierId: d.supplier,
        warehouseId: pilih(c.gudang),
        date: hariIni,
        taxMode: "NONE",
        otherCost: "0",
        lines: [{ itemUnitId: pilih([b.pcs, b.dus]), qty: String(bulat(1, 15)), price: `${bulat(500, 4000)}.33` }],
      });
      await tx(async (t) => {
        const x = await saveInvoice(t, c.ctx, {
          id: null,
          clientKey: randomUUID(),
          orderId: null,
          dueDate: null,
          input,
        });
        await postInvoice(t, c.ctx, { id: x.id, deposit: "0", payment: null });
      });
    },
    batalBeli: async (c) => {
      const x = ambil(await nota("PURCHASE", c));
      await tx((t) => voidInvoice(t, c.ctx, x.id, "acak"));
    },
  };
  const bobot = [
    "masuk",
    "masuk",
    "masuk",
    "beli",
    "beli",
    "keluar",
    "keluar",
    "pindah",
    "pindah",
    "kirim",
    "kirim",
    "kirim",
    "terima",
    "terima",
    "terima",
    "tolakKiriman",
    "batalTransfer",
    "opname",
    "opname",
    "batalMasuk",
    "batalMasuk",
    "batalKeluar",
    "batalOpname",
    "batalTransfer",
    "batalBeli",
    "jual",
    "jual",
    "jual",
    "batalJual",
    "batalBeli",
  ];
  const berhasil: Record<string, number> = Object.fromEntries(Object.keys(aksi).map((k) => [k, 0]));
  const ditolak = new Map<string, number>();
  const jalankan = async (nama: string) => {
    try {
      await aksi[nama](pilih(cabang));
      berhasil[nama]++;
    } catch (e) {
      if (!(
        e instanceof StockError ||
        e instanceof PosError ||
        e instanceof PurchaseError ||
        e instanceof JournalError
      ))
        throw new Error(`${nama}: ${(e as Error).message}`, { cause: e });
      const pesan = `${nama}: ${e.message.replace(/\d[\w/]*/g, "#").slice(0, 90)}`;
      ditolak.set(pesan, (ditolak.get(pesan) ?? 0) + 1);
    }
  };

  const ids = d.barang.map((b) => b.id);
  const periksa = async () => {
    const masalah: string[] = [];
    if ((await verifyBalances(prisma, ids)).length) masalah.push("saldo != mutasi");
    if ((await verifyLayers(prisma, ids)).length) masalah.push("lapisan != saldo");
    // saldo yang seharusnya, dihitung hanya dari dokumen yang berlaku
    const transit = new Map(
      (await prisma.warehouse.findMany({ where: { isTransit: true, branch: { code: { startsWith: P } } } })).map(
        (w) => [w.branchId, w.id],
      ),
    );
    const harus = new Map<string, Prisma.Decimal>();
    const tambah = (itemId: number, gudang: number, qty: Prisma.Decimal) =>
      harus.set(`${itemId}:${gudang}`, (harus.get(`${itemId}:${gudang}`) ?? new D(0)).add(qty));
    for (const x of await prisma.stockDocument.findMany({
      where: { status: "POSTED", branch: { code: { startsWith: P } } },
      include: { lines: true, toWarehouse: true },
    })) {
      for (const l of x.lines) {
        const q = l.qty.mul(l.conversion);
        if (x.type === "ITEM_IN") tambah(l.itemId, x.toWarehouseId!, q);
        if (x.type === "ITEM_OUT") tambah(l.itemId, x.fromWarehouseId!, q.neg());
        if (x.type === "OPNAME") tambah(l.itemId, x.toWarehouseId!, opnameDiff(l)!);
        if (x.type === "TRANSFER") {
          tambah(l.itemId, x.fromWarehouseId!, q.neg());
          tambah(l.itemId, x.receivedAt ? x.toWarehouseId! : transit.get(x.branchId)!, q);
        }
      }
    }
    for (const x of await prisma.document.findMany({
      where: { status: "POSTED", branch: { code: { startsWith: P } } },
      include: { lines: true },
    })) {
      for (const l of x.lines)
        tambah(l.itemId, x.warehouseId!, l.qty.mul(l.conversion).mul(x.type === "PURCHASE" ? 1 : -1));
    }
    const ada = await prisma.stockBalance.findMany({ where: { itemId: { in: ids } } });
    for (const b of ada)
      if (!b.qty.eq(harus.get(`${b.itemId}:${b.warehouseId}`) ?? 0))
        masalah.push(
          `stok ${b.itemId}:${b.warehouseId} = ${b.qty}, menurut dokumen ${harus.get(`${b.itemId}:${b.warehouseId}`)}`,
        );
    if (ada.some((b) => [...transit.values()].includes(b.warehouseId) && b.qty.isNegative()))
      masalah.push("transit minus");
    let antar = new D(0);
    for (const c of cabang) {
      const id = c.ctx.branch.id;
      // nilai persediaan dihitung mandiri: isi lapisan FIFO dikurangi kekurangan yang belum tertutup (biaya sementara)
      const [{ nilai }] = await prisma.$queryRaw<{ nilai: string }[]>`
        SELECT (COALESCE((SELECT SUM(l."qtyRemaining" * l."unitCost") FROM "StockLayer" l JOIN "Warehouse" w ON w."id" = l."warehouseId" WHERE w."branchId" = ${id}), 0)
          - COALESCE((SELECT SUM((u."qty" - u."coveredQty" + COALESCE((SELECT SUM(r."qty") FROM "StockLayerUsage" r WHERE r."sourceUsageId" = u."id" AND r."layerId" IS NULL), 0)) * u."unitCost")
              FROM "StockLayerUsage" u JOIN "StockMovement" m ON m."id" = u."movementId" JOIN "Warehouse" w ON w."id" = m."warehouseId"
              WHERE w."branchId" = ${id} AND u."layerId" IS NULL AND u."qty" > 0), 0))::text AS nilai`;
      const beda = new D(await saldo(id, c.akun.ITEM_PERS)).sub(nilai);
      // tiap gerakan dibulatkan ke sen, jadi selisih paling banyak satu sen per gerakan
      if (
        beda.abs().gt(new D("0.01").mul(await prisma.stockMovement.count({ where: { warehouse: { branchId: id } } })))
      )
        masalah.push(`persediaan ${c.ctx.branch.code} beda ${beda}`);
      antar = antar.add(await saldo(id, c.akun.TR_ANTAR));
    }
    if (!antar.isZero()) masalah.push(`akun antar cabang ${antar}`);
    const semuaCabang = cabang.map((c) => c.ctx.branch.id);
    masalah.push(...(await persediaanTidakCocok(await konteks(semuaCabang, hariIni, hariIni))));
    masalah.push(...(await stokTidakCocok(await konteks(semuaCabang, hariIni, hariIni))));
    return masalah.join("; ");
  };

  let rusak = "";
  for (let i = 1; i <= LANGKAH && !rusak; i++) {
    const n = acak() < 0.25 ? 3 : 1;
    await Promise.all(Array.from({ length: n }, () => jalankan(pilih(bobot))));
    if (i % 10 === 0 || i === LANGKAH) {
      rusak = await periksa();
      if (rusak) console.log(`langkah ${i}: ${rusak}`);
    }
  }
  // aksi yang kebetulan selalu ditolak dicoba lagi di antara langkah acak lain, supaya semuanya benar-benar teruji
  for (const k of new Set(bobot))
    for (let n = 0; n < 60 && !berhasil[k] && !rusak; n++)
      for (const x of [pilih(bobot), pilih(bobot), k]) await jalankan(x);
  rusak ||= await periksa();
  cek("dokumen, stok, lapisan, dan buku besar cocok di setiap pemeriksaan", rusak, "");
  console.log("berhasil:", JSON.stringify(berhasil));
  console.log(
    [...ditolak]
      .sort((x, y) => y[1] - x[1])
      .map(([k, v]) => `  ${v}x ${k}`)
      .join("\n"),
  );
  if (LANGKAH >= 300)
    cek(
      "langkah yang tidak pernah berhasil",
      Object.entries(berhasil)
        .filter(([, v]) => v === 0)
        .map(([k]) => k)
        .join(" "),
      "",
    );
  const gl = await prisma.journal.findMany({
    where: { branch: { code: { startsWith: P } } },
    include: { lines: true },
  });
  cek(
    "semua jurnal seimbang",
    gl.filter((j) => !j.lines.reduce((x, l) => x.add(l.debit).sub(l.credit), new D(0)).isZero()).length,
    0,
  );
}
main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P);
    console.log(hitung.gagal ? `\n${hitung.gagal} GAGAL` : "\nSEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
    await prisma.$disconnect();
  });
