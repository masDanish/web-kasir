// Batasan tambahan sebuah role (Role.limits), seperti tab Transaksi dan "Pengaturan dan Lainnya" di Kelompok Akses User iPOS.
// Isinya pembatas, bukan izin: role tanpa batasan bekerja seperti sebelum batasan ini ada.
import { within } from "./permissions";

type RoleRights = { permissions: string[]; limits: string[] };

/** Bukan pembatas, hanya pilihan tampilan, jadi tidak ikut diperiksa saat memberi role. */
export const START_CASHIER = "mulaikasir";

/** Boleh memberi, mengubah, atau menghapus role ini: haknya tidak melebihi pelaku, dan batasan pelaku ikut berlaku di sana. */
export function mayGive(actor: RoleRights, target: RoleRights): boolean {
  if (actor.permissions.includes("*")) return true;
  return (
    within(actor.permissions, target.permissions) &&
    actor.limits.every((l) => l === START_CASHIER || target.limits.includes(l))
  );
}
