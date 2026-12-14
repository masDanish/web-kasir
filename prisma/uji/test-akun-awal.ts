// Uji akun awal (Modul 13): kuncinya ada, tidak ganda, dan cukup untuk semua kunci yang dipakai kode. Murni, tanpa database.
//   npx tsx prisma/uji/test-akun-awal.ts
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ACCOUNT_KEYS } from "../../src/lib/accounting/account-keys";
import { STARTER_ACCOUNTS } from "../../src/lib/accounting/starter-accounts";

let gagal = 0;
function cek(nama: string, salah: string[]) {
  if (salah.length) gagal++;
  console.log(salah.length ? `GAGAL ${nama}: ${salah.join(", ")}` : `OK    ${nama}`);
}
const ganda = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
const kunci = STARTER_ACCOUNTS.flatMap((a) => a.keys);
const dikenal = ACCOUNT_KEYS.map((k) => k.key);

cek("kode akun tidak ganda", ganda(STARTER_ACCOUNTS.map((a) => a.code)));
cek("kunci tidak ganda", ganda(kunci));
cek(
  "kunci dikenal Setting Perkiraan",
  kunci.filter((k) => !dikenal.includes(k)),
);

// kunci yang disebut kode di luar daftarnya sendiri adalah kunci yang bisa diminta saat posting
const kode = (readdirSync("src", { recursive: true }) as string[])
  .filter((f) => /\.tsx?$/.test(f) && !/generated|account-keys|starter-accounts/.test(f))
  .map((f) => readFileSync(path.join("src", f), "utf8"))
  .join("\n");
const dipakai = dikenal.filter((k) => new RegExp(`\\b${k}\\b`).test(kode));
cek(
  `semua kunci yang dipakai kode terisi (${dipakai.length} kunci)`,
  dipakai.filter((k) => !kunci.includes(k)),
);
const akun = (k: string) => STARTER_ACCOUNTS.find((a) => a.keys.includes(k))?.code;
cek("akun retur sama dengan akun fakturnya", [
  ...(akun("BELI_KREDIT") === akun("RB_KREDIT") ? [] : ["hutang"]),
  ...(akun("JUAL_KREDIT") === akun("RJ_KREDIT") ? [] : ["piutang"]),
]);
console.log(gagal ? `${gagal} pemeriksaan gagal.` : "Semua lulus.");
process.exitCode = gagal ? 1 : 0;
