// Uji proses bulanan dan tahunan (Modul 9 Tugas 6). Penutupan berlaku untuk semua cabang, jadi seluruh uji penutupan berjalan dalam satu
// transaksi yang selalu di-rollback: periode dan data Anda tidak berubah. Cabang uji UJI10T, dihapus otomatis.   npx tsx prisma/uji/test-tutup-buku.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { parseCash, postCash, voidCash } from "../../src/lib/accounting/cash";
import { checkPeriod, closeMonth, closeYear, closingPlan, reopenPeriod } from "../../src/lib/accounting/closing";
import { reverseJournal } from "../../src/lib/accounting/journal";
import { prisma } from "../../src/lib/core/prisma";
import { voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { bukuTidakCocok, konteks, labaNeracaTidakCocok, lapor } from "./periksa-laporan";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, tolak, tx } from "./uji-stok-data";

const P = "UJI10T";
const Y = 2020; // tahun tanpa data sungguhan
const D = Prisma.Decimal;
class Selesai extends Error {}

async function main() {
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const A = c.ctx.branch.id;
  const kas = c.akun.BELI_TUNAI;
  const isi = (date: string, accountId: number, amount: string) => ({
    clientKey: randomUUID(),
    date,
    accountId: kas,
    note: "uji",
    lines: [{ accountId, amount }],
  });
  try {
    if (
      await prisma.journal.count({
        where: { date: { lt: new Date(`${Y + 1}-02-01`) }, branch: { code: { not: { startsWith: P } } } },
      })
    )
      throw new Error("Ada jurnal lama di database ini; uji dibatalkan.");
    const f1 = await beli(d, c, "20000", null, `${Y}-03-05`); // 10 pcs @ 2.000
    await jual(d, c, "50000", "50000", `${Y}-04-10`); // HPP 20.000
    await beli(d, c, "30000", null, `${Y}-11-30`);
    await beli(d, d.B, "7000", null, `${Y}-11-15`);
    const beban = await tx((t) => postCash(t, c.ctx, "OUT", parseCash(isi(`${Y}-12-31`, d.beban, "4000"), "OUT")));
    await tx((t) => postCash(t, c.ctx, "OUT", parseCash(isi(`${Y + 1}-01-01`, d.beban, "900"), "OUT"))); // tahun berikutnya, tidak ikut
    // Biaya Lain (kelompok 8 iPOS) juga akun laba rugi: ikut ditutup ke laba ditahan
    await prisma.account.update({ where: { id: d.beban }, data: { active: false, type: "OTHER_EXPENSE" } });

    await prisma
      .$transaction(
        async (t) => {
          await t.closedPeriod.deleteMany();
          const u = c.ctx.userId;
          const saldo = async (accountId: number) => {
            const r = await t.journalLine.aggregate({
              _sum: { debit: true, credit: true },
              where: { accountId, journal: { branchId: A } },
            });
            return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(2);
          };
          const stok = (period: string) =>
            t.itemMonthlyBalance.findUnique({
              where: { itemId_warehouseId_period: { itemId: d.barang[0].id, warehouseId: c.gudang[0], period } },
            });
          const baris = (b: Awaited<ReturnType<typeof stok>>) =>
            b ? [b.openingQty, b.inQty, b.outQty, b.closingQty, b.value].join(" ") : "kosong";

          cek(
            "belum pernah ditutup",
            JSON.stringify(await closingPlan(t)),
            JSON.stringify({ last: null, next: null, ready: false }),
          );
          await tolak("bulan yang belum lewat", () => closeMonth(t, u, "2099-01"), "belum lewat");
          await tolak("format periode", () => closeMonth(t, u, "2020-13"), "tidak valid");
          await tolak(
            "tutup pertama di tahun berikutnya: laba rugi lama belum dipindahkan",
            () => closeMonth(t, u, `${Y + 1}-01`),
            `Tutup tahun ${Y} lebih dulu`,
          );
          await closeMonth(t, u, `${Y}-03`);
          cek("saldo stok Maret: awal masuk keluar akhir nilai", baris(await stok(`${Y}-03`)), "0 10 0 10 20000");
          await tolak("loncat bulan", () => closeMonth(t, u, `${Y}-05`), `Berikutnya ${Y}-04`);
          await tolak("tutup dua kali", () => closeMonth(t, u, `${Y}-03`), "sudah ditutup");
          await closeMonth(t, u, `${Y}-04`);
          cek("saldo stok April", baris(await stok(`${Y}-04`)), "10 0 10 0 0");
          await tolak(
            "kas di periode tertutup",
            () => postCash(t, c.ctx, "IN", parseCash(isi(`${Y}-04-30`, d.modal, "1"), "IN")),
            `Periode ${Y}-04 sudah ditutup`,
          );
          await tolak(
            "batal faktur di periode tertutup",
            () => voidInvoice(t, c.ctx, f1.id, "uji"),
            "yang sudah ditutup",
          );
          for (let m = 5; m <= 11; m++) await closeMonth(t, u, `${Y}-${String(m).padStart(2, "0")}`);
          cek("saldo stok November: masuk hari terakhir bulan", baris(await stok(`${Y}-11`)), "0 10 0 10 30000");
          cek(
            "cabang B ikut disimpan",
            (
              await t.itemMonthlyBalance.findUniqueOrThrow({
                where: {
                  itemId_warehouseId_period: { itemId: d.barang[0].id, warehouseId: d.B.gudang[0], period: `${Y}-11` },
                },
              })
            ).value,
            "7000",
          );
          const beda = await t.$queryRaw<
            { n: number }[]
          >`SELECT COUNT(*)::int n FROM "ItemMonthlyBalance" WHERE "openingQty" + "inQty" - "outQty" <> "closingQty"`;
          cek("awal + masuk - keluar = akhir di semua baris", beda[0].n, 0);

          await tolak("Desember lewat tutup bulan", () => closeMonth(t, u, `${Y}-12`), "lewat tutup tahun");
          await tolak("tutup tahun berikutnya dulu", () => closeYear(t, u, Y + 1), "berurutan");
          const cekTahun = (await checkPeriod(t, `${Y}-12`)).find((x) => x.id === A)!;
          cek(
            "laba sebelum tutup tahun: 50.000 - 20.000 - 4.000",
            `${cekTahun.profit} ${cekTahun.unbalanced} ${cekTahun.drafts}`,
            "26000 0 0",
          );
          await t.account.update({ where: { id: c.akun.LABATAHAN }, data: { type: "ASSET" } });
          await tolak("laba ditahan harus ekuitas", () => closeYear(t, u, Y), "harus berjenis Ekuitas");
          await t.account.update({ where: { id: c.akun.LABATAHAN }, data: { type: "EQUITY" } });
          const kasSebelum = await saldo(kas);
          const h = await closeYear(t, u, Y);
          cek("hasil tutup tahun", h.map((x) => `${x.branch} ${x.profit}`).join(), "Cabang A 26000");
          cek(
            "laba ditahan, penjualan, HPP, beban (900 milik tahun berikutnya)",
            (await Promise.all([c.akun.LABATAHAN, c.akun.ITEM_JUAL, c.akun.ITEM_HPP, d.beban].map(saldo))).join(" "),
            "-26000.00 0.00 0.00 900.00",
          );
          const tahun = await konteks([A, d.B.ctx.branch.id], `${Y}-01-01`, `${Y}-12-31`);
          const laba = async (values: Record<string, string>) => {
            const n = await lapor("akuntansi", "neraca-saldo", { ...tahun, values }, t);
            const [jual, hpp] = [c.akun.ITEM_JUAL, c.akun.ITEM_HPP].map((id) =>
              n.rows.find((r) => r.id === String(id)),
            );
            return [jual?.cells.slice(-3, -1).map(Number), hpp?.cells.slice(-3, -1).map(Number)].join(" ");
          };
          cek("neraca saldo sesudah tutup tahun", await laba({}), "0,0 0,0");
          cek("neraca saldo tanpa jurnal tutup tahun", await laba({ tutup: "sebelum" }), "0,50000 20000,0");
          cek(
            "laba rugi, neraca, dan neraca lajur setahun = jurnal",
            (await labaNeracaTidakCocok(tahun, t)).join("; "),
            "",
          );
          const isiNeraca = async (dari: string, sampai: string, slug: string, pola: RegExp) =>
            (await lapor("akuntansi", slug, await konteks([A], dari, sampai), t)).baris
              .filter((r) => pola.test(r.Perkiraan!))
              .map((r) => `${r.Perkiraan} ${Number(r.Jumlah)}`)
              .join(", ");
          cek(
            "laba rugi tetap terbaca sesudah tutup tahun",
            await isiNeraca(`${Y}-01-01`, `${Y}-12-31`, "laba-rugi", /rugi/),
            "Laba (rugi) kotor 30000, Laba (rugi) usaha 30000, Laba (rugi) bersih 26000",
          );
          cek(
            "neraca 30 Desember: laba berjalan; 31 Desember: laba ditahan; tahun berikutnya: keduanya",
            [
              await isiNeraca(`${Y}-12-30`, `${Y}-12-30`, "neraca", /rugi|LABATAHAN/),
              await isiNeraca(`${Y}-12-31`, `${Y}-12-31`, "neraca", /rugi|LABATAHAN/),
              await isiNeraca(`${Y + 1}-01-31`, `${Y + 1}-01-31`, "neraca", /rugi|LABATAHAN/),
            ].join(" | "),
            "Laba (rugi) tahun berjalan 30000 | LABATAHAN 26000 | LABATAHAN 26000, Laba (rugi) tahun berjalan -900",
          );
          cek("neraca saldo dan buku besar setahun = jurnal", (await bukuTidakCocok(tahun, t)).join("; "), "");
          cek(
            "awal tahun berikutnya: laba rugi nol, laba ditahan 26.000",
            (await lapor("akuntansi", "neraca-saldo", await konteks([A], `${Y + 1}-01-01`, `${Y + 1}-01-31`), t)).baris
              .filter((r) => /ITEM_JUAL|ITEM_HPP|LABATAHAN|BEBAN/.test(r.Kode!))
              .map((r) => [r.Perkiraan, ...[r["Awal debit"], r["Awal kredit"], r["Akhir debit"]].map(Number)].join("/"))
              .join(" "),
            "Beban listrik/0/0/900 LABATAHAN/0/26000/0",
          );
          cek("akun kas tidak berubah", await saldo(kas), kasSebelum);
          const jurnal = await t.journal.findFirstOrThrow({ where: { branchId: A, refType: "TUTUP_TAHUN" } });
          cek("tanggal jurnal penutup", jurnal.date.toISOString(), `${Y}-12-31T16:59:59.000Z`);
          cek(
            "rencana berikutnya",
            JSON.stringify(await closingPlan(t)),
            JSON.stringify({ last: `${Y}-12`, next: `${Y + 1}-01`, ready: true }),
          );
          await tolak(
            "batal kas di tahun tertutup",
            () => voidCash(t, c.ctx, "OUT", beban.id, "uji"),
            "yang sudah ditutup",
          );
          await tolak(
            "jurnal penutup tidak bisa dibalik sendiri",
            () =>
              reverseJournal(t, {
                branch: c.ctx.branch,
                date: new Date(),
                refType: "TUTUP_TAHUN",
                refNo: jurnal.refNo!,
              }),
            "yang sudah ditutup",
          );

          await tolak("buka bukan periode terakhir", () => reopenPeriod(t, u, `${Y}-11`), `(${Y}-12)`);
          await reopenPeriod(t, u, `${Y}-12`);
          cek(
            "tahun lalu belum ditutup: labanya baris tersendiri di neraca",
            await isiNeraca(`${Y + 1}-01-31`, `${Y + 1}-01-31`, "neraca", /rugi|LABATAHAN/),
            "Laba (rugi) belum ditutup dari tahun lalu 26000, Laba (rugi) tahun berjalan -900",
          );
          cek("laporan sesudah dibuka lagi = jurnal", (await labaNeracaTidakCocok(tahun, t)).join("; "), "");
          cek(
            "buka tahun: laba rugi kembali",
            `${await saldo(c.akun.LABATAHAN)} ${await saldo(c.akun.ITEM_JUAL)} ${baris(await stok(`${Y}-12`))}`,
            "0.00 -50000.00 kosong",
          );
          await voidCash(t, c.ctx, "OUT", beban.id, "salah catat");
          await postCash(t, c.ctx, "IN", parseCash(isi(`${Y}-12-30`, d.pendapatan, "1000"), "IN"));
          await closeYear(t, u, Y);
          cek(
            "tutup lagi dengan angka baru (beban dibatalkan hari ini, jadi tetap milik tahun itu)",
            `${await saldo(c.akun.LABATAHAN)}`,
            "-27000.00",
          );
          await closeMonth(t, u, `${Y + 1}-01`);
          cek(
            "laba tahun berikutnya mulai dari nol",
            (await checkPeriod(t, `${Y + 1}-01`)).find((x) => x.id === A)!.profit,
            "-900",
          );
          const j = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } });
          cek("total debit seluruh jurnal = total kredit", j._sum.debit!.eq(j._sum.credit!), true);

          const satu = await t.journalLine.findFirstOrThrow({ where: { journal: { branchId: A } } });
          await t.journalLine.update({ where: { id: satu.id }, data: { debit: { increment: 1 } } });
          await tolak(
            "jurnal rusak mencegah penutupan",
            () => closeMonth(t, u, `${Y + 1}-02`),
            "tidak seimbang di Cabang A",
          );
          throw new Selesai();
        },
        { timeout: 120_000, maxWait: 10_000 },
      )
      .catch((e) => {
        if (!(e instanceof Selesai)) throw e;
      });
    cek(
      "rollback: tidak ada periode uji yang tersisa",
      await prisma.closedPeriod.count({ where: { period: { startsWith: `${Y}-` } } }),
      0,
    );
  } finally {
    await bersihkan(P);
    await prisma.$disconnect();
  }
  console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
  if (hitung.gagal) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
