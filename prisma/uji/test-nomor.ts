// Uji nomor transaksi: tidak kembar saat bersamaan, format, No Terakhir, dan Reset No Terakhir. Cabang uji UJINMR.
//   npx tsx prisma/uji/test-nomor.ts
import "dotenv/config";
import { splitPattern } from "../../src/lib/core/number-pattern";
import { lastNumbers, nextNumber, saveNumberFormat } from "../../src/lib/core/numbering";
import { prisma } from "../../src/lib/core/prisma";
import { bersihkan, cek, hitung, siapkan, tolak, tx } from "./uji-stok-data";

const P = "UJINMR";

async function main() {
  const { A } = await siapkan(P);
  const { branch, userId } = A.ctx;
  const satu = (date?: Date) => tx((t) => nextNumber(t, branch, "KASI", date));
  const semua = await Promise.all(Array.from({ length: 20 }, () => satu()));
  cek("20 nomor bersamaan tidak kembar", new Set(semua).size, 20);
  const terakhir = async (reset = "MONTHLY") =>
    (await lastNumbers(prisma, branch, [{ code: "KASI", reset }])).get("KASI");
  cek("No Terakhir terbaca", await terakhir(), 20);

  cek(
    "pola dibagi tujuh potongan",
    splitPattern("[CNT]/KSR/[DEPT]/[BLN]/[THN]").join("|"),
    "[CNT]|/KSR/|[DEPT]|/|[BLN]|/|[THN]",
  );
  cek("pola pendek diisi kosong", splitPattern("[CNT]-A").length, 7);
  cek(
    "pola panjang tidak ada yang hilang",
    splitPattern("A[CNT]B[DEPT]C[BLN]D[THN]E").join(""),
    "A[CNT]B[DEPT]C[BLN]D[THN]E",
  );

  const pola = "[CNT]/KM/[DEPT]/[BLNTHN]";
  const simpan = (pattern: string, lastNo: number | null, reset = "MONTHLY", code = "KASI") =>
    tx((t) => saveNumberFormat(t, branch, code, { pattern, digits: 4, reset }, lastNo));
  await tolak("tanpa nomor urut", () => simpan("KM/[DEPT]/[BLNTHN]", null), "[CNT]");
  await tolak("tanpa kode cabang", () => simpan("[CNT]/KM/[BLNTHN]", null), "[DEPT]");
  await tolak("kode tak dikenal", () => simpan("[CNT]/[DEPT]/[BLNTHN]/[HARI]", null), "Teks pada format");
  await tolak("bulanan tanpa bulan", () => simpan("[CNT]/[DEPT]/[THN]", null), "Ulang bulanan");
  await tolak("sama dengan format bawaan jenis lain", () => simpan("[CNT]/JL/[DEPT]/[BLNTHN]", null), "Format sama");
  await tolak("jenis tak dikenal", () => simpan(pola, null, "MONTHLY", "APA"), "tidak dikenal");

  // belum ada dokumen: boleh turun dan boleh naik
  await simpan(pola, 0);
  cek("reset tanpa dokumen", await terakhir(), 0);
  await simpan(pola, 7);
  const nomor = await satu();
  cek("nomor berikutnya mengikuti No Terakhir dan format baru", nomor.startsWith(`0008/KM/${branch.code}/`), true);

  // sebuah dokumen memakai nomor 8
  await prisma.cashTransaction.create({
    data: {
      number: nomor,
      type: "IN",
      branchId: branch.id,
      userId,
      accountId: A.akun.KSR_TUNAI,
      total: "1000",
      date: new Date(),
    } as never,
  });
  await tolak("reset ditolak karena nomornya dipakai", () => simpan(pola, 0), "No Terakhir paling kecil 8");
  await tolak("turun ke 7 ditolak", () => simpan(pola, 7), "sudah dipakai");
  await simpan(pola, 8);
  cek("tepat di nomor terakhir diterima", await terakhir(), 8);
  await simpan(pola, null);
  cek("No Terakhir tidak disentuh", await terakhir(), 8);
  cek("nomor sesudahnya tidak kembar", (await satu()).startsWith("0009/"), true);

  // mengganti masa hitungan: nomor yang sudah dipakai dilanjutkan, bukan diulang
  await simpan(pola, null, "YEARLY");
  cek("ganti ke tahunan melanjutkan nomor terpakai", await terakhir("YEARLY"), 8);
  await tolak("tahunan pun tidak bisa direset", () => simpan(pola, 0, "YEARLY"), "sudah dipakai");
  await simpan(pola, null, "NEVER");
  cek("ganti ke tidak diulang", await terakhir("NEVER"), 8);
  await simpan("[CNT]/KM2/[DEPT]/[BLNTHN]", 0);
  cek("format berbeda boleh mulai dari awal", await terakhir(), 0);
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await prisma.numberFormat.deleteMany({ where: { branch: { code: { startsWith: P } } } });
    await bersihkan(P);
    await prisma.$disconnect();
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
  });
