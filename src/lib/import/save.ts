// Menyimpan hasil import. Semuanya dalam satu transaksi: satu baris gagal berarti tidak ada yang tersimpan.
import { Prisma } from "../../generated/prisma/client";
import { advisoryLock } from "../core/lock";
import { PARTY_LIMITS } from "../core/party";
import type { XSheet } from "../xlsx/read";
import type { Kind, Mapping, Mode, Source } from "./fields";
import { ImportError, planImport, type ItemPlan, type PartyPlan, type Plan } from "./plan";

type Tx = Prisma.TransactionClient;
const D = Prisma.Decimal;
const low = (s: string) => s.toLowerCase();
const PARTY_KEYS = Object.keys(PARTY_LIMITS);

export type ImportInput = {
  clientKey: string;
  kind: Kind;
  source: Source;
  mode: Mode;
  fileName: string;
  sheet: XSheet;
  mapping: Mapping;
  userId: number;
};
export type Saved = { created: number; updated: number; skipped: number };

export async function saveImport(tx: Tx, input: ImportInput): Promise<Saved> {
  const { clientKey, kind, mode } = input;
  // satu import pada satu waktu, supaya dua berkas tidak membuat satuan atau kode yang sama bersamaan
  await advisoryLock(tx, "import");
  const twin = await tx.importBatch.findUnique({ where: { clientKey } });
  if (twin) return { created: twin.created, updated: twin.updated, skipped: twin.skipped };

  const plan = await planImport(tx, kind, input.sheet, input.mapping, mode);
  if (plan.errors.length > 0)
    throw new ImportError(`Ada ${plan.errors.length} kesalahan, tidak ada yang disimpan. Periksa ulang berkasnya.`);
  if (plan.created + plan.updated === 0)
    throw new ImportError("Tidak ada yang disimpan: semua kode sudah ada dan dipilih untuk dilewati.");

  if (kind === "item") await saveItems(tx, plan);
  else await saveParties(tx, kind, plan.parties);
  const { created, updated, skipped } = plan;
  await tx.importBatch.create({
    data: {
      clientKey,
      kind,
      source: input.source,
      fileName: input.fileName.slice(0, 200),
      created,
      updated,
      skipped,
      userId: input.userId,
    },
  });
  return { created, updated, skipped };
}

async function saveParties(tx: Tx, kind: "supplier" | "pelanggan", rows: PartyPlan[]) {
  // sel kosong berarti "tidak diubah", jadi hanya isian yang ada yang dikirim
  const common = ({ v }: PartyPlan) => ({
    ...Object.fromEntries(PARTY_KEYS.flatMap((k) => (v[k] === undefined ? [] : [[k, v[k]]]))),
    ...(v.taxNumber && { taxNumber: v.taxNumber }),
    ...(v.creditDays && { creditDays: Number(v.creditDays) }),
  });
  const customer = (p: PartyPlan) => ({
    ...common(p),
    ...(p.v.creditLimit && { creditLimit: p.v.creditLimit }),
    ...(p.v.nik && { nik: p.v.nik }),
    ...(p.groupId && { groupId: p.groupId }),
    ...(p.regionId && { regionId: p.regionId }),
    ...(p.salespersonId && { salespersonId: p.salespersonId }),
  });
  const fresh = rows.filter((p) => !p.id);
  if (kind === "supplier") {
    await tx.supplier.createMany({ data: fresh.map((p) => ({ ...common(p), code: p.code, name: p.v.name! })) });
    for (const p of rows) if (p.id) await tx.supplier.update({ where: { id: p.id }, data: common(p) });
  } else {
    await tx.customer.createMany({ data: fresh.map((p) => ({ ...customer(p), code: p.code, name: p.v.name! })) });
    for (const p of rows) if (p.id) await tx.customer.update({ where: { id: p.id }, data: customer(p) });
  }
}

async function saveItems(tx: Tx, plan: Plan) {
  await tx.unit.createMany({ data: plan.units.map((name) => ({ name })) });
  await tx.category.createMany({ data: plan.categories.map((name) => ({ name })) });
  await tx.brand.createMany({ data: plan.brands.map((name) => ({ name })) });
  const select = { id: true, name: true };
  const idOf = (rows: { id: number; name: string }[]) => new Map(rows.map((r) => [low(r.name), r.id]));
  const units = idOf(await tx.unit.findMany({ select }));
  const categories = idOf(await tx.category.findMany({ select }));
  const brands = idOf(await tx.brand.findMany({ select }));

  const data = ({ v, supplierId, priceMode }: ItemPlan) => ({
    ...(v.name && { name: v.name }),
    ...(v.costPrice && { costPrice: v.costPrice }),
    ...(v.minStock && { minStock: v.minStock }),
    ...(v.rack && { rack: v.rack }),
    ...(v.discount && { discount: v.discount }),
    ...(v.description && { description: v.description }),
    ...(v.category && { categoryId: categories.get(low(v.category))! }),
    ...(v.brand && { brandId: brands.get(low(v.brand))! }),
    ...(supplierId && { supplierId }),
    ...(priceMode && { priceMode }),
  });
  const made = await tx.item.createManyAndReturn({
    data: plan.items.filter((p) => !p.id).map((p) => ({ ...data(p), code: p.code, name: p.v.name!, type: p.type })),
    select: { id: true, code: true },
  });
  const itemIds = new Map(made.map((r) => [r.code, r.id]));
  const itemId = (p: ItemPlan) => p.id ?? itemIds.get(p.code)!;
  const cost = (p: ItemPlan, conversion: string) =>
    new D(p.costPrice).mul(conversion).toDecimalPlaces(2, D.ROUND_HALF_UP);

  const freshUnits: Prisma.ItemUnitCreateManyInput[] = [];
  for (const p of plan.items) {
    if (p.id) await tx.item.update({ where: { id: p.id }, data: data(p) });
    for (const u of p.units) {
      if (!u.id) {
        freshUnits.push({
          itemId: itemId(p),
          unitId: units.get(low(u.unit))!,
          conversion: u.conversion,
          barcode: u.barcode ?? null,
          cost: cost(p, u.conversion),
        });
        continue;
      }
      const change = {
        ...(u.barcode && { barcode: u.barcode }),
        ...(p.v.costPrice && { cost: cost(p, u.conversion) }),
      };
      if (Object.keys(change).length > 0) await tx.itemUnit.update({ where: { id: u.id }, data: change });
    }
  }
  const madeUnits = await tx.itemUnit.createManyAndReturn({
    data: freshUnits,
    select: { id: true, itemId: true, unitId: true },
  });
  const unitIds = new Map(madeUnits.map((r) => [`${r.itemId}:${r.unitId}`, r.id]));

  const freshPrices: Prisma.ItemPriceCreateManyInput[] = [];
  for (const p of plan.items)
    for (const u of p.units)
      for (const { level, price } of u.prices) {
        if (!u.id) {
          const itemUnitId = unitIds.get(`${itemId(p)}:${units.get(low(u.unit))!}`)!;
          freshPrices.push({ itemUnitId, level, price });
          continue;
        }
        await tx.itemPrice.upsert({
          where: { itemUnitId_level_minQty: { itemUnitId: u.id, level, minQty: 1 } },
          update: { price, markupPercent: null },
          create: { itemUnitId: u.id, level, price },
        });
      }
  await tx.itemPrice.createMany({ data: freshPrices });
}
