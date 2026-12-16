"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { ItemError } from "@/lib/catalog/item-create";
import { savePrices, type PriceChange } from "@/lib/catalog/price-sheet";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

/** Isian "p:<baris>" = harga baru, "o:<baris>" = harga saat halaman dibuka. Hanya yang berbeda yang disimpan. */
export async function submit(_prev: Result, form: FormData): Promise<Result> {
  await requirePermission("item.update");
  const changes: PriceChange[] = [];
  for (const [name, value] of form) {
    if (!name.startsWith("p:")) continue;
    const key = name.slice(2);
    const price = String(value).trim();
    const old = String(form.get(`o:${key}`) ?? "");
    if (price !== old) changes.push({ key, old, price });
  }
  if (changes.length === 0) return { ok: false, message: "Belum ada harga yang diubah." };
  if (changes.length > 2000) return { ok: false, message: "Terlalu banyak baris sekali simpan." };
  try {
    const saved = await prisma.$transaction((tx) => savePrices(tx, changes), { timeout: 30_000 });
    revalidatePath("/item/harga-massal");
    return { ok: true, message: `${saved} harga disimpan.` };
  } catch (e) {
    if (e instanceof ItemError) return { ok: false, message: `${e.message} Tidak ada harga yang disimpan.` };
    throw e;
  }
}
