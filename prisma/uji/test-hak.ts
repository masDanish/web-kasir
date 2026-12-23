// Uji statis hak akses (Modul 13): setiap halaman, API, dan aksi server punya pemeriksaan, dan nama haknya benar.
// Murni membaca kode, tanpa database.   npx tsx prisma/uji/test-hak.ts
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NAVIGATION } from "../../src/components/navigation";
import { ALL, MENUS } from "../../src/lib/core/permissions";

let gagal = 0;
function cek(nama: string, salah: string[]) {
  if (salah.length) gagal++;
  console.log(salah.length ? `GAGAL ${nama}:\n  ${salah.join("\n  ")}` : `OK    ${nama}`);
}
const berkas = (readdirSync("src", { recursive: true }) as string[])
  .map((f) => path.join("src", f).replaceAll("\\", "/"))
  .filter((f) => /\.tsx?$/.test(f) && !f.includes("/generated/"));
const isi = new Map(berkas.map((f) => [f, readFileSync(f, "utf8").replaceAll("\r\n", "\n")]));

// 1. nama hak yang ditulis di kode harus ada; hak yang salah nama menolak semua orang selain Admin
const salahNama: string[] = [];
for (const [f, teks] of isi)
  for (const m of teks.matchAll(/["'`]([\w-]+)\.(view|create|update|delete)["'`]/g))
    if (!ALL.includes(`${m[1]}.${m[2]}`)) salahNama.push(`${f}: ${m[0]}`);
cek("nama hak di kode ada di permissions.ts", salahNama);
cek(
  "hak di menu samping ada di permissions.ts",
  NAVIGATION.flatMap((g) => g.links).flatMap((l) =>
    l.permission && !ALL.includes(l.permission) ? [`${l.label}: ${l.permission}`] : [],
  ),
);
const semua = [...isi]
  .filter(([f]) => !f.endsWith("/permissions.ts"))
  .map(([, t]) => t)
  .join("\n");
cek(
  "setiap hak dipakai kode",
  MENUS.filter((m) => !new RegExp(`["'\`]${m}(\\.|["'\`])`).test(semua) && !/^saldo(hutang|piutang)$/.test(m)),
);

// 2. aksi server: tiap fungsi yang diekspor bisa dipanggil siapa saja lewat internet, jadi harus memeriksa hak sendiri
const GERBANG =
  /\b(requirePermission|requireAdmin|apiContext|dangerous|runPurchase|runSales|runStock|runFinance|runSimple)(<[^(]*>)?\(/;
const TANPA_HAK: Record<string, RegExp> = {
  "src/app/login/actions.ts:login": /verifyPassword\(/,
  "src/app/login/actions.ts:logout": /destroySession\(/,
  "src/app/akun/actions.ts:changePassword": /requireSession\(/,
  "src/app/pilih-cabang/actions.ts:selectBranch": /requireSession\(/,
};
const aksi: string[] = [];
let jumlahAksi = 0;
for (const [f, teks] of isi) {
  if (!/^\s*["']use server["']/m.test(teks)) continue;
  for (const potong of teks.split(/^export async function /m).slice(1)) {
    jumlahAksi++;
    const nama = `${f}:${potong.match(/^\w+/)![0]}`;
    if (!(TANPA_HAK[nama] ?? GERBANG).test(potong)) aksi.push(nama);
  }
}
cek(`aksi server memeriksa hak (${jumlahAksi} fungsi)`, aksi);

// 3. route API: gerbangnya langsung atau lewat context.ts di folder atasnya
const API = /\b(apiContext|requirePermission|requireAdmin|purchaseContext|salesContext|stockContext)\(/;
const GAMBAR = [
  "src/app/api/tampilan/background/route.ts",
  "src/app/api/perusahaan/logo/route.ts",
  "src/app/item/[id]/foto/file/route.ts",
]; // cukup sudah login
const route = berkas.filter((f) => f.endsWith("/route.ts"));
cek(
  `route API memeriksa hak (${route.length} berkas)`,
  route.filter((f) => !(GAMBAR.includes(f) ? /getSession\(/ : API).test(isi.get(f)!)),
);

// 4. halaman: gerbangnya di berkas itu sendiri atau di komponen yang langsung dipakainya
const UMUM = ["src/app/login/page.tsx", "src/app/ditolak/page.tsx"];
const ada = (f: string) => [f, `${f}.ts`, `${f}.tsx`].find((x) => isi.has(x));
const impor = (f: string) =>
  [...isi.get(f)!.matchAll(/from "((?:@|\.)[^"]+)"/g)].flatMap(([, s]) => {
    const t = ada(s.startsWith("@/") ? `src/${s.slice(2)}` : path.posix.join(path.posix.dirname(f), s));
    // kerangka halaman hanya memeriksa cabang, bukan hak menu
    return t && !t.endsWith("/app-shell.tsx") && !t.endsWith("/auth.ts") ? [t] : [];
  });
const GERBANG_HALAMAN = /\b(requirePermission|requireAdmin|requireBranch|requireSession)\(/;
const halaman = berkas.filter((f) => f.endsWith("/page.tsx"));
cek(
  `halaman memeriksa hak (${halaman.length} berkas)`,
  halaman.filter((f) => !UMUM.includes(f) && ![f, ...impor(f)].some((x) => GERBANG_HALAMAN.test(isi.get(x)!))),
);

// 5. isian bernama sama dengan fungsi formulir menutupi fungsinya; React memanggil form.reset() sesudah aksi selesai
cek(
  "tidak ada isian yang menutupi fungsi formulir",
  [...isi].flatMap(([f, t]) =>
    [...t.matchAll(/name="(reset|submit|requestSubmit|elements)"/g)].map((m) => `${f}: ${m[0]}`),
  ),
);

// 6. fungsi biasa dari berkas "use client" tidak bisa dipanggil di server; galatnya baru muncul saat halaman dibuka
const klien = (f: string) => /^\s*["']use client["']/.test(isi.get(f)!);
cek(
  "halaman server tidak memakai fungsi dari berkas browser",
  [...isi].flatMap(([f, t]) =>
    klien(f)
      ? []
      : [...t.matchAll(/^import \{([^}]*)\} from "((?:@|\.)[^"]+)"/gm)].flatMap(([, nama, dari]) => {
          const asal = ada(
            dari.startsWith("@/") ? `src/${dari.slice(2)}` : path.posix.join(path.posix.dirname(f), dari),
          );
          if (!asal || !klien(asal)) return [];
          return nama
            .split(",")
            .map((n) => n.trim())
            .filter((n) => /^[a-z]/.test(n) && !n.startsWith("type "))
            .map((n) => `${f}: ${n} dari ${asal}`);
        }),
  ),
);

console.log(gagal ? `${gagal} pemeriksaan gagal.` : "Semua lulus.");
process.exitCode = gagal ? 1 : 0;
