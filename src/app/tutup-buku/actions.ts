"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { closeMonth, closeYear, isYearEnd, reopenPeriod } from "@/lib/accounting/closing";
import { runFinance } from "../keuangan/run";
import { toResult } from "../pembelian/run";
import { rp } from "../kasir/shift/summary";
import { bulan } from "./period";

// menutup periode menghitung saldo stok semua cabang, jadi diberi waktu lebih lama dari transaksi biasa
const TIMEOUT = 120_000;
const refresh = () => revalidatePath("/", "layout");

export async function tutupPeriode(_prev: Result, form: FormData): Promise<Result> {
  const period = String(form.get("period") ?? "");
  const res = await runFinance(
    "tutupbuku.create",
    async (tx, ctx) => {
      if (!isYearEnd(period)) {
        await closeMonth(tx, ctx.userId, period);
        return { message: `${bulan(period)} ditutup.` };
      }
      const moved = await closeYear(tx, ctx.userId, Number(period.slice(0, 4)));
      return {
        message: `Tahun ${period.slice(0, 4)} ditutup. ${moved.length ? `Dipindahkan ke laba ditahan: ${moved.map((m) => `${m.branch} ${rp(m.profit)}`).join(", ")}.` : "Tidak ada laba rugi yang dipindahkan."}`,
      };
    },
    TIMEOUT,
  );
  if (res.ok) refresh();
  return toResult(res);
}

export async function bukaPeriode(_prev: Result, form: FormData): Promise<Result> {
  const period = String(form.get("period") ?? "");
  const res = await runFinance(
    "tutupbuku.delete",
    async (tx, ctx) => {
      await reopenPeriod(tx, ctx.userId, period);
      return { message: `${bulan(period)} dibuka lagi.` };
    },
    TIMEOUT,
  );
  if (res.ok) refresh();
  return toResult(res);
}
