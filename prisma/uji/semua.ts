// Jalankan semua skrip uji berurutan dan tampilkan ringkasannya.
//   npm run uji                 semua skrip
//   npm run uji -- kas jurnal   hanya test-kas dan test-jurnal
// test-cari tidak ikut karena perlu mengisi 20.000 item lebih dulu.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const picked = process.argv.slice(2);
const names = readdirSync(__dirname)
  .filter((f) => f.startsWith("test-") && f !== "test-cari.ts")
  .map((f) => f.slice(5, -3))
  .filter((n) => picked.length === 0 || picked.includes(n));

const failed: string[] = [];
for (const name of names) {
  const run = spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", `prisma/uji/test-${name}.ts`], {
    encoding: "utf8",
  });
  const output = `${run.stdout}${run.stderr}`;
  const ok = run.status === 0 && !/^GAGAL/m.test(output);
  console.log(`${ok ? "LULUS" : "GAGAL"}  ${name}`);
  if (!ok) {
    failed.push(name);
    console.log(output.trim().split("\n").slice(-15).join("\n"));
  }
}

console.log(
  failed.length
    ? `${failed.length} dari ${names.length} gagal: ${failed.join(", ")}`
    : `Semua ${names.length} skrip uji lulus.`,
);
process.exitCode = failed.length || names.length === 0 ? 1 : 0;
