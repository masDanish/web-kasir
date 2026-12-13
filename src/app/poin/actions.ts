"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { adjustPoints, parsePointRule, PointError, readPoints, savePointRule } from "@/lib/points/points";
import { parseRedeem, postRedeem, saveReward, voidRedeem } from "@/lib/points/redeem";
import { readClientKey } from "@/lib/pos/pos-sale";
import { readVoidReason } from "@/lib/purchase/purchase";
import type { SaveResult } from "../pembelian/editor";
import { readId, toResult } from "../pembelian/run";
import { runStock } from "../persediaan/run";

const refresh = () => revalidatePath("/poin", "layout");

export async function simpanAturan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("poin.update", async (tx) => {
    await savePointRule(tx, parsePointRule(Object.fromEntries(form)));
    return { message: "Aturan poin tersimpan. Berlaku untuk transaksi berikutnya." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function simpanHadiah(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("poin.update", async (tx) => {
    const points = readPoints(form.get("points"));
    const r = await saveReward(tx, { itemUnitId: Number(form.get("itemUnitId")) || 0, points });
    return { message: `Hadiah ${r.name} tersimpan: ${points.toLocaleString("id-ID")} poin.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Nyalakan, matikan, atau hapus hadiah. Penukaran yang sudah terjadi tidak terpengaruh. */
export async function ubahHadiah(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("poin.update", async (tx) => {
    const where = { id: readId(form.get("id")) };
    const reward = await tx.pointReward.findUnique({ where });
    if (!reward) throw new PointError("Hadiah tidak ditemukan.");
    if (form.get("intent") === "delete") {
      await tx.pointReward.delete({ where });
      return { message: "Hadiah dihapus." };
    }
    await tx.pointReward.update({ where, data: { active: !reward.active } });
    return { message: reward.active ? "Hadiah dinonaktifkan." : "Hadiah diaktifkan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function koreksiPoin(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("poin.create", async (tx, ctx) => {
    const points = readPoints(form.get("points"));
    const { balance } = await adjustPoints(tx, ctx, {
      clientKey: readClientKey(form.get("clientKey")),
      customerId: readId(form.get("id")),
      points: form.get("direction") === "minus" ? -points : points,
      note: String(form.get("note") ?? "").trim(),
    });
    return { message: `Koreksi tersimpan. Saldo sekarang ${balance.toLocaleString("id-ID")} poin.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Tukar poin dan pembatalannya mengubah stok dan jurnal, jadi semua halaman dibaca ulang. */
export async function simpanTukar(raw: unknown): Promise<SaveResult> {
  const res = await runStock("tukarpoin.create", async (tx, ctx) => {
    const r = await postRedeem(tx, ctx, parseRedeem(raw));
    return { id: r.id, message: `Tukar poin ${r.number} tersimpan: ${r.points.toLocaleString("id-ID")} poin.` };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function batalTukar(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("tukarpoin.delete", async (tx, ctx) => {
    await voidRedeem(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Penukaran dibatalkan. Barang dan poin kembali." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return toResult(res);
}
