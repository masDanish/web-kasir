// Uji kerangka laporan (Modul 11): batas cabang, batas hari, saringan, halaman, CSV, dan laporan master.
//   npx tsx prisma/uji/test-laporan.ts
import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";
import { at, branchTable, localText, readReport, type RawParams } from "../../src/lib/report/context";
import { csvCell, toCsv } from "../../src/lib/report/csv";
import { cellText, dayText } from "../../src/lib/report/format";
import { findReport, REPORT_GROUPS } from "../../src/lib/report/registry";
import { runReport } from "../../src/lib/report/run";
import type { ReportDef } from "../../src/lib/report/types";
import { MENUS } from "../../src/lib/core/permissions";
import { bersihkan, cek, hitung, siapkan } from "./uji-stok-data";

const P = "UJILP";
async function hapus() {
  await prisma.customer.deleteMany({ where: { code: { startsWith: P } } });
  await prisma.salesperson.deleteMany({ where: { code: { startsWith: P } } });
  await prisma.region.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null } } });
  await prisma.region.deleteMany({ where: { name: { startsWith: P } } });
  await bersihkan(P);
}

async function main() {
  await hapus();

  // 1. tampilan dan CSV, tanpa database
  cek("tanggal", dayText("2026-12-14 23:30").replace(/ /g, " "), "14 Des 2026, 23.30");
  cek("uang minus", cellText("-1250000.50", "money"), "-1.250.000,5");
  cek(
    "CSV angka",
    ["1250000.50", "-10.00", "100", "0.0000", "99999999999999.99"].map((v) => csvCell(v, "money")).join("|"),
    "1250000,5|-10|100|0|99999999999999,99",
  );
  cek(
    "CSV rumus dijinakkan",
    ["=1+1", "+62811", "-x", "@A1", "\tx"].map((v) => csvCell(v)).join("|"),
    "'=1+1|'+62811|'-x|'@A1|'\tx",
  );
  cek(
    "CSV barcode dan telepon",
    `${csvCell("08123")}|${csvCell("8991234567890")}`,
    '"=""08123"""|"=""8991234567890"""',
  );
  cek(
    "CSV kutip, total, baris",
    toCsv(
      [{ header: "Nama" }, { header: "Nilai", kind: "money" }],
      [
        ['Roti; "isi"', "5.50"],
        ["baris\nbaru", null],
      ],
      [null, "5.50"],
    ),
    '﻿Nama;Nilai\r\n"Roti; ""isi""";5,5\r\n"baris\nbaru";\r\nTOTAL;5,5\r\n',
  );

  // 2. daftar laporan
  const semua = REPORT_GROUPS.flatMap((g) => g.reports.map((def) => ({ g, def })));
  cek(
    "hak tiap kelompok terdaftar",
    REPORT_GROUPS.every((g) => MENUS.some((m) => g.permission === `${m}.view`)),
    true,
  );
  cek("alamat laporan unik", new Set(semua.map(({ g, def }) => `${g.slug}/${def.slug}`)).size, semua.length);
  cek(
    "judul kolom unik di tiap laporan",
    semua.filter(({ def }) => new Set(def.columns.map((c) => c.header)).size !== def.columns.length).length,
    0,
  );
  cek("laporan asing", `${findReport("master", "constructor")}/${findReport("x", "barang")}`, "null/null");

  // 3. cabang dan batas hari; B dipindah ke WIT (UTC+9)
  const d = await siapkan(P);
  const [A, B] = [d.A.ctx.branch, d.B.ctx.branch];
  await prisma.branch.update({ where: { id: B.id }, data: { timezone: "Asia/Jayapura" } });
  const role = await prisma.role.create({ data: { name: `${P}-lap`, permissions: ["lapmaster.view"] } });
  const buat = (username: string, branches: number[]) =>
    prisma.user.create({
      data: {
        username: `${P.toLowerCase()}-${username}`,
        passwordHash: "x",
        roleId: role.id,
        branches: { create: branches.map((branchId) => ({ branchId })) },
      },
    });
  const [dua, satu] = [await buat("dua", [A.id, B.id]), await buat("satu", [A.id])];
  const contoh: ReportDef = { ...semua[0].def, time: "period", branch: true, filters: [] };
  const now = new Date("2026-12-14T16:45:00Z"); // 23.45 WIB
  const baca = (userId: number, raw: RawParams, def = contoh) =>
    readReport(prisma, { id: userId, permissions: role.permissions }, A, def, raw, now);
  const kode = (r: Awaited<ReturnType<typeof baca>>) => r.ctx.branches.map((b) => b.code).join();

  cek("bawaan: cabang aktif", kode(await baca(dua.id, {})), A.code);
  cek("semua cabang saya", kode(await baca(dua.id, { cabang: "semua" })), `${A.code},${B.code}`);
  cek("pilih cabang lain yang dimiliki", kode(await baca(dua.id, { cabang: String(B.id) })), B.code);
  cek("cabang yang tidak dimiliki ditolak", kode(await baca(satu.id, { cabang: String(B.id) })), A.code);
  cek("'semua' hanya cabang sendiri", kode(await baca(satu.id, { cabang: "semua" })), A.code);

  const r = await baca(dua.id, { cabang: "semua", dari: "2026-12-14", sampai: "2026-12-14" });
  cek(
    "batas hari tiap cabang",
    r.ctx.branches.map((b) => `${b.from.toISOString().slice(5, 16)}..${b.until.toISOString().slice(5, 16)}`).join(" "),
    "12-13T17:00..12-14T17:00 12-13T15:00..12-14T15:00",
  );
  // 23.30 WIB masih tanggal 14 di A, tetapi sudah tanggal 15 di B
  const larut = at(new Date("2026-12-14T16:30:00Z"));
  const hari = await prisma.$queryRaw<{ id: number; masuk: boolean; teks: string }[]>`
    SELECT b."id", (${larut} >= b."from" AND ${larut} < b."until") AS "masuk", ${localText(larut, true)} AS "teks"
    FROM ${branchTable(r.ctx)} ORDER BY b."id"`;
  cek(
    "pukul 23.30 masuk hari yang benar",
    hari.map((h) => `${h.masuk} ${h.teks}`).join(", "),
    "true 2026-12-14 23:30, false 2026-12-15 01:30",
  );

  const awal = await baca(dua.id, {});
  cek("periode bawaan bulan ini", `${awal.ctx.from}..${awal.ctx.to}/${awal.badPeriod}`, "2026-12-01..2026-12-31/false");
  for (const [dari, sampai] of [
    ["2026-12-31", "2026-12-01"],
    ["2026-02-30", "2026-03-01"],
    ["x", "2026-12-01"],
    ["0001-01-01", "2026-12-01"],
  ]) {
    const s = await baca(dua.id, { dari, sampai });
    cek(`periode salah ${dari}..${sampai}`, `${s.badPeriod} ${s.ctx.from}`, "true 2026-12-01");
  }
  const per = await baca(dua.id, { sampai: "2026-11-30" }, { ...contoh, time: "date" });
  cek("per tanggal", `${per.ctx.from}..${per.ctx.to}`, "2026-11-30..2026-11-30");

  // 4. isi laporan master
  const induk = await prisma.region.create({ data: { name: `${P}-induk` } });
  const anak = await prisma.region.create({ data: { name: `${P}-anak`, parentId: induk.id } });
  const cucu = await prisma.region.create({ data: { name: `${P}-cucu`, parentId: anak.id } });
  const sales = await prisma.salesperson.create({
    data: { code: `${P}-SL`, name: "Sales uji", commissionSystem: "INVOICE_TOTAL", commissionRate: "2.5" },
  });
  for (const [k, regionId] of [
    ["1", cucu.id],
    ["2", induk.id],
    ["3", null],
  ] as const)
    await prisma.customer.create({
      data: {
        code: `${P}-P${k}`,
        name: `Pelanggan 100%_${k}`,
        regionId,
        salespersonId: regionId && sales.id,
        active: k !== "3",
      },
    });
  await prisma.item.update({ where: { id: d.barang[0].id }, data: { supplierId: d.supplier, active: false } });

  const user = { id: dua.id, permissions: role.permissions };
  const jalan = (slug: string, raw: RawParams) =>
    runReport(user, A, findReport("master", slug)!.def, raw, "screen").then((x) =>
      `${x.summary.n}: ${x.rows.map((b) => b.cells[0]).join()}`.replaceAll(`${P}-`, ""),
    );
  cek("barang", await jalan("barang", { q: P }), "3: A,B,C");
  cek("barang per supplier", await jalan("barang", { q: P, supplier: `${P}-S` }), "1: A");
  cek("barang aktif", await jalan("barang", { q: P, status: "aktif" }), "2: B,C");
  cek("pilihan asing diabaikan", await jalan("barang", { q: P, status: "x", jenis: "999999999" }), "3: A,B,C");
  const harga = async (raw: RawParams) =>
    (await runReport(user, A, findReport("master", "harga")!.def, { q: P, ...raw }, "screen")).summary.n;
  const nHarga = await prisma.itemPrice.count({ where: { itemUnit: { item: { code: { startsWith: P } } } } });
  cek("multi harga: semua", await harga({}), nHarga);
  cek(
    "multi harga: level 2 ke atas",
    await harga({ harga: "level" }),
    await prisma.itemPrice.count({ where: { level: { gt: 1 }, itemUnit: { item: { code: { startsWith: P } } } } }),
  );
  cek("supplier", await jalan("supplier", { q: P }), "1: S");
  cek(
    "pelanggan di wilayah dan semua subnya",
    await jalan("pelanggan", { q: P, wilayah: String(induk.id) }),
    "2: P1,P2",
  );
  cek(
    "pelanggan per sales dan status",
    await jalan("pelanggan", { q: P, sales: String(sales.id), status: "aktif" }),
    "2: P1,P2",
  );
  cek("tanda % dicari apa adanya", await jalan("pelanggan", { q: "100%_3" }), "1: P3");
  cek("sales", await jalan("sales", { q: P }), "1: SL");
  const s = await runReport(user, A, findReport("master", "sales")!.def, { q: P }, "screen");
  cek("sales: komisi dan jumlah pelanggan", `${s.rows[0].cells[6]}/${s.rows[0].cells[7]}`, "Total faktur 2,5%/2");
  cek("tanpa hak ubah tidak ada tautan", s.rows[0].href, undefined);

  // 5. berlaku untuk semua laporan: isi sesuai kolom, tidak ada baris ganda atau terlewat, dan halaman lewat batas dijepit
  const admin = { id: dua.id, permissions: ["*"] };
  for (const { g, def } of semua) {
    const raw = { cabang: "semua" };
    const csv = await runReport(admin, A, def, raw, "csv");
    const lihat: string[] = [];
    for (let p = 1, pages = 1; p <= Math.min(pages, 5); p++) {
      const x = await runReport(admin, A, def, raw, "screen", p);
      pages = x.pages;
      lihat.push(...x.rows.filter((b) => !b.made).map((b) => b.id));
    }
    const jauh = await runReport(admin, A, def, raw, "screen", 99999);
    const isi = csv.rows.filter((b) => !b.made);
    const ok =
      isi.length === csv.summary.n &&
      csv.rows.every((b) => b.cells.length === csv.columns.length) &&
      (csv.summary.totals?.length ?? csv.columns.length) === csv.columns.length &&
      new Set(csv.rows.map((b) => b.id)).size === csv.rows.length &&
      lihat.join() ===
        isi
          .slice(0, lihat.length)
          .map((b) => b.id)
          .join() &&
      jauh.current === jauh.pages;
    cek(`${g.slug}/${def.slug}: halaman = CSV`, ok, true);
  }

  await hapus();
  console.log(hitung.gagal === 0 ? "SEMUA LULUS" : `${hitung.gagal} GAGAL`);
  process.exitCode = hitung.gagal === 0 ? 0 : 1;
}

main()
  .catch(async (e) => {
    console.error(e);
    await hapus().catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
