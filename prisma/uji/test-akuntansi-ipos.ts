// Uji paket akuntansi ikut iPOS (2026-12-22). Data uji berawalan "UJIAK"; bagian akun berjalan di transaksi yang dibatalkan.
//   npx tsx prisma/uji/test-akuntansi-ipos.ts
import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";
import { randomUUID } from "node:crypto";
import { accountTree, AccountError, saveAccount } from "../../src/lib/accounting/account-form";
import { parseCash, postCash, reviseCash, voidCash } from "../../src/lib/accounting/cash";
import { deleteManual, parseManual, postManual, reviseManual } from "../../src/lib/accounting/manual-journal";
import { localDate } from "../../src/lib/core/dates";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, saldo, tx } from "./uji-stok-data";

const P = "UJIAK";
let gagal = 0;
function cek(nama: string, dapat: unknown, harus: unknown) {
  const ok = String(dapat) === String(harus);
  if (!ok) gagal++;
  console.log(ok ? `OK    ${nama}: ${dapat}` : `GAGAL ${nama}: ${dapat} (seharusnya ${harus})`);
}
async function tolak(nama: string, fn: () => Promise<unknown>, pesan: string) {
  try {
    await fn();
    cek(nama, "berhasil", `ditolak: ${pesan}`);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    cek(nama, m.includes(pesan) ? `ditolak: ${pesan}` : m, `ditolak: ${pesan}`);
  }
}
class Batal extends Error {}

async function ujiDaftarPerkiraan() {
  console.log("== Daftar Rekening Perkiraan ==");
  await prisma
    .$transaction(async (t) => {
      const simpan = (x: Partial<Parameters<typeof saveAccount>[1]>) =>
        saveAccount(t, {
          id: null,
          header: false,
          type: "ASSET",
          parentId: null,
          codeRest: "",
          name: "Uji",
          isCashBank: false,
          ...x,
        });
      const induk = await simpan({ header: true, codeRest: `${P}0`, name: "KAS & BANK UJI" });
      cek("kode berawalan nomor kelompok", induk.code, `1-${P}0`);
      const kas = await simpan({ parentId: induk.id, codeRest: `${P}1`, name: "KAS UJI", isCashBank: true });
      cek("kode detail", kas.code, `1-${P}1`);
      const lain = await simpan({ type: "OTHER_INCOME", codeRest: `${P}7`, name: "PENDAPATAN LAIN UJI" });
      cek("kelompok Pendapatan Lain berawalan 7", lain.code, `7-${P}7`);
      await tolak("kode ganda", () => simpan({ codeRest: `${P}1` }), "sudah dipakai");
      await tolak("tanpa kode", () => simpan({ codeRest: " " }), "wajib diisi");
      await tolak("header kas/bank", () => simpan({ header: true, codeRest: `${P}2`, isCashBank: true }), "header");
      await tolak("di bawah detail", () => simpan({ parentId: kas.id, codeRest: `${P}3` }), "harus perkiraan header");
      await tolak(
        "di bawah header kelompok lain",
        () => simpan({ type: "EXPENSE", parentId: induk.id, codeRest: `${P}4` }),
        "kelompok Biaya",
      );
      await tolak(
        "header yang punya anak dijadikan detail",
        () => simpan({ id: induk.id, header: false, name: "KAS & BANK UJI" }),
        "harus tetap header",
      );
      await tolak(
        "kelompok header yang punya anak diganti",
        () => simpan({ id: induk.id, header: true, type: "LIABILITY", name: "KAS & BANK UJI" }),
        "tidak bisa diganti",
      );
      await tolak(
        "siklus",
        () => simpan({ id: induk.id, header: true, parentId: induk.id, name: "X" }),
        "dirinya sendiri",
      );
      const ubah = await simpan({
        id: kas.id,
        parentId: induk.id,
        name: "KAS KECIL UJI",
        isCashBank: true,
        codeRest: "abaikan",
      });
      cek("edit tidak mengubah kode", ubah.code, `1-${P}1`);
      const rows = await t.account.findMany({ where: { code: { contains: P } } });
      cek(
        "pohon: header lalu detail di bawahnya",
        accountTree(rows)
          .filter((r) => r.type === "ASSET")
          .map((r) => `${r.depth}:${r.code}`)
          .join(" "),
        `0:1-${P}0 1:1-${P}1`,
      );
      cek(
        "pesan galat bertipe AccountError",
        (await simpan({ codeRest: `${P}1` }).catch((e) => e)) instanceof AccountError,
        true,
      );
      throw new Batal();
    })
    .catch((e) => {
      if (!(e instanceof Batal)) throw e;
    });
  cek("tidak ada sisa data uji akun", await prisma.account.count({ where: { code: { contains: P } } }), 0);
}

async function ujiKas() {
  console.log("== Kas Masuk / Keluar: keterangan per baris dan Edit ==");
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const A = c.ctx.branch.id;
  const kas = c.akun.BELI_TUNAI;
  const isi = (lines: [number, string, string][], note = "uji") => ({
    clientKey: randomUUID(),
    date: localDate(new Date(), c.ctx.branch.timezone),
    accountId: kas,
    note,
    lines: lines.map(([accountId, amount, n]) => ({ accountId, amount, note: n })),
  });
  const keluar = await tx((t) =>
    postCash(
      t,
      c.ctx,
      "OUT",
      parseCash(
        isi([
          [d.beban, "40000", "listrik Desember"],
          [d.beban, "10000", ""],
        ]),
        "OUT",
      ),
    ),
  );
  const baris = await prisma.cashTransactionLine.findMany({
    where: { cashTransactionId: keluar.id },
    orderBy: { id: "asc" },
  });
  cek("keterangan per baris (kosong = tidak ada)", baris.map((b) => b.note ?? "-").join(" | "), "listrik Desember | -");
  const ubah = isi([[d.beban, "45000", "listrik Desember (koreksi)"]], "uji diubah");
  const hasil = await tx((t) => reviseCash(t, c.ctx, "OUT", keluar.id, parseCash(ubah, "OUT")));
  const lama = await prisma.cashTransaction.findUniqueOrThrow({ where: { id: keluar.id } });
  const baru = await prisma.cashTransaction.findUniqueOrThrow({ where: { id: hasil.id } });
  cek("Edit: yang lama batal dengan alasan", `${lama.status} ${lama.voidReason}`, `VOID Diubah menjadi ${baru.number}`);
  cek(
    "Edit: yang baru menunjuk yang lama",
    `${baru.status} ${baru.revisedFromId === lama.id} ${baru.total}`,
    "POSTED true 45000",
  );
  cek("saldo beban sesudah Edit", await saldo(A, d.beban), "45000.00");
  cek("saldo kas sesudah Edit", await saldo(A, kas), "-45000.00");
  const ulang = await tx((t) => reviseCash(t, c.ctx, "OUT", keluar.id, parseCash(ubah, "OUT")));
  cek("Edit dikirim ulang tidak mencatat dua kali", ulang.id, hasil.id);
  await tolak(
    "Edit transaksi yang sudah diedit",
    () => tx((t) => reviseCash(t, c.ctx, "OUT", keluar.id, parseCash(isi([[d.beban, "1", ""]]), "OUT"))),
    "sudah dibatalkan atau diubah",
  );
  await tolak(
    "Edit lewat jenis lain",
    () => tx((t) => reviseCash(t, c.ctx, "IN", hasil.id, parseCash(isi([[d.modal, "1", ""]]), "IN"))),
    "tidak ditemukan",
  );
  await tolak(
    "Edit ke cabang lain",
    () => tx((t) => reviseCash(t, d.B.ctx, "OUT", hasil.id, parseCash(isi([[d.beban, "1", ""]]), "OUT"))),
    "tidak ditemukan",
  );
  await tolak(
    "isi Edit yang salah membatalkan semuanya",
    () => tx((t) => reviseCash(t, c.ctx, "OUT", hasil.id, parseCash(isi([[kas, "1", ""]]), "OUT"))),
    "sama dengan akun kasnya",
  );
  cek(
    "yang baru tetap berlaku",
    (await prisma.cashTransaction.findUniqueOrThrow({ where: { id: hasil.id } })).status,
    "POSTED",
  );
  await tx((t) => voidCash(t, c.ctx, "OUT", hasil.id, "uji hapus"));
  cek("Hapus = batalkan, saldo kembali nol", `${await saldo(A, kas)} ${await saldo(A, d.beban)}`, "0.00 0.00");
}

async function ujiJurnal() {
  console.log("== Jurnal Tambah / Edit / Hapus ==");
  const d = await siapkanKeuangan(`${P}J`);
  const c = d.A;
  const A = c.ctx.branch.id;
  const isi = (debit: string, jenis = "Jurnal") => ({
    clientKey: randomUUID(),
    date: localDate(new Date(), c.ctx.branch.timezone),
    note: "uji jurnal",
    jenis,
    lines: [
      { accountId: d.beban, debit, credit: "0" },
      { accountId: d.modal, debit: "0", credit: debit },
    ],
  });
  const j = await tx((t) => postManual(t, c.ctx, parseManual(isi("5000", "Penyesuaian"))));
  cek("Jenis Penyesuaian", (await prisma.journal.findUniqueOrThrow({ where: { id: j.id } })).isAdjustment, true);
  const ubah = isi("7000");
  const e = await tx((t) => reviseManual(t, c.ctx, j.id, parseManual(ubah)));
  const lama = await prisma.journal.findUniqueOrThrow({ where: { id: j.id }, include: { reversedBy: true } });
  cek("Edit: jurnal lama dibalik", lama.reversedBy?.note, `Diubah menjadi ${e.number}`);
  cek("Edit: jenis baru Jurnal", (await prisma.journal.findUniqueOrThrow({ where: { id: e.id } })).isAdjustment, false);
  cek("saldo beban sesudah Edit", await saldo(A, d.beban), "7000.00");
  cek("Edit dikirim ulang", (await tx((t) => reviseManual(t, c.ctx, j.id, parseManual(ubah)))).id, e.id);
  await tolak(
    "Edit jurnal yang sudah diedit",
    () => tx((t) => reviseManual(t, c.ctx, j.id, parseManual(isi("1")))),
    "sudah dihapus atau diubah",
  );
  await tolak(
    "Edit jurnal pembalik",
    () => tx((t) => reviseManual(t, c.ctx, lama.reversedBy!.id, parseManual(isi("1")))),
    "dari dokumen",
  );
  await tolak(
    "Edit di cabang lain",
    () => tx((t) => reviseManual(t, d.B.ctx, e.id, parseManual(isi("1")))),
    "tidak ditemukan",
  );
  const dok = await prisma.journal.findFirstOrThrow({ where: { branchId: A, refType: { not: "MANUAL" } } });
  await tolak("Hapus jurnal dokumen", () => tx((t) => deleteManual(t, c.ctx, dok.id)), "batalkan dokumen asalnya");
  const h = await tx((t) => deleteManual(t, c.ctx, e.id));
  cek("Hapus = jurnal pembalik", `${h.created} ${await saldo(A, d.beban)}`, "true 0.00");
  cek("Hapus dua kali tidak membuat pembalik lagi", (await tx((t) => deleteManual(t, c.ctx, e.id))).created, false);
}

async function main() {
  await bersihkan(P);
  try {
    await ujiDaftarPerkiraan();
    await ujiKas();
    await ujiJurnal();
  } finally {
    await bersihkan(P);
    await bersihkan(`${P}J`);
  }
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
  });
