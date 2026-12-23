import type { Result } from "@/components/action-form";
import type { Prisma } from "@/generated/prisma/client";
import { apiContext } from "@/lib/core/auth";
import { runLimited } from "@/lib/core/limit-scope";
import { JournalError } from "@/lib/accounting/journal";
import { prisma } from "@/lib/core/prisma";
import {
  parseMoneyInput,
  PurchaseError,
  type MoneyInput,
  type MoneyMethod,
  type PurchaseCtx,
} from "@/lib/purchase/purchase";
import { StockError } from "@/lib/stock/stock";
import { readPrice } from "./input";

type Tx = Prisma.TransactionClient;
type Done<T> = ({ ok: true } & T) | { ok: false; message: string };

/** Periksa hak, jalankan dalam satu transaksi database, dan ubah penolakan aturan menjadi pesan. */
export async function runPurchase<T extends object>(
  permission: string,
  fn: (tx: Tx, ctx: PurchaseCtx) => Promise<T>,
): Promise<Done<T>> {
  const auth = await apiContext(permission);
  if (!auth) return { ok: false, message: "Sesi berakhir atau Anda tidak berhak. Muat ulang halaman." };
  const { user, branch } = auth;
  try {
    const ctx = { branch: { id: branch.id, code: branch.code, timezone: branch.timezone }, userId: user.id };
    const r = await runLimited(user.role, permission, () =>
      prisma.$transaction((tx) => fn(tx, ctx), { timeout: 30_000, maxWait: 10_000 }),
    );
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof PurchaseError || e instanceof StockError || e instanceof JournalError)
      return { ok: false, message: e.message };
    throw e;
  }
}

export function readId(v: unknown): number {
  const id = typeof v === "number" ? v : Number(v || 0);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new PurchaseError("Dokumen tidak valid.");
  return id;
}

/** Isian uang dari <MoneyFields>. cashAccount = layar pembelian yang boleh memilih akun kas untuk tunai. */
export function formMoney(
  form: FormData,
  allowed?: readonly MoneyMethod[],
  opts: { cashAccount?: boolean } = {},
): MoneyInput {
  return parseMoneyInput(
    {
      method: form.get("method"),
      bankId: Number(form.get("bankId") || 0),
      reference: form.get("reference"),
      amount: readPrice(String(form.get("amount") ?? "")) ?? "",
      cashAccountId: Number(form.get("cashAccountId") || 0),
    },
    allowed,
    opts,
  );
}

export const toResult = (r: Done<{ message: string }>): Result => ({ ok: r.ok, message: r.message });
