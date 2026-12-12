export const MENUS = [
  "user", "role", "perusahaan", "nomor",
  "supplier", "pelanggan", "grup", "wilayah", "sales",
  "satuan", "jenis", "merek", "bank", "emoney", "gudang",
  "akun", "perkiraan",
  "item", "promo",
  "saldoawal", "jurnal",
];
export const ACTIONS = ["view", "create", "update", "delete"];
export const ALL = MENUS.flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));
export function within(mine: string[], target: string[]) {
  return mine.includes("*") || target.every((p) => mine.includes(p));
}