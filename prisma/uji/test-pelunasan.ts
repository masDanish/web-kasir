// Uji pelunasan hutang dan piutang (Modul 9 Tugas 3). Cabang uji UJI10L, dihapus otomatis.   npx tsx prisma/uji/test-pelunasan.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { payableOf, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { postReturn } from "../../src/lib/purchase/purchase-return";
import { customerReceivable, receivableOf } from "../../src/lib/sales/receivable";
import { voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import {
  clearGiro,
  openBills,
  parseSettlement,
  postSettlement,
  voidSettlement,
  type Side,
} from "../../src/lib/accounting/settlement";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { konteks, tagihanTidakCocok } from "./periksa-laporan";
import { bersihkan, cek, hitung, saldo, tolak, tx } from "./uji-stok-data";

const P = "UJI10L";

async function main() {
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const A = c.ctx.branch.id;
  const hariIni = localDate(new Date(), c.ctx.branch.timezone);
  const kemarin = localDate(new Date(Date.now() - 86_400_000), c.ctx.branch.timezone);
  type Baris = [number, string, string?][];
  const isi = (side: Side, baris: Baris, o: object = {}) => ({
    clientKey: randomUUID(),
    partyId: side === "hutang" ? d.supplier : d.pelanggan,
    date: hariIni,
    note: "",
    money: { method: "CASH", amount: baris.reduce((s, b) => s + Number(b[1]), 0).toFixed(2) },
    lines: baris.map(([documentId, amount, discount]) => ({ documentId, amount, discount: discount ?? "0" })),
    ...o,
  });
  const bayar = (side: Side, raw: object, k = c) =>
    tx((t) => postSettlement(t, k.ctx, side, parseSettlement(raw, side)));
  const batal = (side: Side, id: number, k = c) => tx((t) => voidSettlement(t, k.ctx, side, id, "uji batal"));
  const hutang = async (id: number) => (await payableOf(prisma, id)).balance.toFixed(2);
  const piutang = async (id: number) => (await receivableOf(prisma, id)).balance.toFixed(2);
  const akun = async (k: string) => saldo(A, c.akun[k]);

  try {
    // syarat selesai modul: 100.000 dibayar 40.000 = sisa 60.000
    const f1 = await beli(d, c, "100000");
    const f2 = await beli(d, c, "50000");
    const p1 = await bayar("hutang", isi("hutang", [[f1.id, "40000"]]));
    cek("faktur 100.000 dibayar 40.000: sisa", await hutang(f1.id), "60000.00");
    cek("buku besar hutang = sisa kedua faktur", await akun("BELI_KREDIT"), "-110000.00");
    cek("kas berkurang", await akun("BELI_TUNAI"), "-40000.00");
    // Kode Akun seperti iPOS: tunai dari akun kas pilihan, pembatalannya kembali ke akun yang sama
    const kas2 = await prisma.account.create({
      data: { code: `${P}-KAS2`, name: "Kas kecil 2", type: "ASSET", isCashBank: true },
    });
    const pk = await bayar(
      "hutang",
      isi("hutang", [[f1.id, "1000"]], { money: { method: "CASH", amount: "1000.00", cashAccountId: kas2.id } }),
    );
    cek(
      "kas pilihan berkurang, kas bawaan tetap",
      `${await saldo(A, kas2.id)} ${await akun("BELI_TUNAI")}`,
      "-1000.00 -40000.00",
    );
    await batal("hutang", pk.id);
    cek("batal: kas pilihan kembali", `${await saldo(A, kas2.id)} ${await hutang(f1.id)}`, "0.00 60000.00");
    cek("nomor memakai BH", /BH/.test(p1.number), true);
    await tolak(
      "melebihi sisa",
      () => bayar("hutang", isi("hutang", [[f1.id, "60000.01"]])),
      "melebihi sisa tagihan (60000.00)",
    );
    await tolak(
      "bayar + potongan melebihi sisa",
      () => bayar("hutang", isi("hutang", [[f1.id, "59999", "2"]])),
      "melebihi sisa",
    );
    await tolak(
      "satu faktur salah membatalkan semua",
      () =>
        bayar(
          "hutang",
          isi("hutang", [
            [f1.id, "1000"],
            [f2.id, "50001"],
          ]),
        ),
      "melebihi sisa",
    );
    cek("tidak ada yang tersimpan sebagian", await hutang(f1.id), "60000.00");

    // satu pembayaran banyak faktur, dengan potongan, lewat bank
    const p2 = await bayar(
      "hutang",
      isi(
        "hutang",
        [
          [f2.id, "48000", "2000"],
          [f1.id, "10000"],
        ],
        { money: { method: "TRANSFER", bankId: d.bank, reference: "TRX1", amount: "58000.00" } },
      ),
    );
    cek("banyak faktur: sisa", `${await hutang(f1.id)} ${await hutang(f2.id)}`, "50000.00 0.00");
    cek(
      "banyak faktur: hutang, bank, potongan",
      `${await akun("BELI_KREDIT")} ${await saldo(A, d.rekening)} ${await akun("HU_POT")}`,
      "-50000.00 -58000.00 -2000.00",
    );
    cek(
      "daftar tagihan terbuka",
      (await openBills(prisma, "hutang", { branchId: A, partyId: d.supplier, take: 10 }))
        .map((b) => `${b.id === f1.id} ${b.balance}`)
        .join(),
      "true 50000.00",
    );

    // simpan ganda dan serentak
    const raw = isi("hutang", [[f1.id, "5000"]]);
    const kembar = await Promise.all([1, 2, 3].map(() => bayar("hutang", raw)));
    cek(
      "simpan ganda: satu pembayaran",
      `${new Set(kembar.map((k) => k.id)).size} ${await hutang(f1.id)}`,
      "1 45000.00",
    );
    const balapan = await Promise.allSettled([1, 2].map(() => bayar("hutang", isi("hutang", [[f1.id, "30000"]]))));
    cek(
      "dua orang membayar serentak: satu ditolak",
      `${balapan.filter((x) => x.status === "fulfilled").length} ${await hutang(f1.id)}`,
      "1 15000.00",
    );
    const silang = await Promise.allSettled([
      bayar(
        "hutang",
        isi("hutang", [
          [f1.id, "1000"],
          [f2.id, "0", "0.01"],
        ]),
      ),
      bayar("hutang", isi("hutang", [[f1.id, "1000"]])),
    ]);
    cek("faktur lunas tidak bisa dibayar lagi", silang.filter((x) => x.status === "fulfilled").length, 1);

    // pembatalan
    await tolak(
      "faktur dengan pelunasan tidak bisa dibatalkan",
      () => tx((t) => voidInvoice(t, c.ctx, f2.id, "uji")),
      "sudah punya pelunasan",
    );
    await batal("hutang", p2.id);
    cek(
      "batal: sisa kembali",
      `${await hutang(f2.id)} ${await akun("HU_POT")} ${await saldo(A, d.rekening)}`,
      "50000.00 0.00 0.00",
    );
    await tolak("batal dua kali", () => batal("hutang", p2.id), "sudah dibatalkan");
    const p2v = await prisma.payment.findFirstOrThrow({ where: { reversesId: p2.id } });
    await tolak("pembalik tidak bisa dibatalkan", () => batal("hutang", p2v.id), "tidak ditemukan");
    await tolak(
      "kunci pembayaran yang sudah batal",
      () =>
        bayar("hutang", {
          ...isi("hutang", [[f2.id, "1"]]),
          clientKey: kembar[0].number && raw.clientKey,
          partyId: d.supplier,
        })
          .then(() => batal("hutang", kembar[0].id))
          .then(() => bayar("hutang", raw)),
      "sudah dibatalkan",
    );
    await tx((t) => voidInvoice(t, c.ctx, f2.id, "uji"));
    cek(
      "faktur bisa dibatalkan setelah pelunasannya batal",
      (await prisma.document.findUniqueOrThrow({ where: { id: f2.id } })).status,
      "VOID",
    );
    cek("pembalik tidak ikut dibalik", await prisma.paymentAllocation.count({ where: { documentId: f2.id } }), 2);
    await tolak(
      "faktur batal tidak bisa dibayar",
      () => bayar("hutang", isi("hutang", [[f2.id, "1"]])),
      "sudah dibatalkan",
    );

    // retur sesudah pelunasan memotong sisa dulu
    const f3 = await beli(d, c, "10000");
    await bayar("hutang", isi("hutang", [[f3.id, "7000"]]));
    const baris = (await prisma.documentLine.findFirstOrThrow({ where: { documentId: f3.id } })).id;
    const rb = await tx((t) =>
      postReturn(
        t,
        c.ctx,
        {
          clientKey: randomUUID(),
          invoiceId: f3.id,
          warehouseId: c.gudang[0],
          lines: [{ sourceLineId: baris, qty: "5" }],
          note: null,
        },
        { method: "CASH", bankId: null, reference: null, amount: "2000" },
      ),
    );
    cek(
      "retur 5.000: potong sisa 3.000, uang kembali 2.000",
      `${rb.offset} ${rb.refund} ${await hutang(f3.id)}`,
      "3000 2000 0.00",
    );

    // BG dan cek: sisa langsung berkurang, jurnal baru ada saat cair
    const f4 = await beli(d, c, "20000");
    const bg = (no: string | null, amount: string) => ({ method: "GIRO", bankId: d.bank, amount, reference: no });
    const cair = (side: Side, id: number, hari = hariIni, k = c) => tx((t) => clearGiro(t, k.ctx, side, id, hari));
    const bank = async () => (await saldo(A, d.rekening)).toString();
    const laporan = async () => (await tagihanTidakCocok(await konteks([A], hariIni, hariIni))).join("; ");
    await tolak(
      "BG tanpa nomor",
      () => bayar("hutang", isi("hutang", [[f4.id, "1"]], { money: bg("", "1.00") })),
      "nomor BG",
    );
    const [hutangAwal, bankAwal] = [await akun("BELI_KREDIT"), await bank()];
    const g1 = await bayar("hutang", isi("hutang", [[f4.id, "12000", "500"]], { money: bg("BG-1", "12000.00") }));
    cek("BG dicatat: sisa langsung berkurang", await hutang(f4.id), "7500.00");
    cek("BG belum cair: tanpa jurnal", `${await akun("BELI_KREDIT")} ${await bank()}`, `${hutangAwal} ${bankAwal}`);
    cek("laporan hutang = buku besar saat BG belum cair", await laporan(), "");
    await tolak("cair sebelum tanggal bayar", () => cair("hutang", g1.id, kemarin), "sebelum tanggal pembayaran");
    await tolak("cair di cabang lain", () => cair("hutang", g1.id, hariIni, d.B), "tidak ditemukan");
    await tolak("cair dari sisi piutang", () => cair("piutang", g1.id), "tidak ditemukan");
    await tolak("bukan BG", () => cair("hutang", p1.id), "bukan BG");
    const dobel = await Promise.allSettled([1, 2].map(() => cair("hutang", g1.id)));
    cek("cair ditekan dua kali: satu yang berlaku", dobel.filter((x) => x.status === "fulfilled").length, 1);
    cek(
      "BG cair: hutang dan bank dijurnal",
      `${Number(await akun("BELI_KREDIT")) - Number(hutangAwal)} ${Number(await bank()) - Number(bankAwal)}`,
      "12500 -12000",
    );
    cek("laporan hutang = buku besar sesudah cair", await laporan(), "");
    await batal("hutang", g1.id);
    cek(
      "BG cair dibatalkan: kembali seperti semula",
      `${await hutang(f4.id)} ${await akun("BELI_KREDIT")} ${await bank()}`,
      `20000.00 ${hutangAwal} ${bankAwal}`,
    );
    const g2 = await bayar("hutang", isi("hutang", [[f4.id, "20000"]], { money: bg("BG-2", "20000.00") }));
    const jurnalAwal = await prisma.journal.count({ where: { branchId: A } });
    await batal("hutang", g2.id);
    cek(
      "BG ditolak bank: sisa muncul lagi tanpa jurnal",
      `${await hutang(f4.id)} ${(await prisma.journal.count({ where: { branchId: A } })) - jurnalAwal}`,
      "20000.00 0",
    );
    await tolak("BG batal tidak bisa cair", () => cair("hutang", g2.id), "sudah dibatalkan");
    cek("laporan hutang = buku besar sesudah BG batal", await laporan(), "");
    const j4 = await jual(d, c, "15000");
    const g3 = await bayar("piutang", isi("piutang", [[j4.id, "15000"]], { money: bg("CEK-9", "15000.00") }));
    cek("cek dari pelanggan: piutang 0, buku besar belum", `${await piutang(j4.id)} ${await laporan()}`, "0.00 ");
    await cair("piutang", g3.id);
    cek("cek pelanggan cair", await laporan(), "");
    await batal("piutang", g3.id);
    await tx((t) => voidSalesInvoice(t, d.jualCtx(c), j4.id, "uji"));

    // batas cabang, pihak, tanggal, isian
    const b1 = await beli(d, d.B, "9000");
    await tolak("faktur cabang lain", () => bayar("hutang", isi("hutang", [[b1.id, "1"]])), "bukan milik");
    await tolak("pelunasan cabang lain", () => batal("hutang", p1.id, d.B), "tidak ditemukan");
    const j1 = await jual(d, c, "80000");
    // Kode Akun di Pembayaran Piutang iPOS: tunai masuk ke akun kas pilihan
    const pp = await bayar(
      "piutang",
      isi("piutang", [[j1.id, "500"]], { money: { method: "CASH", amount: "500.00", cashAccountId: kas2.id } }),
    );
    cek("piutang: kas pilihan bertambah", `${await saldo(A, kas2.id)} ${await piutang(j1.id)}`, "500.00 79500.00");
    await batal("piutang", pp.id);
    cek("piutang batal: kas pilihan kembali", `${await saldo(A, kas2.id)} ${await piutang(j1.id)}`, "0.00 80000.00");
    await tolak(
      "faktur jual lewat pembayaran hutang",
      () => bayar("hutang", isi("hutang", [[j1.id, "1"]])),
      "bukan milik",
    );
    await tolak(
      "tanggal sebelum faktur",
      () => bayar("piutang", isi("piutang", [[j1.id, "1"]], { date: kemarin })),
      "tidak boleh sebelum tanggal faktur",
    );
    await tolak(
      "tanggal besok",
      () => bayar("piutang", isi("piutang", [[j1.id, "1"]], { date: "2099-01-01" })),
      "melewati hari ini",
    );
    await tolak(
      "jumlah uang diubah di browser",
      () => bayar("piutang", isi("piutang", [[j1.id, "100"]], { money: { method: "CASH", amount: "1" } })),
      "tidak sama",
    );
    await tolak(
      "negatif",
      () => bayar("piutang", isi("piutang", [[j1.id, "-5"]], { money: { method: "CASH", amount: "5" } })),
      "tidak valid",
    );
    await tolak(
      "faktur kembar",
      () =>
        bayar(
          "piutang",
          isi("piutang", [
            [j1.id, "1"],
            [j1.id, "1"],
          ]),
        ),
      "dua kali",
    );
    await tolak(
      "hutang tidak menerima kartu",
      () =>
        bayar("hutang", isi("hutang", [[f1.id, "1"]], { money: { method: "QRIS", bankId: d.bank, amount: "1.00" } })),
      "Cara bayar",
    );

    // piutang
    const q1 = await bayar("piutang", isi("piutang", [[j1.id, "30000", "5000"]]));
    cek(
      "piutang: sisa faktur dan pelanggan",
      `${await piutang(j1.id)} ${(await customerReceivable(prisma, d.pelanggan)).toFixed(2)}`,
      "45000.00 45000.00",
    );
    cek(
      "piutang: buku besar, kas, potongan",
      `${await akun("JUAL_KREDIT")} ${await akun("JUAL_TUNAI")} ${await akun("PI_POT")}`,
      "45000.00 30000.00 5000.00",
    );
    await tolak(
      "faktur jual dengan pelunasan",
      () => tx((t) => voidSalesInvoice(t, d.jualCtx(c), j1.id, "uji")),
      "sudah punya pelunasan",
    );
    await batal("piutang", q1.id);
    cek(
      "piutang batal",
      `${await piutang(j1.id)} ${await akun("JUAL_KREDIT")} ${await akun("PI_POT")}`,
      "80000.00 80000.00 0.00",
    );
    await tx((t) => voidSalesInvoice(t, d.jualCtx(c), j1.id, "uji"));
    cek("piutang pelanggan nol", (await customerReceivable(prisma, d.pelanggan)).toFixed(2), "0.00");
    const r = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { journal: { branchId: A } },
    });
    cek("debit = kredit", r._sum.debit?.eq(r._sum.credit!), true);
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
