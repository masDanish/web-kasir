// Uji backup, restore, dan pengaturan database (Modul 12).   npx tsx prisma/uji/test-backup.ts
// Semuanya di database sementara "web_kasir_uji_backup" dan folder sementara. Database yang dipakai hanya dibaca
// alamat servernya, tidak pernah ditukar atau diubah.
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync, closeSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { Client } from "pg";
import { STARTER_ACCOUNTS } from "../../src/lib/accounting/starter-accounts";

const DB = "web_kasir_uji_backup";
const dir = mkdtempSync(path.join(tmpdir(), "uji-backup-"));
const url = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Uji ini hanya untuk PostgreSQL lokal.");
url.pathname = `/${DB}`;
process.env.DATABASE_URL = url.toString();
process.env.BACKUP_DIR = dir;
process.env.BACKUP_SECRET = randomBytes(32).toString("hex");

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};

async function main() {
  // diimpor setelah DATABASE_URL diganti, supaya Prisma tidak sempat memakai database asli
  const { prisma } = await import("../../src/lib/core/prisma");
  const B = await import("../../src/lib/backup/backup");
  const D = await import("../../src/lib/backup/databases");
  const R = await import("../../src/lib/backup/restore");
  const P = await import("../../src/lib/backup/pg");
  const tolak = async (nama: string, fn: () => Promise<unknown>, pesan: string) => {
    try {
      await fn();
      cek(nama, "diterima", pesan);
    } catch (e) {
      cek(nama, e instanceof P.BackupError && e.message.includes(pesan) ? pesan : String(e), pesan);
    }
  };
  const hapusSemua = () =>
    P.withClient("postgres", async (c) => {
      const r = await c.query<{ d: string }>("SELECT datname AS d FROM pg_database WHERE starts_with(datname, $1)", [
        DB,
      ]);
      for (const { d } of r.rows) await c.query(`DROP DATABASE ${P.ident(d)} WITH (FORCE)`);
    });
  const jumlahDb = async () => (await D.listDatabases()).length;
  const hitung = () => P.withClient(DB, P.countRows);
  const isiFolder = () => readdirSync(dir).filter((n) => n.endsWith(".part")).length;

  await hapusSemua();
  try {
    await P.withClient("postgres", (c) => c.query(`CREATE DATABASE ${DB}`));
    const cli = path.resolve("node_modules/prisma/build/index.js");
    execFileSync(process.execPath, [cli, "migrate", "deploy", "--config", "prisma7.config.ts"], { stdio: "ignore" });
    const role = await prisma.role.create({ data: { name: "Admin", permissions: ["*"] } });
    const user = await prisma.user.create({
      data: { username: "ujiadmin", passwordHash: "hash-uji", roleId: role.id },
    });
    const branch = await prisma.branch.create({ data: { code: "UJI", name: "Cabang Uji" } });
    await prisma.userBranch.create({ data: { userId: user.id, branchId: branch.id } });
    await prisma.supplier.createMany({
      data: Array.from({ length: 3000 }, (_, i) => ({ code: `S${i}`, name: `Supplier "${i}" 'ü' \\ 商店` })),
    });
    await prisma.appImage.create({ data: { key: "uji", mime: "image/png", data: randomBytes(50_000) } });
    const sesi = (id: string) =>
      prisma.session.create({ data: { id, userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) } });
    await sesi("sesi-1");
    const gambar = async () =>
      Buffer.from((await prisma.appImage.findUniqueOrThrow({ where: { key: "uji" } })).data).toString("base64");
    const gambarAsal = await gambar();

    // 1. backup
    const asal = await hitung();
    let mulai = Date.now();
    const nama = await B.createBackup("ujiadmin", "Uji pertama");
    console.log(`backup: ${Date.now() - mulai} ms`);
    const daftar = await B.listBackups();
    cek(
      "terdaftar",
      [daftar.length, daftar[0].name, daftar[0].head?.note, daftar[0].problem],
      [1, nama, "Uji pertama", null],
    );
    cek("jumlah di keterangan sama dengan database", daftar[0].head?.counts, asal);
    cek("sesi masuk tidak ikut", "Session" in daftar[0].head!.counts, false);
    cek("tidak ada berkas sisa", isiFolder(), 0);

    // 2. berkas yang diubah, rusak, atau palsu
    const file = path.join(dir, nama);
    const isi = readFileSync(file);
    const ubah = (name: string, fn: (b: Buffer) => Buffer) => writeFileSync(path.join(dir, name), fn(Buffer.from(isi)));
    ubah("ubah-kepala.wkb", (b) => Buffer.from(b.toString("latin1").replace("Uji pertama", "Uji PERTAMA"), "latin1"));
    ubah("ubah-isi.wkb", (b) => ((b[b.length - 500] ^= 1), b));
    ubah("potong.wkb", (b) => b.subarray(0, b.length - 1000));
    ubah("sembarang.wkb", () => Buffer.from("halo"));
    await tolak("kepala diubah", () => R.restoreBackup("uji", "ubah-kepala.wkb"), "Tanda tangan berkas tidak cocok");
    await tolak("isi diubah satu bit", () => R.restoreBackup("uji", "ubah-isi.wkb"), "rusak atau terpotong");
    await tolak("terpotong", () => R.restoreBackup("uji", "potong.wkb"), "rusak atau terpotong");
    await tolak("berkas lain", () => R.restoreBackup("uji", "sembarang.wkb"), "bukan berkas backup");
    await tolak(
      "nama menunjuk ke luar folder",
      () => R.restoreBackup("uji", "../package.wkb"),
      "Nama berkas backup tidak valid",
    );
    const rahasia = process.env.BACKUP_SECRET;
    process.env.BACKUP_SECRET = randomBytes(32).toString("hex");
    await tolak("rahasia server lain", () => R.restoreBackup("uji", nama), "Tanda tangan berkas tidak cocok");
    process.env.BACKUP_SECRET = "pendek";
    await tolak("rahasia pendek", () => B.createBackup("uji", ""), "BACKUP_SECRET di .env belum diisi");
    process.env.BACKUP_SECRET = rahasia;
    cek("kegagalan tidak meninggalkan database atau berkas", [await jumlahDb(), isiFolder()], [1, 0]);

    // 3. unggah
    const kirim = (b: Buffer) => B.receiveBackup("uji", Readable.toWeb(Readable.from([b])) as ReadableStream);
    const unggahan = await kirim(isi);
    cek("unggahan sama persis", readFileSync(path.join(dir, unggahan)).equals(isi), true);
    await tolak("unggahan rusak ditolak", () => kirim(isi.subarray(0, isi.length - 1)), "rusak atau terpotong");

    // 4. restore: data kembali persis, perubahan sesudah backup hilang, sesi habis
    await prisma.supplier.deleteMany({ where: { code: { startsWith: "S1" } } });
    await prisma.supplier.create({ data: { code: "BARU", name: "Sesudah backup" } });
    await prisma.appImage.update({ where: { key: "uji" }, data: { data: Buffer.from("x") } });
    const sebelum = await hitung();
    // pengguna lain sedang bekerja: satu transaksi terbuka dan banyak permintaan terus-menerus
    let jalan = true;
    const ramai = Promise.all(
      Array.from({ length: 8 }, async () => {
        while (jalan) await prisma.supplier.count().catch(() => new Promise((r) => setTimeout(r, 5)));
      }),
    );
    const gantung = new Client({ connectionString: process.env.DATABASE_URL });
    gantung.on("error", () => {});
    await gantung.connect();
    await gantung.query("BEGIN");
    await gantung.query('LOCK TABLE "Brand" IN ROW EXCLUSIVE MODE');
    mulai = Date.now();
    const hasil = await R.restoreBackup("ujiadmin", nama);
    console.log(`restore: ${Date.now() - mulai} ms`);
    jalan = false;
    await ramai;
    await gantung.end().catch(() => {});
    cek("jumlah data sama dengan saat backup", await hitung(), asal);
    cek(
      "jumlah yang dilaporkan",
      hasil.rows,
      Object.values(asal).reduce((a, b) => a + b, 0),
    );
    cek(
      "isi teks utuh",
      (await prisma.supplier.findUniqueOrThrow({ where: { code: "S17" } })).name,
      `Supplier "17" 'ü' \\ 商店`,
    );
    cek("isi gambar utuh", (await gambar()) === gambarAsal, true);
    cek("data sesudah backup tidak ada", await prisma.supplier.count({ where: { code: "BARU" } }), 0);
    cek("semua orang harus masuk lagi", await prisma.session.count(), 0);
    const baru = await prisma.supplier.create({ data: { code: "LANJUT", name: "Nomor id berlanjut" } });
    cek("nomor id tidak mengulang", baru.id > 3000, true);
    const aman = (await B.listBackups()).find((b) => b.name === hasil.safety);
    cek("backup pengaman berisi keadaan sebelum restore", aman?.head?.counts, sebelum);
    let db = await D.listDatabases();
    cek(
      "database lama tetap ada",
      db.map((d) => [d.label, d.active, d.complete]),
      [
        ["Data utama (restore)", true, true],
        ["Data utama", false, true],
      ],
    );

    // 5. ganti database aktif, kembali ke data lama
    const lama = db[1].name;
    await tolak("nama salah ketik", () => D.switchDatabase("uji", lama, "data utama"), "tidak sama");
    await tolak(
      "database yang tidak dikenal",
      () => D.switchDatabase("uji", "postgres", "postgres"),
      "tidak ditemukan",
    );
    await D.switchDatabase("uji", lama, "Data utama");
    cek("data lama kembali", await hitung(), sebelum);
    cek("sesi lama tidak hidup lagi", await prisma.session.count(), 0);

    // 6. buat database kosong
    const pemilik = { username: "ujiadmin", passwordHash: "hash-uji" };
    const data = {
      label: "Usaha Kedua",
      branchCode: "K2",
      branchName: "Toko O'Neil",
      warehouseCode: "G2",
      warehouseName: "Gudang",
    };
    const kosong = await D.createDatabase(pemilik, data);
    await tolak("label kembar", () => D.createDatabase(pemilik, data), "sudah dipakai");
    const isiKosong = Object.entries(await P.withClient(kosong, P.countRows)).filter(([, n]) => n > 0);
    cek(
      "hanya berisi yang perlu untuk masuk",
      isiKosong.map(([t, n]) => (t === "_prisma_migrations" ? t : `${t} ${n}`)),
      [
        `Account ${STARTER_ACCOUNTS.length}`,
        `AccountMapping ${STARTER_ACCOUNTS.reduce((n, a) => n + a.keys.length, 0)}`,
        "Branch 1",
        "Role 1",
        "User 1",
        "UserBranch 1",
        "Warehouse 1",
        "_prisma_migrations",
      ],
    );
    await D.switchDatabase("uji", kosong, "Usaha Kedua");
    const u = await prisma.user.findUniqueOrThrow({
      where: { username: "ujiadmin" },
      include: { role: true, branches: { include: { branch: { include: { warehouses: true } } } } },
    });
    cek(
      "admin bisa masuk ke database baru",
      [
        u.passwordHash,
        u.active,
        u.role.permissions,
        u.branches[0].branch.name,
        u.branches[0].branch.warehouses[0].code,
      ],
      ["hash-uji", true, ["*"], "Toko O'Neil", "G2"],
    );

    // 7. restore ke database kosong menghasilkan jumlah yang sama
    await R.restoreBackup("uji", nama);
    cek("restore di atas database kosong", await hitung(), asal);

    // 8. data dari versi lama diperbarui, dari versi lebih baru ditolak
    const migrasi = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    const akhir = migrasi.at(-1)!;
    const isiMigrasi = (nama: string) =>
      readFileSync(`prisma/migrations/${nama}/migration.sql`, "utf8")
        .replace(/--.*/g, "")
        .split(";")
        .map((x) => x.trim().replace(/\s+/g, " "))
        .filter(Boolean);
    // pengisian data tidak dibalik: isinya harus aman dijalankan ulang
    const isiData = (x: string) => /^(UPDATE|INSERT INTO) /.test(x);
    // mundur sampai migrasi terakhir yang mengubah skema; yang hanya mengisi data ikut dilepas
    // sekurangnya sampai migrasi akun komisi, supaya pemasangan akunnya di database lama ikut teruji
    const awal = Math.min(
      migrasi.findLastIndex((m) => !isiMigrasi(m).every(isiData)),
      migrasi.indexOf("20261216120000_akun_komisi"),
    );
    const lepas = migrasi.slice(awal);
    // tiap perintah dibalik; yang jenisnya belum dikenal membuat uji gagal, bukan dilewati
    const perintah = lepas.flatMap(isiMigrasi);
    const balikan: string[] = [];
    const asing: string[] = [];
    for (const x of perintah) {
      const tabel = x.match(/^CREATE TABLE "(\w+)"/)?.[1];
      const indeks = x.match(/^CREATE (?:UNIQUE )?INDEX "(\w+)"/)?.[1];
      const tipe = x.match(/^CREATE TYPE "(\w+)"/)?.[1];
      if (/^ALTER TYPE "\w+" ADD VALUE IF NOT EXISTS /.test(x)) continue; // nilai enum tidak bisa dibuang, dan aman dipasang lagi
      const ubah = x.match(/^ALTER TABLE "(\w+)" (.+)$/);
      if (tabel) balikan.push(`DROP TABLE ${P.ident(tabel)} CASCADE`);
      else if (indeks) balikan.push(`DROP INDEX IF EXISTS ${P.ident(indeks)}`);
      else if (ubah) {
        const t = `ALTER TABLE IF EXISTS ${P.ident(ubah[1])}`;
        for (const bagian of ubah[2].split(/, (?=(?:ADD|ALTER|DROP) )/)) {
          const kendala = bagian.match(/^ADD CONSTRAINT "(\w+)"/)?.[1];
          const kolom = bagian.match(/^ADD COLUMN "(\w+)"/)?.[1];
          const bolehKosong = bagian.match(/^ALTER COLUMN "(\w+)" DROP NOT NULL$/)?.[1];
          if (kendala) balikan.push(`${t} DROP CONSTRAINT IF EXISTS ${P.ident(kendala)}`);
          else if (kolom) balikan.push(`${t} DROP COLUMN ${P.ident(kolom)}`);
          else if (bolehKosong) balikan.push(`${t} ALTER COLUMN ${P.ident(bolehKosong)} SET NOT NULL`);
          else asing.push(bagian);
        }
      } else if (tipe) balikan.push(`DROP TYPE ${P.ident(tipe)}`);
      else if (!isiData(x)) asing.push(x);
    }
    balikan.reverse(); // yang dibuat terakhir dibuang lebih dulu
    cek("semua perintah migrasi terakhir bisa dibalik", asing, []);
    const skema = (db: string) =>
      P.withClient(db, async (c) => [
        (
          await c.query(
            "SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2",
          )
        ).rows,
        (await c.query("SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1")).rows,
        (
          await c.query(
            "SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2",
          )
        ).rows,
      ]);
    const skemaBaru = JSON.stringify(await skema(DB));
    const tua = await D.createDatabase(pemilik, { ...data, label: "Versi lama" });
    await P.withClient(tua, async (c) => {
      for (const q of balikan) await c.query(q);
      await c.query("DELETE FROM _prisma_migrations WHERE migration_name = ANY($1)", [lepas]);
      // database dari sebelum komisi dijurnal belum punya akunnya
      await c.query(`DELETE FROM "AccountMapping" WHERE "key" LIKE '%_KOMISI'`);
      await c.query(`DELETE FROM "Account" WHERE "code" = '5403'`);
    });
    cek("skema versi lama memang berbeda", JSON.stringify(await skema(tua)) !== skemaBaru, true);
    await D.switchDatabase("uji", tua, "Versi lama");
    cek("versi lama diperbarui", (await P.withClient(DB, P.appliedMigrations)).at(-1), akhir);
    cek("skema sesudah diperbarui sama dengan versi terbaru", JSON.stringify(await skema(DB)) === skemaBaru, true);
    cek(
      "tabel dan kolom terbaru ada",
      [await prisma.importBatch.count(), await prisma.documentSales.findMany()],
      [0, []],
    );
    cek(
      "akun komisi dipasang di database lama",
      (
        await prisma.accountMapping.findMany({
          where: { key: { endsWith: "_KOMISI" } },
          orderBy: { key: "asc" },
          select: { key: true, account: { select: { code: true } } },
        })
      ).map((m) => `${m.key} ${m.account.code}`),
      ["JUAL_KOMISI 5403", "KSR_KOMISI 5403", "RJ_KOMISI 5403"],
    );
    const masaDepan = await D.createDatabase(pemilik, { ...data, label: "Versi baru" });
    await P.withClient(masaDepan, (c) =>
      c.query(
        "INSERT INTO _prisma_migrations (id, checksum, migration_name, finished_at) VALUES ('x', 'x', '20990101000000_nanti', now())",
      ),
    );
    await tolak("versi lebih baru", () => D.switchDatabase("uji", masaDepan, "Versi baru"), "lebih baru");

    // 9. hapus: hanya yang tidak aktif, dibackup dulu
    const aktif = (await D.listDatabases()).find((d) => d.active)!;
    await tolak("menghapus yang aktif", () => D.removeDatabase("uji", aktif.name, aktif.label), "sedang dipakai");
    const banyak = (await B.listBackups()).length;
    await D.removeDatabase("uji", masaDepan, "Versi baru");
    db = await D.listDatabases();
    cek(
      "terhapus",
      db.some((d) => d.name === masaDepan),
      false,
    );
    cek(
      "dibackup sebelum dihapus",
      [(await B.listBackups()).length - banyak, (await B.listBackups())[0].head?.label],
      [1, "Versi baru"],
    );

    // 10. sisa proses yang terputus tidak bisa dipakai, tetapi bisa dihapus
    const sisa = `${DB}_d20260101000000000`;
    await P.withClient("postgres", (c) => c.query(`CREATE DATABASE ${sisa}`));
    cek("sisa dikenali", (await D.listDatabases()).find((d) => d.name === sisa)?.complete, false);
    await tolak("sisa tidak bisa dipakai", () => D.switchDatabase("uji", sisa, sisa), "belum selesai dibuat");
    await D.removeDatabase("uji", sisa, sisa);

    // 11. dua pekerjaan bersamaan
    const dua = await Promise.allSettled([B.createBackup("uji", "a"), B.createBackup("uji", "b")]);
    cek("hanya satu yang jalan", dua.map((d) => d.status).sort(), ["fulfilled", "rejected"]);

    // 12. restore gagal di tengah: berkas bertanda tangan benar, tetapi jumlahnya tidak cocok
    const F = await import("../../src/lib/backup/file");
    const palsu = path.join(dir, "jumlah.wkb");
    await B.withTemp(async (dump) => {
      const head = await F.unpackBackup(file, dump);
      await F.packBackup(dump, palsu, { ...head, counts: { ...head.counts, Supplier: 1 } });
    });
    const tetap = [await hitung(), await jumlahDb()];
    await tolak("jumlah tidak sama", () => R.restoreBackup("uji", "jumlah.wkb"), "tabel Supplier");
    cek("data aktif tidak tersentuh", [await hitung(), await jumlahDb()], tetap);
    const fd = openSync(path.join(dir, "riwayat.jsonl"), "a");
    writeSync(fd, '{"at":"terpotong');
    closeSync(fd);
    const riwayat = await B.readHistory(100);
    cek(
      "riwayat mencatat yang gagal dan tahan baris terpotong",
      [riwayat[0].ok, riwayat[0].action],
      [false, "Restore"],
    );
    await B.deleteBackup("uji", nama);
    cek(
      "backup terhapus",
      (await B.listBackups()).some((b) => b.name === nama),
      false,
    );
    cek("tidak ada berkas sisa di akhir", isiFolder(), 0);
  } finally {
    await prisma.$disconnect();
    await hapusSemua();
    rmSync(dir, { recursive: true, force: true });
  }
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(() => {
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
  });
