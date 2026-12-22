// Kelompok akun seperti Daftar Rekening Perkiraan iPOS: nomor kelompok menjadi awalan kode akun (1-1110 dan seterusnya).
export const ACCOUNT_TYPES = [
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "REVENUE",
  "COGS",
  "EXPENSE",
  "OTHER_INCOME",
  "OTHER_EXPENSE",
] as const;
export type AccountTypeValue = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABEL: Record<AccountTypeValue, string> = {
  ASSET: "Aktiva",
  LIABILITY: "Kewajiban",
  EQUITY: "Modal",
  REVENUE: "Pendapatan",
  COGS: "HPP",
  EXPENSE: "Biaya",
  OTHER_INCOME: "Pendapatan Lain",
  OTHER_EXPENSE: "Biaya Lain",
};

/** Nomor kelompok iPOS: 1 Aktiva sampai 8 Biaya Lain. */
export const ACCOUNT_GROUP_NO: Record<AccountTypeValue, number> = {
  ASSET: 1,
  LIABILITY: 2,
  EQUITY: 3,
  REVENUE: 4,
  COGS: 5,
  EXPENSE: 6,
  OTHER_INCOME: 7,
  OTHER_EXPENSE: 8,
};

/** Akun laba rugi: ditutup ke laba ditahan di akhir tahun. */
export const PROFIT_TYPES = ["REVENUE", "COGS", "EXPENSE", "OTHER_INCOME", "OTHER_EXPENSE"] as const;
/** Akun bersaldo normal debit. */
export const DEBIT_TYPES = ["ASSET", "COGS", "EXPENSE", "OTHER_EXPENSE"] as const;
