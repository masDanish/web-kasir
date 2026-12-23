// Daftar Rekening Perkiraan seperti iPOS: Tipe Perkiraan Header/Detail, Kelompok, Posisi dibawah, Kode Perkiraan
// berawalan nomor kelompok, Nama, Kas / Bank. Dipakai aksi layar dan skrip uji.
import type { Prisma } from "../../generated/prisma/client";
import { checkCode } from "../core/party";
import { ACCOUNT_GROUP_NO, ACCOUNT_TYPES, ACCOUNT_TYPE_LABEL, type AccountTypeValue } from "./account-types";

type Db = Prisma.TransactionClient;
export class AccountError extends Error {}

export type AccountInput = {
  id: number | null;
  header: boolean; // Header = perkiraan tidak dapat diposting
  type: string; // Kelompok
  parentId: number | null; // Posisi dibawah
  codeRest: string; // bagian kode sesudah nomor kelompok, hanya untuk akun baru
  name: string;
  isCashBank: boolean;
};

/** Kode akun baru seperti iPOS: nomor kelompok, minus, lalu kode yang diketik (1-1110). */
export const accountCode = (type: AccountTypeValue, rest: string) => `${ACCOUNT_GROUP_NO[type]}-${rest.trim()}`;

/** Berapa kali akun dipakai di jurnal, kas, bank, e-money, setting perkiraan, dan dokumen. */
export async function accountUsage(db: Db, id: number) {
  const counts = await Promise.all([
    db.journalLine.count({ where: { accountId: id } }),
    db.cashTransaction.count({ where: { accountId: id } }),
    db.cashTransactionLine.count({ where: { accountId: id } }),
    db.bank.count({ where: { OR: [{ debitAccountId: id }, { creditAccountId: id }] } }),
    db.eMoneyProduct.count({ where: { accountId: id } }),
    db.accountMapping.count({ where: { accountId: id } }),
    db.stockDocument.count({ where: { counterAccountId: id } }),
    db.document.count({
      where: {
        OR: [{ otherCostFromId: id }, { otherCostAccountId: id }, { taxAccountId: id }, { discountAccountId: id }],
      },
    }),
    db.payment.count({ where: { cashAccountId: id } }),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}

export async function saveAccount(db: Db, input: AccountInput): Promise<{ id: number; code: string }> {
  const name = input.name.trim();
  if (!name) throw new AccountError("Nama wajib diisi.");
  if (name.length > 100) throw new AccountError("Nama maksimal 100 karakter.");
  const type = ACCOUNT_TYPES.find((t) => t === input.type);
  if (!type) throw new AccountError("Pilih kelompok perkiraan.");
  if (input.header && input.isCashBank) throw new AccountError("Perkiraan header tidak bisa ditandai kas / bank.");
  const current = input.id ? await db.account.findUnique({ where: { id: input.id } }) : null;
  if (input.id && !current) throw new AccountError("Data tidak ditemukan.");
  const id = current?.id ?? 0;

  const parentId = input.parentId;
  if (parentId !== null && parentId !== current?.parentId) {
    if (parentId === id) throw new AccountError("Perkiraan tidak boleh berada di bawah dirinya sendiri.");
    const parent = await db.account.findUnique({ where: { id: parentId } });
    if (!parent) throw new AccountError("Posisi dibawah tidak ditemukan.");
    if (!parent.isGroup) throw new AccountError("Posisi dibawah harus perkiraan header.");
    if (!parent.active) throw new AccountError("Perkiraan header yang dipilih nonaktif.");
    if (parent.type !== type)
      throw new AccountError(`Posisi dibawah harus perkiraan kelompok ${ACCOUNT_TYPE_LABEL[type]}.`);
    // telusuri ke atas: bila bertemu akun ini sendiri, berarti membentuk siklus
    if (id) {
      let cursor: number | null = parentId;
      const seen = new Set<number>();
      while (cursor !== null && !seen.has(cursor)) {
        if (cursor === id) throw new AccountError("Posisi dibawah adalah turunan perkiraan ini.");
        seen.add(cursor);
        const up: { parentId: number | null } | null = await db.account.findUnique({
          where: { id: cursor },
          select: { parentId: true },
        });
        cursor = up?.parentId ?? null;
      }
    }
  }

  if (current) {
    if (current.isGroup && !input.header) {
      const children = await db.account.count({ where: { parentId: id } });
      if (children > 0)
        throw new AccountError(`Perkiraan ini punya ${children} perkiraan di bawahnya, harus tetap header.`);
    }
    if (!current.isGroup && input.header && (await accountUsage(db, id)) > 0)
      throw new AccountError("Perkiraan ini sudah dipakai, tidak bisa dijadikan header.");
    if (current.type !== type) {
      const children = await db.account.count({ where: { parentId: id } });
      if (children > 0)
        throw new AccountError("Kelompok perkiraan yang punya perkiraan di bawahnya tidak bisa diganti.");
    }
  }

  const data = { name, type, parentId, isGroup: input.header, isCashBank: input.isCashBank };
  if (current) {
    await db.account.update({ where: { id }, data }); // kode tidak diubah
    return { id, code: current.code };
  }
  const rest = input.codeRest.trim();
  if (!rest) throw new AccountError("Kode perkiraan wajib diisi.");
  const code = accountCode(type, rest);
  const bad = checkCode(code);
  if (bad) throw new AccountError(bad.replace("Kode 1 sampai 20", "Kode perkiraan lengkap 1 sampai 20"));
  const dup = await db.account.findFirst({ where: { code: { equals: code, mode: "insensitive" } } });
  if (dup) throw new AccountError(`Kode "${code}" sudah dipakai.`);
  const created = await db.account.create({ data: { code, ...data } });
  return { id: created.id, code };
}

export type TreeRow = {
  id: number;
  code: string;
  name: string;
  type: AccountTypeValue;
  isGroup: boolean;
  isCashBank: boolean;
  active: boolean;
  depth: number;
};

/** Susunan pohon seperti iPOS: header lalu perkiraan di bawahnya, urut kode. Induk beda kelompok dianggap akar. */
export function accountTree<
  T extends {
    id: number;
    code: string;
    name: string;
    type: AccountTypeValue;
    parentId: number | null;
    isGroup: boolean;
    isCashBank: boolean;
    active: boolean;
  },
>(rows: T[]): TreeRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const kids = new Map<number | null, T[]>();
  for (const r of rows) {
    const parent = r.parentId !== null && byId.get(r.parentId)?.type === r.type ? r.parentId : null;
    kids.set(parent, [...(kids.get(parent) ?? []), r]);
  }
  const out: TreeRow[] = [];
  const seen = new Set<number>();
  const walk = (parent: number | null, depth: number) => {
    for (const r of (kids.get(parent) ?? []).sort((a, b) => a.code.localeCompare(b.code, "id", { numeric: true }))) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({ ...r, depth });
      walk(r.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
