// Uji Kosongkan Data di database sementara web_kasir_uji_kosongkan: transaksi habis dan master utuh; pada cara "saldo pindahan",
// stok, hutang, piutang, poin, nomor seri, dan saldo tiap akun sama dengan sebelumnya.   npx tsx prisma/uji/test-kosongkan.ts
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buang, pasang } from "./db-sementara";

const DB = "web_kasir_uji_kosongkan";
const dir = mkdtempSync(path.join(tmpdir(), "uji-kosongkan-"));
let gagal = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const [a, b] = [JSON.stringify(hasil), JSON.stringify(harapan)];
  if (a !== b) gagal++;
  console.log(`${a === b ? "OK   " : "GAGAL"} ${nama}${a === b ? "" : `: ${a} (seharusnya ${b})`}`);
};

async function main() {
  process.env.DATABASE_URL = await pasang(DB, ["prisma/seed.ts", "prisma/data-contoh.ts"]);
  process.env.BACKUP_DIR = dir;
  process.env.BACKUP_SECRET = randomBytes(32).toString("hex");
  const { prisma } = await import("../../src/lib/core/prisma");
  const { Prisma } = await import("../../src/generated/prisma/client");
  const { isiAlur } = await import("./alur-data");
  const C = await import("../../src/lib/backup/clean");
  const D = await import("../../src/lib/backup/databases");
  const P = await import("../../src/lib/backup/pg");
  const { pointBalances } = await import("../../src/lib/points/points");
  const { verifyBalances, verifyLayers } = await import("../../src/lib/stock/stock");
  const { verifySerials } = await import("../../src/lib/stock/serial");
  const { payableOf } = await import("../../src/lib/purchase/purchase-invoice");
  const { receivableOf } = await import("../../src/lib/sales/receivable");
  const { postSettlement, parseSettlement } = await import("../../src/lib/accounting/settlement");
  const { parseStockDraft, postItemIn, saveStockDraft } = await import("../../src/lib/stock/stock-doc");
  const hitung = () => P.withClient(DB, P.countRows);
  const tolak = async (nama: string, fn: () => Promise<unknown>, pesan: string) => {
    try {
      await fn();
      cek(nama, "diterima", pesan);
    } catch (e) {
      cek(nama, e instanceof P.BackupError && e.message.includes(pesan) ? pesan : String(e), pesan);
    }
  };
  const buangSemua = () =>
    P.withClient("postgres", async (c) => {
      const r = await c.query<{ d: string }>("SELECT datname AS d FROM pg_database WHERE starts_with(datname, $1)", [
        `${DB}_d`,
      ]);
      for (const { d } of r.rows) await c.query(`DROP DATABASE ${P.ident(d)} WITH (FORCE)`);
    });

  try {
    await buangSemua();
    // 1. tiap tabel sudah digolongkan
    const semua = Object.values(Prisma.ModelName).sort();
    cek("semua tabel ada di salah satu daftar", [...C.TRANSACTION_TABLES, ...C.MASTER_TABLES].sort(), semua);

    const a = await isiAlur();
    const admin = { id: a.A.userId, username: "admin" };
    // tambahan: barang berseri, pelanggan dan akun nonaktif yang masih bersaldo
    const pcs = await prisma.unit.findFirstOrThrow();
    const berseri = await prisma.item.create({
      data: {
        code: "UJISN",
        name: "Barang berseri",
        useSerial: true,
        units: { create: { unitId: pcs.id, conversion: 1 } },
      },
      include: { units: true },
    });
    const ctx = { branch: a.A.branch, userId: a.A.userId };
    const masuk = async (itemUnitId: number, cost: string, serials: string[]) =>
      prisma.$transaction(async (t) => {
        const input = parseStockDraft(
          {
            warehouseId: a.gudang.A,
            date: a.tanggal,
            lines: [{ itemUnitId, qty: String(serials.length), cost, serials }],
          },
          "ITEM_IN",
        );
        const { id } = await saveStockDraft(t, ctx, "ITEM_IN", { id: null, clientKey: randomUUID(), input });
        await postItemIn(t, ctx, id);
      });
    await masuk(berseri.units[0].id, "1000.10", ["SN1", "SN2"]);
    await masuk(berseri.units[0].id, "1500", ["SN3"]);
    const berhutang = await prisma.document.findFirstOrThrow({
      where: { type: { in: ["SALE", "OPENING_RECEIVABLE"] }, status: "POSTED" },
      orderBy: { total: "desc" },
    });
    await prisma.customer.update({ where: { id: berhutang.customerId! }, data: { active: false } });

    /** Keadaan yang harus bertahan. Laba rugi dan akun penyeimbang disatukan ke laba ditahan. */
    const keadaan = async () => {
      const akun = await prisma.$queryRaw<{ b: number; code: string; v: string }[]>`
        SELECT j."branchId" AS b, CASE WHEN a."type" IN ('REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME', 'OTHER_EXPENSE') THEN '3202' ELSE a."code" END AS code,
          SUM(l."debit" - l."credit")::numeric(18,2)::text AS v
        FROM "JournalLine" l JOIN "Journal" j ON j."id" = l."journalId" JOIN "Account" a ON a."id" = l."accountId"
        GROUP BY 1, 2 HAVING SUM(l."debit" - l."credit") <> 0 ORDER BY 1, 2`;
      const stok = await prisma.stockBalance.findMany({
        where: { qty: { not: 0 } },
        orderBy: [{ warehouseId: "asc" }, { itemId: "asc" }],
      });
      const lapis = await prisma.stockLayer.groupBy({
        by: ["itemId", "warehouseId", "unitCost"],
        where: { qtyRemaining: { gt: 0 } },
        _sum: { qtyRemaining: true },
        orderBy: [{ itemId: "asc" }, { warehouseId: "asc" }, { unitCost: "asc" }],
      });
      const tagihan = async (jenis: "hutang" | "piutang") => {
        const types =
          jenis === "hutang" ? (["PURCHASE", "OPENING_PAYABLE"] as const) : (["SALE", "OPENING_RECEIVABLE"] as const);
        const docs = await prisma.document.findMany({ where: { type: { in: [...types] }, status: "POSTED" } });
        const hasil: string[] = [];
        for (const x of docs) {
          const sisa = (jenis === "hutang" ? await payableOf(prisma, x.id) : await receivableOf(prisma, x.id)).balance;
          if (sisa.isZero()) continue;
          const nomor = x.type.startsWith("OPENING") ? x.externalNo : x.number;
          hasil.push(
            [
              x.branchId,
              x.supplierId ?? x.customerId,
              nomor,
              sisa,
              x.date.toISOString().slice(0, 10),
              x.dueDate?.toISOString(),
            ].join("|"),
          );
        }
        return hasil.sort();
      };
      const pemegang = await prisma.customer.findMany({ select: { id: true } });
      return {
        akun: akun.map((x) => `${x.b} ${x.code}=${x.v}`),
        stok: stok.map((s) => `${s.itemId}@${s.warehouseId}=${s.qty}`),
        lapis: lapis.map((l) => `${l.itemId}@${l.warehouseId} ${l._sum.qtyRemaining} x ${l.unitCost}`),
        hutang: await tagihan("hutang"),
        piutang: await tagihan("piutang"),
        poin: [
          ...(await pointBalances(
            prisma,
            pemegang.map((p) => p.id),
          )),
        ]
          .filter(([, n]) => n !== 0)
          .sort(([x], [y]) => x - y),
        serial: (await prisma.itemSerial.findMany({ where: { status: "IN_STOCK" }, orderBy: { serialNo: "asc" } })).map(
          (s) => `${s.serialNo}@${s.warehouseId}`,
        ),
      };
    };
    const master = async () => {
      const n = await hitung();
      return Object.fromEntries(C.MASTER_TABLES.filter((t) => t !== "Session").map((t) => [t, n[t]]));
    };

    // 2. yang belum bisa dipindah ditolak, data aktif tidak berubah
    const awal = await keadaan();
    const masterAwal = await master();
    const jumlahAwal = await hitung();
    const label = async () => (await D.listDatabases()).map((d) => `${d.label}${d.active ? "*" : ""}`);
    const terbuka = await prisma.cashierShift.count({ where: { closedAt: null } });
    cek("data uji punya shift terbuka", terbuka > 0, true);
    await tolak("shift terbuka", () => C.cleanDatabase(admin, "transaksi"), "shift kasir yang terbuka");
    await prisma.cashierShift.updateMany({ where: { closedAt: null }, data: { closedAt: new Date() } });
    const minus = await prisma.stockBalance.findFirstOrThrow({ where: { warehouseId: a.gudang.A } });
    const kunciMinus = { itemId_warehouseId: { itemId: minus.itemId, warehouseId: minus.warehouseId } };
    await prisma.stockBalance.update({ where: kunciMinus, data: { qty: -1 } });
    await tolak("stok minus", () => C.cleanDatabase(admin, "saldo"), "stok minus");
    await prisma.stockBalance.update({ where: kunciMinus, data: { qty: minus.qty } });
    const dp = await prisma.depositUsage.findFirstOrThrow();
    const kunciDp = {
      orderDocumentId_invoiceDocumentId: {
        orderDocumentId: dp.orderDocumentId,
        invoiceDocumentId: dp.invoiceDocumentId,
      },
    };
    await prisma.depositUsage.update({ where: kunciDp, data: { amount: dp.amount.sub(1) } });
    await tolak("DP belum terpakai", () => C.cleanDatabase(admin, "saldo"), "DP pesanan yang belum terpakai");
    await prisma.depositUsage.update({ where: kunciDp, data: { amount: dp.amount } });
    cek(
      "ditolak: data aktif dan daftar database tetap",
      [await hitung(), await label()],
      [jumlahAwal, ["Data utama*"]],
    );

    // 3. saldo pindahan
    let mulai = Date.now();
    await C.cleanDatabase(admin, "saldo");
    console.log(`saldo pindahan: ${Date.now() - mulai} ms`);
    const sesudah = await keadaan();
    for (const k of Object.keys(awal) as (keyof typeof awal)[]) cek(`${k} sama`, sesudah[k], awal[k]);
    cek(
      "ada isinya",
      Object.values(awal).map((x) => x.length > 0),
      Object.values(awal).map(() => true),
    );
    cek("master utuh", await master(), masterAwal);
    const jenis = await prisma.document.groupBy({ by: ["type"], orderBy: { type: "asc" } });
    cek("hanya dokumen saldo awal", jenis.map((j) => j.type).sort(), ["OPENING_PAYABLE", "OPENING_RECEIVABLE"]);
    cek(
      "laba rugi mulai dari nol",
      await prisma.journalLine.count({
        where: { account: { type: { in: ["REVENUE", "COGS", "EXPENSE", "OTHER_INCOME", "OTHER_EXPENSE"] } } },
      }),
      0,
    );
    cek(
      "stok = kartu stok = lapisan = serial",
      [await verifyBalances(prisma), await verifyLayers(prisma), await verifySerials(prisma)],
      [[], [], []],
    );
    cek(
      "pelanggan nonaktif tetap nonaktif",
      (await prisma.customer.findUniqueOrThrow({ where: { id: berhutang.customerId! } })).active,
      false,
    );
    cek("data lama tersimpan", (await label()).sort(), ["Data utama", "Data utama (saldo pindahan)*"]);

    // 4. data pindahan bisa dipakai: hutang lama dilunasi
    const hutang = await prisma.document.findFirstOrThrow({
      where: { type: "OPENING_PAYABLE", branchId: a.A.branch.id },
    });
    const sisa = (await payableOf(prisma, hutang.id)).balance;
    await prisma.$transaction((t) =>
      postSettlement(
        t,
        ctx,
        "hutang",
        parseSettlement(
          {
            clientKey: randomUUID(),
            partyId: hutang.supplierId,
            date: a.tanggal,
            money: { method: "CASH", amount: sisa.toFixed(2) },
            lines: [{ documentId: hutang.id, amount: sisa.toFixed(2), discount: "0" }],
          },
          "hutang",
        ),
      ),
    );
    cek("hutang pindahan lunas", (await payableOf(prisma, hutang.id)).balance.toFixed(), "0");

    // 5. kosongkan transaksi saja
    mulai = Date.now();
    await C.cleanDatabase(admin, "transaksi");
    console.log(`kosongkan: ${Date.now() - mulai} ms`);
    const n = await hitung();
    cek(
      "semua tabel transaksi kosong",
      C.TRANSACTION_TABLES.filter((t) => n[t] !== 0),
      [],
    );
    cek("master tetap utuh", await master(), masterAwal);

    // 6. data lama bisa dipakai lagi
    const lama = (await D.listDatabases()).find((d) => d.label === "Data utama")!;
    await D.switchDatabase("uji", lama.name, "Data utama");
    cek("data pertama kembali persis", await keadaan(), awal);
  } finally {
    await prisma.$disconnect();
    await buangSemua();
  }
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await buang(DB);
    rmSync(dir, { recursive: true, force: true });
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
  });
