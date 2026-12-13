"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { idOrNull } from "@/lib/catalog/item";
import { assertVoidable, JournalError, mappedAccounts, postJournal, reverseJournal } from "@/lib/accounting/journal";
import { advisoryLock } from "@/lib/core/lock";
import { nextNumber } from "@/lib/core/numbering";
import { startOfLocalDay } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { readSerials } from "@/lib/stock/serial";
import { postStockIn, StockError, StockInLine } from "@/lib/stock/stock";
import { itemAccounts } from "@/lib/stock/stock-journal";
import { voidStock } from "@/lib/stock/stock-return";

const D = Prisma.Decimal;
const fail = (message: string): Result => ({ ok: false, message });
const TX = { timeout: 120_000, maxWait: 10_000 };

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = idOrNull(form.get("id"));
  const permission =
    intent === "save"
      ? id
        ? "saldoawal.update"
        : "saldoawal.create"
      : intent === "void" || intent === "delete"
        ? "saldoawal.delete"
        : "saldoawal.update";
  const { user, branch } = await requirePermission(permission);
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };

  const load = () =>
    prisma.stockDocument.findFirst({
      where: { id: id ?? 0, type: "OPENING", branchId: branch.id },
      include: { lines: { include: { item: true, itemUnit: true }, orderBy: { id: "asc" } } },
    });

  // ---------- simpan kepala dokumen ----------
  if (intent === "save") {
    const date = startOfLocalDay(String(form.get("date") ?? "").trim(), branch.timezone);
    if (!date) return fail("Tanggal tidak valid.");
    const warehouseId = idOrNull(form.get("warehouseId"));
    if (!warehouseId) return fail("Pilih gudang.");
    const wh = await prisma.warehouse.findFirst({ where: { id: warehouseId, branchId: branch.id, active: true } });
    if (!wh) return fail("Gudang tidak ditemukan atau bukan milik cabang ini.");
    const note =
      String(form.get("note") ?? "")
        .trim()
        .slice(0, 200) || null;

    let docId: number;
    if (id) {
      const doc = await load();
      if (!doc) return fail("Dokumen tidak ditemukan.");
      if (doc.status !== "DRAFT") return fail("Hanya dokumen draf yang bisa diubah.");
      await prisma.stockDocument.update({ where: { id }, data: { date, toWarehouseId: warehouseId, note } });
      docId = id;
    } else {
      const created = await prisma.$transaction(async (tx) => {
        const number = await nextNumber(tx, cab, "SA");
        return tx.stockDocument.create({
          data: {
            number,
            type: "OPENING",
            status: "DRAFT",
            date,
            toWarehouseId: warehouseId,
            note,
            branchId: branch.id,
            userId: user.id,
          },
          select: { id: true },
        });
      });
      docId = created.id;
    }
    revalidatePath("/saldo-awal");
    redirect(`/saldo-awal/${docId}`);
  }

  const doc = await load();
  if (!doc) return fail("Dokumen tidak ditemukan.");

  // ---------- tambah baris ----------
  if (intent === "addLine") {
    if (doc.status !== "DRAFT") return fail("Hanya dokumen draf yang bisa diubah.");
    const code = String(form.get("code") ?? "").trim();
    if (!code) return fail("Isi kode atau barcode item.");
    const unitText = String(form.get("unit") ?? "").trim();
    const qtyText = String(form.get("qty") ?? "").trim();
    if (!/^\d{1,14}(\.\d{1,4})?$/.test(qtyText) || new D(qtyText).lte(0))
      return fail("Jumlah harus angka lebih dari 0 (maks. 4 desimal).");
    const costText = String(form.get("cost") ?? "").trim();
    if (costText && !/^\d{1,16}(\.\d{1,2})?$/.test(costText))
      return fail("Harga pokok harus angka 0 atau lebih (maks. 2 desimal).");

    const byBarcode = await prisma.itemUnit.findUnique({ where: { barcode: code }, include: { item: true } });
    let item = byBarcode?.item ?? null;
    let unitRow: { id: number; cost: Prisma.Decimal; conversion: Prisma.Decimal } | null = byBarcode;
    if (!byBarcode) {
      const found = await prisma.item.findFirst({
        where: { code: { equals: code, mode: "insensitive" } },
        include: { units: { include: { unit: true } } },
      });
      if (!found) return fail(`Item "${code}" tidak ditemukan.`);
      item = found;
      const row = unitText
        ? found.units.find((u) => u.unit.name.toLowerCase() === unitText.toLowerCase())
        : found.units.find((u) => new D(u.conversion).eq(1));
      if (!row)
        return fail(
          unitText
            ? `Item ${found.code} tidak punya satuan "${unitText}".`
            : `Item ${found.code} belum punya satuan dasar.`,
        );
      unitRow = row;
    }
    if (!item || !unitRow) return fail("Item tidak ditemukan.");
    if (!item.active) return fail(`Item ${item.code} nonaktif.`);
    if (item.type !== "GOODS") return fail(`Item ${item.code} bukan barang, tidak memiliki stok.`);
    let serials: string[];
    try {
      const typed = String(form.get("serials") ?? "").split(/[\s,;]+/);
      serials = readSerials(typed.filter(Boolean), `Item ${item.code}`);
    } catch (e) {
      if (e instanceof StockError) return fail(e.message);
      throw e;
    }
    const need = new D(qtyText).mul(unitRow.conversion);
    if (!item.useSerial && serials.length > 0) return fail(`Item ${item.code} tidak memakai nomor seri.`);
    if (item.useSerial && !need.isInteger())
      return fail(`Item ${item.code} memakai nomor seri, jumlahnya harus bulat dalam satuan dasar.`);
    if (item.useSerial && !need.eq(serials.length))
      return fail(`Item ${item.code}: perlu ${need} nomor seri, baru diisi ${serials.length}.`);
    if (doc.lines.some((l) => l.itemId === item.id))
      return fail(`Item ${item.code} sudah ada di dokumen ini; hapus barisnya dulu bila ingin mengganti.`);

    await prisma.stockDocumentLine.create({
      data: {
        stockDocumentId: doc.id,
        itemId: item.id,
        itemUnitId: unitRow.id,
        conversion: unitRow.conversion,
        qty: new D(qtyText),
        cost: costText ? new D(costText) : unitRow.cost,
        serialNos: serials,
      },
    });
    revalidatePath(`/saldo-awal/${doc.id}`);
    return { ok: true, message: `Baris ${item.code} ditambahkan.` };
  }

  // ---------- hapus baris ----------
  if (intent === "removeLine") {
    if (doc.status !== "DRAFT") return fail("Hanya dokumen draf yang bisa diubah.");
    const lineId = idOrNull(form.get("lineId"));
    const line = doc.lines.find((l) => l.id === lineId);
    if (!line) return fail("Baris tidak ditemukan.");
    await prisma.stockDocumentLine.delete({ where: { id: line.id } });
    revalidatePath(`/saldo-awal/${doc.id}`);
    return { ok: true, message: "Baris dihapus." };
  }

  // ---------- hapus draf ----------
  if (intent === "delete") {
    if (doc.status !== "DRAFT") return fail("Dokumen yang sudah diposting tidak bisa dihapus; batalkan (void).");
    await prisma.$transaction([
      prisma.stockDocumentLine.deleteMany({ where: { stockDocumentId: doc.id } }),
      prisma.stockDocument.delete({ where: { id: doc.id } }),
    ]);
    revalidatePath("/saldo-awal");
    redirect("/saldo-awal");
  }

  // ---------- posting ----------
  if (intent === "post") {
    if (doc.status !== "DRAFT") return fail("Dokumen ini sudah diposting atau dibatalkan.");
    if (!doc.toWarehouseId) return fail("Gudang belum diisi.");
    if (doc.lines.length === 0) return fail("Dokumen belum punya baris.");
    const warehouseId = doc.toWarehouseId;

    const lines: StockInLine[] = [];
    for (const l of doc.lines) {
      const conversion = new D(l.conversion);
      const baseQty = new D(l.qty).mul(conversion);
      if (!baseQty.eq(baseQty.toDecimalPlaces(4)))
        return fail(`Item ${l.item.code}: jumlah dalam satuan dasar harus maksimal 4 desimal.`);
      lines.push({
        itemId: l.itemId,
        warehouseId,
        qty: baseQty,
        unitCost: new D(l.cost).div(conversion).toDecimalPlaces(6, D.ROUND_HALF_UP),
        stockLineId: l.id,
        serials: l.serialNos,
      });
    }

    try {
      await prisma.$transaction(async (tx) => {
        await advisoryLock(tx, `stockdoc:${doc.id}`);
        const fresh = await tx.stockDocument.findUnique({ where: { id: doc.id }, select: { status: true } });
        if (fresh?.status !== "DRAFT") throw new StockError("Dokumen ini sudah diposting atau dibatalkan.");

        const r = await postStockIn(tx, { branch: cab, refType: "OPENING", refNo: doc.number, date: doc.date, lines });
        if (!r.alreadyPosted) {
          const acc = await itemAccounts(
            tx,
            branch.id,
            lines.map((l) => l.itemId),
          );
          const { SA_HPP } = await mappedAccounts(tx, branch.id, ["SA_HPP"] as const);
          const journalLines = r.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, debit: d.value }));
          await postJournal(tx, {
            branch: cab,
            date: doc.date,
            refType: "OPENING",
            refNo: doc.number,
            note: `Saldo awal item ${doc.number}`,
            lines: [...journalLines, { accountId: SA_HPP, credit: r.totalValue }],
          });
        }
        await tx.stockDocument.update({ where: { id: doc.id }, data: { status: "POSTED" } });
      }, TX);
    } catch (e) {
      if (e instanceof StockError || e instanceof JournalError) return fail(e.message);
      throw e;
    }
    revalidatePath("/saldo-awal");
    revalidatePath(`/saldo-awal/${doc.id}`);
    redirect(`/saldo-awal/${doc.id}`);
  }

  // ---------- batalkan (void) ----------
  if (intent === "void") {
    if (doc.status !== "POSTED") return fail("Hanya dokumen yang sudah diposting yang bisa dibatalkan.");
    try {
      await prisma.$transaction(async (tx) => {
        await advisoryLock(tx, `stockdoc:${doc.id}`);
        const fresh = await tx.stockDocument.findUnique({ where: { id: doc.id }, select: { status: true } });
        if (fresh?.status !== "POSTED") throw new StockError("Dokumen ini sudah dibatalkan.");
        await assertVoidable(tx, cab, doc.date);
        const now = new Date();
        await voidStock(tx, { branch: cab, refType: "OPENING", refNo: doc.number, date: now });
        await reverseJournal(tx, { branch: cab, date: now, refType: "OPENING", refNo: doc.number });
        await tx.stockDocument.update({
          where: { id: doc.id },
          data: { status: "VOID", voidedAt: now, voidedById: user.id },
        });
      }, TX);
    } catch (e) {
      if (e instanceof StockError || e instanceof JournalError) return fail(e.message);
      throw e;
    }
    revalidatePath("/saldo-awal");
    revalidatePath(`/saldo-awal/${doc.id}`);
    redirect(`/saldo-awal/${doc.id}`);
  }

  return fail("Perintah tidak dikenal.");
}
