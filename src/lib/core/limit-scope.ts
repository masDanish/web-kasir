// Batasan role yang sedang berlaku selama satu aksi server. Diisi runPurchase, runSales, runStock, runFinance, dan aksi
// kasir; dibaca mesin dokumen lewat isLimited. Di luar aksi (skrip, uji, halaman) tidak ada batasan.
import { AsyncLocalStorage } from "node:async_hooks";
import { dateLimit, limitedBy, type RoleRights } from "./limits";

type Scope = { role: RoleRights; menu: string } | null;
const scope = new AsyncLocalStorage<Scope>();

/** Jalankan fn dengan batasan role ini. Menunya diambil dari hak yang diperiksa, misalnya "pembelian.create". */
export const runLimited = <T>(role: RoleRights, permission: string, fn: () => Promise<T>): Promise<T> =>
  scope.run({ role, menu: permission.split(".")[0] }, fn);

/** Untuk menyalin isi dokumen yang sudah pernah disetujui, misalnya "Batalkan dan ubah". */
export const withoutLimits = <T>(fn: () => Promise<T>): Promise<T> => scope.run(null, fn);

export const isLimited = (key: string): boolean => {
  const s = scope.getStore();
  return !!s && limitedBy(s.role, key);
};
/** Tanggal dokumen menu yang sedang dijalankan dikunci ke hari ini. */
export const dateLocked = (): boolean => {
  const s = scope.getStore();
  return !!s && limitedBy(s.role, dateLimit(s.menu));
};
