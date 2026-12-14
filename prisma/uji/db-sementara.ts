// Pembantu uji: database sementara bernama sendiri di PostgreSQL lokal. Database yang dipakai tidak pernah disentuh.
import "dotenv/config";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";

/** Alamat database lain di server yang sama dengan DATABASE_URL. Namanya wajib berawalan web_kasir_uji_. */
export function alamat(nama: string): string {
  const url = new URL(process.env.DATABASE_URL!);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Hanya untuk PostgreSQL lokal.");
  if (nama !== "postgres" && !/^web_kasir_uji_[a-z]+$/.test(nama)) throw new Error(`Nama tidak boleh: ${nama}`);
  url.pathname = `/${nama}`;
  return url.toString();
}

async function perintah(sql: string) {
  const c = new Client({ connectionString: alamat("postgres") });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}
export const buang = (nama: string) => {
  alamat(nama); // memeriksa namanya
  return perintah(`DROP DATABASE IF EXISTS ${nama} WITH (FORCE)`);
};

/** Buat ulang database kosong, lalu pasang semua migrasi dan data awal seperti pada server baru. */
export async function pasang(nama: string, skrip: string[] = ["prisma/seed.ts"]): Promise<string> {
  const url = alamat(nama);
  await buang(nama);
  await perintah(`CREATE DATABASE ${nama}`);
  const env = { ...process.env, DATABASE_URL: url, SEED_ADMIN_PASSWORD: "uji-admin-123" };
  const jalan = (...args: string[]) =>
    execFileSync(process.execPath, args, { env, stdio: ["ignore", "ignore", "inherit"] });
  jalan(path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy", "--config", "prisma7.config.ts");
  for (const s of skrip) jalan(path.resolve("node_modules/tsx/dist/cli.mjs"), s);
  return url;
}
