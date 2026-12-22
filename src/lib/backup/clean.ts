// Kosongkan Data: transaksi dihapus, master dan pengaturan tetap. Dikerjakan di salinan database, lalu salinannya yang
// dipakai; data lama tidak disentuh dan tetap tersimpan di Pengaturan Database.
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../../generated/prisma/client";
import { controlAccounts, FinanceError } from "../accounting/finance";
import { JournalError, mappedAccounts, postJournal } from "../accounting/journal";
import { postOpeningDebt, saveAccountOpening } from "../accounting/opening-balance";
import type { Side } from "../accounting/settlement";
import { localDate } from "../core/dates";
import { nextNumber } from "../core/numbering";
import { pointBalances } from "../points/points";
import { PosError } from "../pos/pos-pricing";
import { payableFrom, payableSelect } from "../purchase/purchase-invoice";
import { PurchaseError } from "../purchase/purchase-pricing";
import { receivableFrom } from "../sales/receivable";
import { postStockIn, StockError } from "../stock/stock";
import { itemAccounts } from "../stock/stock-journal";
import { backupPath, dumpDatabase, recorded } from "./backup";
import { dropDatabase, readLabel } from "./labels";
import { activeName, BackupError, countRows, databaseUrl, exclusive, withClient } from "./pg";
import { restoreInto } from "./restore";
import { activate, buildSpare, freeLabel } from "./swap";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const zero = new D(0);

/** Tabel yang dikosongkan. Tabel baru harus masuk ke salah satu daftar ini; dijaga test-kosongkan. */
export const TRANSACTION_TABLES = [
  "CashDrawerEntry",
  "CashTransaction",
  "CashTransactionLine",
  "CashierShift",
  "ClosedPeriod",
  "DepositUsage",
  "Document",
  "DocumentLine",
  "DocumentLineComponent",
  "DocumentSales",
  "ItemMonthlyBalance",
  "ItemSerial",
  "Journal",
  "JournalLine",
  "NumberSequence",
  "Payment",
  "PaymentAllocation",
  "PointMovement",
  "ReturnOffset",
  "SerialHistory",
  "StockBalance",
  "StockCover",
  "StockDocument",
  "StockDocumentLine",
  "StockLayer",
  "StockLayerUsage",
  "StockMovement",
  "StockPosting",
];
export const MASTER_TABLES = [
  "Account",
  "AccountMapping",
  "AppImage",
  "AssemblyPart",
  "Bank",
  "Branch",
  "Brand",
  "Category",
  "Customer",
  "CustomerGroup",
  "EMoneyProduct",
  "GroupDiscount",
  "ImportBatch",
  "Item",
  "ItemImage",
  "ItemPrice",
  "ItemUnit",
  "LabelTemplate",
  "NumberFormat",
  "PointReward",
  "Promo",
  "PromoItem",
  "Region",
  "Role",
  "Salesperson",
  "Session",
  "Setting",
  "Supplier",
  "Unit",
  "User",
  "UserBranch",
  "Warehouse",
];

export const CLEAN_MODES = { transaksi: "Kosongkan transaksi", saldo: "Kosongkan, saldo dipindah" } as const;
export const CLEAN_WORD = "KOSONGKAN"; // diketik ulang sebagai konfirmasi
export type CleanMode = keyof typeof CLEAN_MODES;
export type CleanResult = { previous: string; summary: string };

// ---------- saldo yang dibawa ----------

type BranchRef = { id: number; code: string; timezone: string };
type Debt = { side: Side; partyId: number; number: string; date: Date; dueDate: Date | null; left: Dec; note: string };
type Goods = { itemId: number; qty: Dec; unitCost: Dec };
type Balances = {
  branch: BranchRef;
  stock: { warehouseId: number; goods: Goods[]; serials: Map<number, string[]> }[];
  debts: Debt[];
  accounts: { accountId: number; amount: Dec; profit: boolean }[]; // debit - kredit
};

/** Keadaan yang tidak bisa diwakili saldo awal. Pesannya menyebut contoh, supaya bisa dibereskan dulu. */
async function assertCarryable(db: Tx) {
  const stop = (what: string, names: string[], fix: string) => {
    if (names.length > 0)
      throw new BackupError(
        `${what}: ${names.slice(0, 5).join(", ")}${names.length > 5 ? ", dan lainnya" : ""}. ${fix}`,
      );
  };
  const negative = await db.stockBalance.findMany({
    where: { qty: { lt: 0 } },
    include: { item: { select: { code: true } } },
    take: 6,
  });
  stop(
    "Ada stok minus",
    negative.map((b) => b.item.code),
    "Betulkan lewat opname atau pembelian dulu.",
  );
  const moving = await db.stockBalance.findMany({
    where: { qty: { not: 0 }, warehouse: { isTransit: true } },
    include: { item: { select: { code: true } } },
    take: 6,
  });
  stop(
    "Ada kiriman antar cabang yang belum diterima",
    moving.map((b) => b.item.code),
    "Terima atau tolak kirimannya dulu.",
  );
  const giro = await db.payment.findMany({
    where: { method: "GIRO", clearedAt: null, reversesId: null, reversedBy: null },
    select: { number: true },
    take: 6,
  });
  stop(
    "Ada BG/cek yang belum cair",
    giro.map((p) => p.number),
    "Cairkan atau batalkan dulu.",
  );
  // DP: uang masuk dan keluar atas pesanan, dikurangi yang sudah terpakai di faktur yang berlaku
  const deposits = await db.$queryRaw<{ number: string }[]>`
    SELECT d."number" FROM "Document" d
    WHERE d."type" IN ('PURCHASE_ORDER', 'SALES_ORDER') AND d."status" = 'POSTED' AND
      ABS(COALESCE((SELECT SUM(CASE WHEN (y."direction" = 'IN') = (d."type" = 'SALES_ORDER') THEN a."amount" ELSE -a."amount" END)
        FROM "PaymentAllocation" a JOIN "Payment" y ON y."id" = a."paymentId" WHERE a."documentId" = d."id"), 0))
      <> COALESCE((SELECT SUM(u."amount") FROM "DepositUsage" u JOIN "Document" f ON f."id" = u."invoiceDocumentId"
        WHERE u."orderDocumentId" = d."id" AND f."status" = 'POSTED'), 0)
    ORDER BY d."id" LIMIT 6`;
  stop(
    "Ada DP pesanan yang belum terpakai",
    deposits.map((d) => d.number),
    "Buat fakturnya atau kembalikan DP-nya dulu.",
  );
}

async function readBalances(db: Tx, branch: BranchRef): Promise<Balances> {
  const warehouses = await db.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  const stock: Balances["stock"] = [];
  for (const { id: warehouseId } of warehouses) {
    const layers = await db.stockLayer.findMany({
      where: { warehouseId, qtyRemaining: { gt: 0 } },
      orderBy: [{ itemId: "asc" }, { date: "asc" }, { id: "asc" }],
      select: { itemId: true, qtyRemaining: true, unitCost: true },
    });
    const goods: Goods[] = [];
    for (const l of layers) {
      const last = goods.at(-1);
      if (last?.itemId === l.itemId && last.unitCost.eq(l.unitCost)) last.qty = last.qty.add(l.qtyRemaining);
      else goods.push({ itemId: l.itemId, qty: l.qtyRemaining, unitCost: l.unitCost });
    }
    const serials = new Map<number, string[]>();
    for (const s of await db.itemSerial.findMany({
      where: { warehouseId, status: "IN_STOCK" },
      orderBy: { id: "asc" },
      select: { itemId: true, serialNo: true },
    }))
      serials.set(s.itemId, [...(serials.get(s.itemId) ?? []), s.serialNo]);
    if (goods.length > 0) stock.push({ warehouseId, goods, serials });
  }

  const debts: Debt[] = [];
  for (const [side, types] of [
    ["hutang", ["PURCHASE", "OPENING_PAYABLE"]],
    ["piutang", ["SALE", "OPENING_RECEIVABLE"]],
  ] as const) {
    const docs = await db.document.findMany({
      where: { branchId: branch.id, status: "POSTED", type: { in: [...types] } },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      select: {
        ...payableSelect,
        number: true,
        externalNo: true,
        type: true,
        date: true,
        dueDate: true,
        supplierId: true,
        customerId: true,
      },
    });
    for (const d of docs) {
      const left = (side === "hutang" ? payableFrom(d) : receivableFrom(d)).balance;
      const partyId = side === "hutang" ? d.supplierId : d.customerId;
      if (!left.gt(0) || partyId === null) continue;
      const old = d.type.startsWith("OPENING") && d.externalNo ? d.externalNo : d.number;
      debts.push({ side, partyId, number: old, date: d.date, dueDate: d.dueDate, left, note: `Sisa dari ${d.number}` });
    }
  }

  const accounts = await db.$queryRaw<{ accountId: number; amount: Dec; profit: boolean }[]>`
    SELECT l."accountId", SUM(l."debit" - l."credit") AS "amount", a."type" IN ('REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME', 'OTHER_EXPENSE') AS "profit"
    FROM "JournalLine" l JOIN "Journal" j ON j."id" = l."journalId" JOIN "Account" a ON a."id" = l."accountId"
    WHERE j."branchId" = ${branch.id} GROUP BY l."accountId", a."type" ORDER BY l."accountId"`;
  return { branch, stock, debts, accounts };
}

const LINES_PER_DOC = 500;

/** Tulis saldo satu cabang sebagai saldo awal item, hutang, piutang, dan perkiraan, lewat layanan yang sama dengan layarnya. */
async function writeBalances(tx: Tx, userId: number, b: Balances) {
  const { branch } = b;
  const now = new Date();
  const today = localDate(now, branch.timezone);
  const posted = new Map<number, Dec>(); // yang sudah dijurnal selain saldo awal perkiraan
  for (const { warehouseId, goods, serials } of b.stock) {
    const units = new Map(
      (
        await tx.itemUnit.findMany({
          where: { itemId: { in: goods.map((g) => g.itemId) }, conversion: 1 },
          select: { id: true, itemId: true },
        })
      ).map((u) => [u.itemId, u.id]),
    );
    for (let at = 0; at < goods.length; at += LINES_PER_DOC) {
      const part = goods.slice(at, at + LINES_PER_DOC);
      const number = await nextNumber(tx, branch, "SA", now);
      const doc = await tx.stockDocument.create({
        data: {
          number,
          type: "OPENING",
          status: "POSTED",
          date: now,
          note: "Saldo pindahan",
          toWarehouseId: warehouseId,
          branchId: branch.id,
          userId,
        },
      });
      const lines = [];
      for (const g of part) {
        // nomor seri tidak punya biaya sendiri, jadi dibagi ke lapisan menurut urutannya
        const serialNos = serials.get(g.itemId)?.splice(0, g.qty.toNumber()) ?? [];
        const line = await tx.stockDocumentLine.create({
          data: {
            stockDocumentId: doc.id,
            itemId: g.itemId,
            itemUnitId: units.get(g.itemId)!,
            qty: g.qty,
            cost: g.unitCost.toDecimalPlaces(2, D.ROUND_HALF_UP),
            serialNos,
          },
        });
        lines.push({ ...g, warehouseId, stockLineId: line.id, serials: serialNos });
      }
      const r = await postStockIn(tx, { branch, refType: "OPENING", refNo: number, date: now, lines });
      const acc = await itemAccounts(
        tx,
        branch.id,
        part.map((g) => g.itemId),
      );
      const { SA_HPP } = await mappedAccounts(tx, branch.id, ["SA_HPP"] as const);
      await postJournal(tx, {
        branch,
        date: now,
        refType: "OPENING",
        refNo: number,
        note: `Saldo awal item ${number}`,
        lines: [
          ...r.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, debit: d.value })),
          { accountId: SA_HPP, credit: r.totalValue },
        ],
      });
      posted.set(SA_HPP, (posted.get(SA_HPP) ?? zero).sub(r.totalValue));
    }
  }
  for (const d of b.debts)
    await postOpeningDebt(tx, { branch, userId }, d.side, {
      clientKey: randomUUID(),
      partyId: d.partyId,
      externalNo: d.number.slice(0, 60),
      date: localDate(d.date, branch.timezone),
      dueDate: d.dueDate && localDate(d.dueDate, branch.timezone),
      total: d.left,
      note: d.note,
    });

  // saldo akhir tiap akun harus sama dengan buku lama; laba rugi yang sudah berjalan masuk laba ditahan
  const { HISTORICAL, LABATAHAN } = await mappedAccounts(tx, branch.id, ["HISTORICAL", "LABATAHAN"] as const);
  const skip = new Set([...(await controlAccounts(tx, branch.id)).keys(), HISTORICAL]);
  const target = new Map<number, Dec>([...posted.keys()].map((id) => [id, zero]));
  const add = (id: number, v: Dec) => target.set(id, (target.get(id) ?? zero).add(v));
  for (const a of b.accounts) add(a.profit ? LABATAHAN : a.accountId, a.amount);
  const lines = [...target].flatMap(([accountId, v]) => {
    const left = v.sub(posted.get(accountId) ?? zero);
    if (skip.has(accountId) || left.isZero()) return [];
    return [{ accountId, debit: left.gt(0) ? left : zero, credit: left.lt(0) ? left.neg() : zero }];
  });
  if (lines.length > 0)
    await saveAccountOpening(tx, { branch, userId }, { clientKey: randomUUID(), date: today, seen: null, lines });
}

/** Kosongkan transaksi di database `name`; pada cara "saldo", saldo hari ini ditulis lagi sebagai saldo awal. */
async function cleanSpare(name: string, userId: number, mode: CleanMode) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl(name) }) });
  try {
    await db.$transaction(
      async (tx) => {
        const branches = await tx.branch.findMany({
          orderBy: { id: "asc" },
          select: { id: true, code: true, timezone: true },
        });
        const balances: Balances[] = [];
        let points = new Map<number, number>();
        if (mode === "saldo") {
          await assertCarryable(tx);
          for (const b of branches) balances.push(await readBalances(tx, b));
          const holders = await tx.pointMovement.findMany({ distinct: ["customerId"], select: { customerId: true } });
          points = await pointBalances(
            tx,
            holders.map((h) => h.customerId),
          );
        }
        // tanpa CASCADE: bila ada tabel master yang ternyata menunjuk ke transaksi, PostgreSQL menolaknya
        await tx.$executeRawUnsafe(
          `TRUNCATE ${TRANSACTION_TABLES.map((t) => `public."${t}"`).join(", ")} RESTART IDENTITY`,
        );
        if (mode !== "saldo") return;
        // pihak dan akun yang sudah nonaktif tetap punya saldo; diaktifkan selama pemindahan saja
        const off = { where: { active: false }, select: { id: true } } as const;
        const ids = (rows: { id: number }[]) => ({ where: { id: { in: rows.map((r) => r.id) } } });
        const suppliers = ids(await tx.supplier.findMany(off));
        const customers = ids(await tx.customer.findMany(off));
        const accounts = ids(await tx.account.findMany(off));
        const setActive = async (active: boolean) => {
          await tx.supplier.updateMany({ ...suppliers, data: { active } });
          await tx.customer.updateMany({ ...customers, data: { active } });
          await tx.account.updateMany({ ...accounts, data: { active } });
        };
        await setActive(true);
        for (const b of balances) await writeBalances(tx, userId, b);
        await setActive(false);
        await tx.pointMovement.createMany({
          data: [...points]
            .filter(([, n]) => n !== 0)
            .map(([customerId, n]) => ({
              customerId,
              points: n,
              type: "ADJUST" as const,
              note: "Saldo pindahan",
              branchId: branches[0].id,
              userId,
            })),
        });
      },
      { timeout: 30 * 60_000, maxWait: 30_000 },
    );
  } catch (e) {
    const known = [FinanceError, JournalError, StockError, PosError, PurchaseError].some((c) => e instanceof c);
    if (known) throw new BackupError(`Saldo tidak bisa dipindahkan. ${(e as Error).message}`);
    throw e;
  } finally {
    await db.$disconnect();
  }
}

export const cleanDatabase = (by: { id: number; username: string }, mode: CleanMode): Promise<CleanResult> =>
  recorded(by.username, "Kosongkan data", CLEAN_MODES[mode], () =>
    exclusive(async (admin) => {
      const active = activeName();
      const open = await withClient(active, (c) =>
        c.query<{ username: string }>(
          'SELECT u.username FROM "CashierShift" s JOIN "User" u ON u.id = s."userId" WHERE s."closedAt" IS NULL LIMIT 5',
        ),
      );
      if (open.rows.length > 0)
        throw new BackupError(
          `Masih ada shift kasir yang terbuka (${open.rows.map((r) => r.username).join(", ")}). Tutup dulu.`,
        );
      const file = await dumpDatabase(active, by.username, "Otomatis sebelum mengosongkan data");
      let before: Record<string, number> = {};
      const next = await buildSpare(admin, async (database) => {
        before = (await restoreInto(database, await backupPath(file))).counts;
        await cleanSpare(database, by.id, mode);
        const old = await readLabel(active);
        const label = await freeLabel(admin, `${old.slice(0, 60)} (${mode === "saldo" ? "saldo pindahan" : "kosong"})`);
        return { label, createdAt: new Date().toISOString(), by: by.username };
      });
      // transaksi yang disimpan selama penyiapan tidak ikut terbawa, jadi lebih baik diulang
      const after = await withClient(active, countRows);
      if (TRANSACTION_TABLES.some((t) => after[t] !== before[t])) {
        await dropDatabase(admin, next);
        throw new BackupError(
          "Ada transaksi baru selama data disiapkan, jadi dibatalkan. Pastikan tidak ada yang bertransaksi, lalu ulangi.",
        );
      }
      const { previous } = await activate(admin, next);
      const label = await readLabel(previous);
      return { previous, summary: `Data lama tersimpan sebagai database "${label}".` };
    }),
  );
