// Uji saldo awal perkiraan, hutang, dan piutang (Modul 9 Tugas 5). Cabang uji UJI10S, dihapus otomatis.   npx tsx prisma/uji/test-saldo-awal.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { localDate } from "../../src/lib/core/dates";
import {
  currentOpening,
  linkedOpeningBalances,
  parseOpening,
  previousOpenings,
  parseOpeningDebt,
  postOpeningDebt,
  saveAccountOpening,
  voidOpeningDebt,
} from "../../src/lib/accounting/opening-balance";
import { prisma } from "../../src/lib/core/prisma";
import { payableOf } from "../../src/lib/purchase/purchase-invoice";
import { customerReceivable, receivableOf } from "../../src/lib/sales/receivable";
import {
  openBills,
  parseSettlement,
  postSettlement,
  voidSettlement,
  type Side,
} from "../../src/lib/accounting/settlement";
import { jual, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, saldo, tolak, tx } from "./uji-stok-data";

const P = "UJI10S";
async function main() {
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const A = c.ctx.branch.id;
  const hariIni = localDate(new Date(), c.ctx.branch.timezone);
  const kas = c.akun.BELI_TUNAI;
  const aktif = async () => (await currentOpening(prisma, A))?.id ?? null;
  const isi = (lines: [number, string, string][], o: object = {}) => ({
    clientKey: randomUUID(),
    date: "2026-01-01",
    seen: null,
    lines: lines.map(([accountId, debit, credit]) => ({ accountId, debit, credit })),
    ...o,
  });
  const simpan = (raw: object, k = c) => tx((t) => saveAccountOpening(t, k.ctx, parseOpening(raw)));
  const utang = (side: Side, o: object = {}) => ({
    clientKey: randomUUID(),
    partyId: side === "hutang" ? d.supplier : d.pelanggan,
    externalNo: "LAMA-1",
    date: "2026-03-10",
    dueDate: "",
    total: "75000",
    note: "",
    ...o,
  });
  const catat = (side: Side, raw: object) => tx((t) => postOpeningDebt(t, c.ctx, side, parseOpeningDebt(raw, side)));
  const bayar = (side: Side, id: number, amount: string) =>
    tx((t) =>
      postSettlement(
        t,
        c.ctx,
        side,
        parseSettlement(
          {
            clientKey: randomUUID(),
            partyId: side === "hutang" ? d.supplier : d.pelanggan,
            date: hariIni,
            money: { method: "CASH", amount },
            lines: [{ documentId: id, amount, discount: "0" }],
          },
          side,
        ),
      ),
    );
  try {
    const raw = isi([
      [kas, "1000000", "0"],
      [d.modal, "0", "800000"],
    ]);
    const s1 = await simpan(raw);
    cek(
      "selisih ke akun penyeimbang",
      `${s1.difference} ${await saldo(A, kas)} ${await saldo(A, d.modal)} ${await saldo(A, c.akun.HISTORICAL)}`,
      "200000 1000000.00 -800000.00 -200000.00",
    );
    cek(
      "simpan ulang dengan kunci sama tidak dobel",
      `${(await simpan(raw)).journalId === s1.journalId} ${await saldo(A, kas)}`,
      "true 1000000.00",
    );
    await tolak("layar lama ditolak", () => simpan(isi([[kas, "5", "0"]])), "diubah orang lain");
    await simpan(
      isi(
        [
          [kas, "900000", "0"],
          [d.modal, "0", "900000"],
        ],
        { seen: await aktif(), date: "2026-02-01" },
      ),
    );
    cek(
      "ganti: yang lama hilang, selisih nol",
      `${await saldo(A, kas)} ${await saldo(A, d.modal)} ${await saldo(A, c.akun.HISTORICAL)}`,
      "900000.00 -900000.00 0.00",
    );
    const lama = await previousOpenings(prisma, A);
    cek(
      "Cek Saldo Awal Sebelumnya: yang diganti saja, tanggalnya tetap",
      lama.map((x) => `${x.id === s1.journalId} ${localDate(x.date, c.ctx.branch.timezone)}`).join(),
      "true 2026-01-01",
    );
    cek(
      "hanya satu yang berlaku",
      await prisma.journal.count({ where: { branchId: A, refType: "SALDO_AWAL", reversedBy: null } }),
      1,
    );
    const balik = await prisma.journal.findFirstOrThrow({ where: { branchId: A, refType: "SALDO_AWAL_VOID" } });
    cek(
      "pembalik bertanggal sama dengan saldo awal yang lama",
      localDate(balik.date, c.ctx.branch.timezone),
      "2026-01-01",
    );
    const seen = await aktif();
    const dua = await Promise.allSettled([
      simpan(isi([[kas, "1", "0"]], { seen })),
      simpan(isi([[kas, "2", "0"]], { seen })),
    ]);
    cek("dua orang menyimpan serentak: satu ditolak", dua.filter((x) => x.status === "fulfilled").length, 1);
    for (const [key, pesan] of [
      ["BELI_KREDIT", "hutang"],
      ["JUAL_KREDIT", "piutang"],
      ["ITEM_PERS", "persediaan"],
      ["HISTORICAL", "penyeimbang"],
    ]) {
      await tolak(`akun ${pesan}`, async () => simpan(isi([[c.akun[key], "1", "0"]], { seen: await aktif() })), pesan);
    }
    await tolak("debit dan kredit sekaligus", () => simpan(isi([[kas, "1", "1"]])), "debit atau kredit saja");
    await tolak(
      "akun dobel",
      () =>
        simpan(
          isi([
            [kas, "1", "0"],
            [kas, "1", "0"],
          ]),
        ),
      "dua kali",
    );
    await tolak(
      "tanggal besok",
      async () => simpan(isi([[kas, "1", "0"]], { seen: await aktif(), date: "2099-01-01" })),
      "melewati hari ini",
    );
    await simpan(isi([], { seen: await aktif() }));
    cek("dikosongkan", `${await saldo(A, kas)} ${await aktif()}`, "0.00 null");
    await tolak("kosong dari awal", () => simpan(isi([])), "Belum ada saldo");
    await simpan(isi([[kas, "10", "0"]]), d.B);
    cek("cabang lain terpisah", `${await saldo(A, kas)} ${await saldo(d.B.ctx.branch.id, kas)}`, "0.00 10.00");

    // hutang
    await prisma.supplier.update({ where: { id: d.supplier }, data: { creditDays: 30 } });
    const r1 = utang("hutang");
    const h = await Promise.all([1, 2, 3].map(() => catat("hutang", r1)));
    cek(
      "simpan ganda: satu dokumen",
      `${new Set(h.map((x) => x.id)).size} ${await saldo(A, c.akun.BELI_KREDIT)} ${await saldo(A, c.akun.HISTORICAL)}`,
      "1 -75000.00 75000.00",
    );
    cek(
      "saldo hutang terhubung ke panel Saldo Awal Perkiraan",
      String((await linkedOpeningBalances(prisma, A, [c.akun.BELI_KREDIT])).get(c.akun.BELI_KREDIT)),
      "-75000",
    );
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: h[0].id } });
    cek(
      "jatuh tempo dari lama kredit supplier",
      `${localDate(doc.dueDate!, c.ctx.branch.timezone)} ${/SAH/.test(doc.number)}`,
      "2026-04-09 true",
    );
    await tolak(
      "nomor faktur lama yang sama",
      () => catat("hutang", utang("hutang", { externalNo: "lama-1" })),
      "sudah dicatat",
    );
    await bayar("hutang", doc.id, "25000");
    cek("dibayar sebagian lewat pembayaran hutang", (await payableOf(prisma, doc.id)).balance, "50000");
    cek(
      "muncul di daftar tagihan",
      (await openBills(prisma, "hutang", { branchId: A, take: 5 })).map((b) => `${b.externalNo} ${b.balance}`).join(),
      "LAMA-1 50000.00",
    );
    await tolak(
      "sudah dibayar: tidak bisa dibatalkan",
      () => tx((t) => voidOpeningDebt(t, c.ctx, "hutang", doc.id, "uji")),
      "sudah dibayar",
    );

    // piutang
    const p = await catat("piutang", utang("piutang", { total: "60000", dueDate: "2026-05-01" }));
    cek(
      "piutang masuk limit kredit",
      `${(await customerReceivable(prisma, d.pelanggan)).toFixed(2)} ${await saldo(A, c.akun.JUAL_KREDIT)}`,
      "60000.00 60000.00",
    );
    await prisma.customer.update({ where: { id: d.pelanggan }, data: { creditLimit: "65000" } });
    await tolak("faktur baru melewati limit karena saldo awal", () => jual(d, c, "10000"), "Melebihi limit kredit");
    const bp = await bayar("piutang", p.id, "60000");
    cek("piutang lunas", (await receivableOf(prisma, p.id)).balance, "0");
    await tx((t) => voidSettlement(t, c.ctx, "piutang", bp.id, "uji batal"));
    await tx((t) => voidOpeningDebt(t, c.ctx, "piutang", p.id, "uji batal"));
    cek(
      "pelunasan dan saldo awal dibatalkan",
      `${await saldo(A, c.akun.JUAL_KREDIT)} ${(await customerReceivable(prisma, d.pelanggan)).toFixed(2)}`,
      "0.00 0.00",
    );
    await catat("piutang", utang("piutang", { total: "1" }));
    cek("nomor lama boleh dicatat lagi setelah batal", await saldo(A, c.akun.JUAL_KREDIT), "1.00");
    await tolak("tanpa nomor lama", () => catat("piutang", utang("piutang", { externalNo: " " })), "nomor faktur lama");
    await tolak("sisa nol", () => catat("piutang", utang("piutang", { total: "0", externalNo: "X" })), "lebih dari 0");
    await tolak(
      "jatuh tempo sebelum tanggal",
      () => catat("piutang", utang("piutang", { externalNo: "X", dueDate: "2026-01-01" })),
      "Jatuh tempo",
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
