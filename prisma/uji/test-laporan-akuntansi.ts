// Uji laporan akuntansi (Modul 11): daftar perkiraan, laporan kas, dan jurnal, dihitung manual dan dicocokkan dengan buku besar.
// Cabang uji UJILA, dihapus otomatis.   npx tsx prisma/uji/test-laporan-akuntansi.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import type { CashType } from "../../src/generated/prisma/client";
import { parseCash, postCash, voidCash } from "../../src/lib/accounting/cash";
import { reverseJournalById } from "../../src/lib/accounting/journal";
import { parseManual, postManual } from "../../src/lib/accounting/manual-journal";
import { localDate, startOfLocalDay } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { addDays } from "../../src/lib/stock/stock-card";
import { bukuTidakCocok, kasJurnalTidakCocok, konteks, labaNeracaTidakCocok, lapor } from "./periksa-laporan";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, tx } from "./uji-stok-data";

const P = "UJILA";
const TZ = "Asia/Jakarta";

async function main() {
  const d = await siapkanKeuangan(P);
  const { A, B } = d;
  const ini = localDate(new Date(), TZ);
  const h = (n: number) => addDays(ini, -n)!;
  const kas = A.akun.BELI_TUNAI;
  const catat = (type: CashType, date: string, accountId: number, lines: [number, string][], note = "uji", c = A) =>
    tx((t) =>
      postCash(
        t,
        c.ctx,
        type,
        parseCash(
          {
            clientKey: randomUUID(),
            date,
            accountId,
            note,
            lines: lines.map(([a, amount]) => ({ accountId: a, amount })),
          },
          type,
        ),
      ),
    );
  const isi = async (
    slug: string,
    dari: string,
    sampai: string,
    kolom: string[],
    values: Record<string, string> = {},
    c = [A],
  ) =>
    (
      await lapor("akuntansi", slug, {
        ...(await konteks(
          c.map((x) => x.ctx.branch.id),
          dari,
          sampai,
        )),
        values,
      })
    ).baris
      .map((x) => kolom.map((k) => (/^-?[0-9.]+$/.test(x[k] ?? "") ? Number(x[k]) : (x[k] ?? "-"))).join("/"))
      .join(", ")
      .replaceAll(P, "");

  console.log("\n== Kas ==");
  await catat("IN", h(3), kas, [
    [d.modal, "900000"],
    [d.pendapatan, "100000.50"],
  ]);
  const keluar = await catat("OUT", h(2), kas, [[d.beban, "250000"]], "listrik");
  await tx((t) => voidCash(t, A.ctx, "OUT", keluar.id, "dobel"));
  await catat("OUT", ini, d.rekening, [[d.beban, "40000"]], "air");
  const pindah = await catat("TRANSFER", h(1), kas, [[d.rekening, "500000"]], "setor");
  await catat("IN", ini, d.rekening, [[d.modal, "7000"]], "modal B", B);
  cek(
    "kas masuk: satu baris per perkiraan",
    await isi("kas-masuk", h(5), ini, ["Masuk ke", "Dari perkiraan", "Jumlah", "Keterangan"]),
    "A-BELI_TUNAI BELI_TUNAI/-MODAL Modal/900000/uji, A-BELI_TUNAI BELI_TUNAI/-LAIN Pendapatan lain/100000.5/uji",
  );
  cek(
    "kas masuk semua cabang",
    await isi("kas-masuk", h(5), ini, ["Cabang", "Jumlah"], { ket: "modal" }, [A, B]),
    "Cabang B/7000",
  );
  cek("kas keluar sampai kemarin", await isi("kas-keluar", h(5), h(1), ["Jumlah", "Keterangan"]), "250000/listrik");
  cek(
    "pembatalan mengurangi hari ini",
    await isi("kas-keluar", ini, ini, ["Jumlah", "Keterangan"]).then((x) => x.split(", ").sort().join(", ")),
    "-250000/Batal: dobel, 40000/air",
  );
  cek("saringan kas/bank", await isi("kas-keluar", h(5), ini, ["Jumlah"], { kas: String(d.rekening) }), "40000");
  cek(
    "transfer kas",
    await isi("kas-transfer", h(5), ini, ["Dari", "Ke", "Jumlah"]),
    "A-BELI_TUNAI BELI_TUNAI/-BANK Rekening/500000",
  );
  cek(
    "saringan transfer: asal, tujuan, dan kas lain",
    (
      await Promise.all(
        [kas, d.rekening, A.akun.JUAL_TUNAI].map((id) =>
          isi("kas-transfer", h(5), ini, ["Jumlah"], { kas: String(id) }),
        ),
      )
    ).join("|"),
    "500000|500000|",
  );
  await prisma.cashTransaction.update({
    where: { id: pindah.id },
    data: { date: new Date(startOfLocalDay(ini, TZ)!.getTime() - 30 * 60_000) },
  });
  cek(
    "23.30 tetap kemarin",
    `${await isi("kas-transfer", h(1), h(1), ["Tanggal"])}|${await isi("kas-transfer", ini, ini, ["Tanggal"])}`,
    `${h(1)}|`,
  );

  console.log("\n== Jurnal ==");
  const manual = await tx((t) =>
    postManual(
      t,
      A.ctx,
      parseManual({
        clientKey: randomUUID(),
        date: h(1),
        note: "penyusutan",
        isAdjustment: true,
        lines: [
          { accountId: d.beban, debit: "5000", credit: "0" },
          { accountId: d.modal, debit: "0", credit: "5000" },
        ],
      }),
    ),
  );
  const J = ["Jenis", "Perkiraan", "Debit", "Kredit"];
  cek(
    "jurnal manual",
    await isi("jurnal", h(1), h(1), J, { ket: "penyusutan" }),
    "Jurnal manual/Beban listrik/5000/0, Jurnal manual/Modal/0/5000",
  );
  await tx((t) => reverseJournalById(t, { branch: A.ctx.branch, id: manual.id, date: new Date() }));
  cek(
    "pembaliknya jurnal tersendiri",
    await isi("jurnal", ini, ini, J, { jenis: "MANUAL_VOID" }),
    "Pembalik jurnal manual/Beban listrik/0/5000, Pembalik jurnal manual/Modal/5000/0",
  );
  cek(
    "saringan perkiraan menampilkan seluruh jurnalnya",
    await isi("jurnal", h(3), h(3), ["Perkiraan", "Debit", "Kredit"], { akun: "Pendapatan lain" }),
    "BELI_TUNAI/1000000.5/0, Modal/0/900000, Pendapatan lain/0/100000.5",
  );
  cek(
    "cari nomor transaksi",
    (await isi("jurnal", h(5), ini, ["Nomor transaksi"], { nomor: pindah.number })).split(", ").length,
    2,
  );

  console.log("\n== Buku besar dan neraca saldo ==");
  const BB = ["Nomor jurnal", "Debit", "Kredit", "Saldo"];
  const kode = async (id: number) => (await prisma.account.findUniqueOrThrow({ where: { id } })).code;
  const tanpaNomor = (x: string) => x.replace(/\d+\/JUR\/[^/]+\/\d+/g, "J");
  cek(
    "kas: awal 750.000,5, transfer keluar, batal kas keluar",
    tanpaNomor(await isi("buku-besar", h(1), ini, BB, { akun: await kode(kas) })),
    "Saldo awal/-/-/750000.5, J/0/500000/250000.5, J/250000/0/500000.5, Saldo akhir/250000/500000/500000.5",
  );
  cek(
    "modal bertambah di kredit",
    tanpaNomor(await isi("buku-besar", h(1), ini, BB, { akun: await kode(d.modal) })),
    "Saldo awal/-/-/900000, J/0/5000/905000, J/5000/0/900000, Saldo akhir/5000/5000/900000",
  );
  cek(
    "modal dua cabang digabung, tanpa saldo awal",
    tanpaNomor(await isi("buku-besar", ini, ini, ["Cabang", ...BB], { akun: await kode(d.modal) }, [A, B])),
    "-/Saldo awal/-/-/905000, Cabang B/J/0/7000/912000, Cabang A/J/5000/0/907000, -/Saldo akhir/5000/7000/907000",
  );
  const semua = await konteks([A.ctx.branch.id], h(1), ini);
  const batas = async (ledgerAccounts: number[], akun = "") =>
    [
      ...new Set(
        (await lapor("akuntansi", "buku-besar", { ...semua, ledgerAccounts, values: { akun } })).baris.map(
          (b) => b.Kode,
        ),
      ),
    ].join();
  cek("buku besar dibatasi per role", await batas([d.modal]), await kode(d.modal));
  cek("akun lain tetap tertutup walau diketik", await batas([d.modal], await kode(kas)), "");
  cek("tanpa batas: lebih dari satu akun", (await batas([])).includes(","), true);
  const NS = ["Kode", "Awal debit", "Awal kredit", "Mutasi debit", "Mutasi kredit", "Akhir debit", "Akhir kredit"];
  cek(
    "neraca saldo cabang A",
    await isi("neraca-saldo", h(1), ini, NS),
    "-BANK/0/0/500000/40000/460000/0, -BEBAN/250000/0/45000/255000/40000/0, -LAIN/0/100000.5/0/0/0/100000.5, -MODAL/0/900000/5000/5000/0/900000, A-BELI_TUNAI/750000.5/0/250000/500000/500000.5/0",
  );
  cek("periode sebelum ada transaksi: kosong", await isi("neraca-saldo", h(9), h(8), NS), "");
  // pukul 23.30 waktu cabang tetap milik hari itu
  const batalKas = await prisma.journal.findFirstOrThrow({
    where: { refType: "KAS_KELUAR_VOID", refNo: keluar.number },
  });
  const geser = (date: Date) => prisma.journal.update({ where: { id: batalKas.id }, data: { date } });
  await geser(new Date(startOfLocalDay(ini, TZ)!.getTime() - 30 * 60_000));
  cek(
    "jurnal 23.30 masuk saldo kemarin",
    await isi("buku-besar", ini, ini, BB, { akun: await kode(kas) }),
    "Saldo awal/-/-/500000.5, Saldo akhir/0/0/500000.5",
  );
  await geser(batalKas.date);

  console.log("\n== Perkiraan ==");
  const akun = await lapor("akuntansi", "perkiraan", await konteks([A.ctx.branch.id], ini, ini));
  cek("semua akun tampil", akun.n, await prisma.account.count());
  cek(
    "tipe dan kas/bank",
    await isi("perkiraan", ini, ini, ["Kode", "Tipe", "Jenis", "Kas/bank", "Status"], { akun: `${P}-B` }),
    "-BANK/Aktiva/Detail/Ya/Aktif, -BEBAN/Biaya/Detail/Tidak/Aktif",
  );
  const pasif = await prisma.account.update({ where: { id: d.beban }, data: { active: false } });
  cek(
    "saringan nonaktif",
    await isi("perkiraan", ini, ini, ["Kode"], { akun: pasif.code, status: "nonaktif" }),
    "-BEBAN",
  );

  console.log("\n== Laba rugi, neraca, neraca lajur ==");
  await beli(d, A, "20000", null, h(2)); // 10 pcs @ 2.000, hutang
  await jual(d, A, "50000", "50000", h(1)); // tunai, HPP 20.000
  const LR = ["Perkiraan", "Jumlah"];
  cek(
    "laba rugi: 150.000,5 - 20.000 - 40.000",
    await isi("laba-rugi", h(5), ini, LR),
    "Pendapatan/-, Pendapatan lain/100000.5, ITEM_JUAL/50000, Jumlah pendapatan/150000.5, HPP/-, ITEM_HPP/20000, Jumlah HPP/20000, Laba (rugi) kotor/130000.5, Biaya/-, Beban listrik/40000, Jumlah biaya/40000, Laba (rugi) usaha/90000.5, Pendapatan Lain/-, Jumlah pendapatan lain/0, Biaya Lain/-, Jumlah biaya lain/0, Laba (rugi) bersih/90000.5",
  );
  cek(
    "neraca hari ini: 1.010.000,5 di kedua sisi",
    await isi("neraca", ini, ini, LR),
    "Aktiva/-, Rekening/460000, BELI_TUNAI/500000.5, JUAL_TUNAI/50000, Jumlah aktiva/1010000.5, Kewajiban/-, BELI_KREDIT/20000, Jumlah kewajiban/20000, Modal/-, Modal/900000, Laba (rugi) tahun berjalan/90000.5, Jumlah modal/990000.5, Jumlah kewajiban dan modal/1010000.5",
  );
  const pasangan = (...k: string[]) => k.flatMap((x) => [`${x} debit`, `${x} kredit`]);
  const lajur = (
    await isi("neraca-lajur", h(5), h(1), [
      "Perkiraan",
      ...pasangan("Neraca saldo", "Penyesuaian", "Disesuaikan", "Laba rugi", "Neraca"),
    ])
  ).split(", ");
  cek(
    "neraca lajur sampai kemarin: penyesuaian beban 5.000, rugi 124.999,5",
    lajur.filter((x) => /Beban|Modal|Rugi|JUAL_TUNAI/.test(x)).join(", "),
    "Beban listrik/250000/0/5000/0/255000/0/255000/0/0/0, Modal/0/900000/0/5000/0/905000/0/0/0/905000, JUAL_TUNAI/50000/0/0/0/50000/0/0/0/50000/0, Rugi bersih/0/0/0/0/0/0/0/124999.5/124999.5/0",
  );

  // tanggal dokumen yang tadi digeser langsung di database dikembalikan supaya sama dengan jurnalnya
  await prisma.cashTransaction.update({ where: { id: pindah.id }, data: { date: startOfLocalDay(h(1), TZ)! } });
  for (const [nama, c, dari, sampai] of [
    ["cabang A", [A], h(5), ini],
    ["semua cabang", [A, B], h(5), ini],
    ["hari ini saja", [A, B], ini, ini],
  ] as const)
    cek(
      `${nama}: laporan kas dan jurnal = buku besar`,
      (
        await kasJurnalTidakCocok(
          await konteks(
            c.map((x) => x.ctx.branch.id),
            dari,
            sampai,
          ),
        )
      ).join("; "),
      "",
    );
  for (const [nama, c, dari] of [
    ["cabang A", [A], h(1)],
    ["semua cabang", [A, B], h(2)],
  ] as const)
    cek(
      `${nama}: buku besar dan neraca saldo = jurnal`,
      (
        await bukuTidakCocok(
          await konteks(
            c.map((x) => x.ctx.branch.id),
            dari,
            ini,
          ),
        )
      ).join("; "),
      "",
    );
  for (const [nama, c, dari, sampai] of [
    ["cabang A", [A], h(5), ini],
    ["semua cabang", [A, B], h(1), ini],
    ["sampai kemarin", [A, B], h(5), h(1)],
  ] as const)
    cek(
      `${nama}: laba rugi, neraca, neraca lajur = jurnal`,
      (
        await labaNeracaTidakCocok(
          await konteks(
            c.map((x) => x.ctx.branch.id),
            dari,
            sampai,
          ),
        )
      ).join("; "),
      "",
    );
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P).catch((e) => {
      hitung.gagal++;
      console.error(e);
    });
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
    await prisma.$disconnect();
  });
