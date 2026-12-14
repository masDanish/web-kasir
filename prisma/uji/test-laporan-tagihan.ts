// Uji laporan hutang dan piutang (Modul 11): posisi per tanggal, umur dari jatuh tempo, dan buku besar di setiap tanggal.
//   npx tsx prisma/uji/test-laporan-tagihan.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { parseOpeningDebt, postOpeningDebt, voidOpeningDebt } from "../../src/lib/accounting/opening-balance";
import { parseSettlement, postSettlement, voidSettlement, type Side } from "../../src/lib/accounting/settlement";
import { localDate, startOfLocalDay } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { loadReturnable, postReturn, quoteReturn } from "../../src/lib/purchase/purchase-return";
import { addDays } from "../../src/lib/stock/stock-card";
import { konteks, lapor, tagihanTidakCocok } from "./periksa-laporan";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, tx } from "./uji-stok-data";

const P = "UJILT";

async function main() {
  const d = await siapkanKeuangan(P);
  const { A, B } = d;
  const ini = localDate(new Date(), A.ctx.branch.timezone);
  const h = (n: number) => addDays(ini, -n)!;
  const pihak = (side: Side) => (side === "hutang" ? d.supplier : d.pelanggan);
  const lama = (side: Side, externalNo: string, date: string, dueDate: string, total: string) =>
    tx((t) =>
      postOpeningDebt(
        t,
        A.ctx,
        side,
        parseOpeningDebt({ clientKey: randomUUID(), partyId: pihak(side), externalNo, date, dueDate, total }, side),
      ),
    );
  const bayar = (side: Side, date: string, lines: { documentId: number; amount: string; discount: string }[]) =>
    tx((t) =>
      postSettlement(
        t,
        A.ctx,
        side,
        parseSettlement(
          {
            clientKey: randomUUID(),
            partyId: pihak(side),
            date,
            lines,
            money: { method: "CASH", amount: String(lines.reduce((s, l) => s + Number(l.amount), 0)) },
          },
          side,
        ),
      ),
    );

  // faktur lama di setiap batas umur; jumlahnya sengaja berbeda-beda supaya salah kelompok langsung terlihat
  const batas = [
    [0, 1],
    [1, 10],
    [30, 100],
    [31, 1000],
    [60, 10000],
    [61, 100000],
    [90, 1000000],
    [91, 10000000],
  ];
  for (const [telat, nilai] of batas) await lama("piutang", `L${telat}`, h(120), h(telat), String(nilai));
  const umur = async (side: Side, tanggal: string, cabang = [A.ctx.branch.id]) =>
    (await lapor("hutang-piutang", `${side}-umur`, await konteks(cabang, tanggal, tanggal))).baris
      .map((b) =>
        Object.entries(b)
          .filter(([k]) => /hari|tempo|Total|faktur/.test(k))
          .map(([, v]) => Number(v))
          .join("/"),
      )
      .join();
  cek("umur piutang di setiap batas", await umur("piutang", ini), "8/1/110/11000/1100000/10000000/11111111");
  // sebulan lalu semuanya 30 hari lebih muda
  cek("umur piutang 30 hari lalu", await umur("piutang", h(30)), "8/111/11000/1100000/10000000/0/11111111");
  cek("sebelum dicatat", await umur("piutang", h(121)), "");

  // hutang 40 hari lalu 50.000, dibayar 20 hari lalu 20.000 + potongan 1.000, retur hari ini 10.000, pelunasan batal hari ini
  const f = await beli(d, A, "50000", null, h(40));
  const b1 = await bayar("hutang", h(20), [{ documentId: f.id, amount: "20000", discount: "1000" }]);
  const b2 = await bayar("hutang", h(10), [{ documentId: f.id, amount: "5000", discount: "0" }]);
  // dibuat sebelum retur, karena faktur bertanggal mundur ditolak setelah ada pengeluaran
  await beli(d, A, "7000", "7000", h(5));
  const batal = await beli(d, A, "3000", null, h(5));
  const inv = await loadReturnable(prisma, A.ctx.branch.id, f.id);
  const lines = [{ sourceLineId: inv.lines[0].id, qty: "2" }];
  cek("retur memotong hutang", quoteReturn(inv, lines).offset.toString(), "10000");
  await tx((t) =>
    postReturn(
      t,
      A.ctx,
      { clientKey: randomUUID(), invoiceId: f.id, warehouseId: A.gudang[0], lines, note: null },
      null,
    ),
  );
  await tx((t) => voidSettlement(t, A.ctx, "hutang", b1.id, "salah catat"));
  const sisa = async (side: Side, tanggal: string, values: Record<string, string> = {}, cabang = [A.ctx.branch.id]) =>
    (await lapor("hutang-piutang", `${side}-beredar`, { ...(await konteks(cabang, tanggal, tanggal)), values })).baris
      .map((b) => `${Number(b["Sudah lunas"])}/${Number(b[side === "hutang" ? "Sisa hutang" : "Sisa piutang"])}`)
      .join();
  const riwayat: string[] = [];
  for (const n of [41, 40, 21, 20, 10, 1, 0]) riwayat.push(`${n}:${await sisa("hutang", h(n), { nomor: f.number })}`);
  cek(
    "hutang per tanggal: lunas/sisa",
    riwayat.join(" "),
    "41: 40:0/50000 21:0/50000 20:21000/29000 10:26000/24000 1:26000/24000 0:15000/35000",
  );
  cek("pembayaran kedua masih berlaku", b2.amount.toString(), "5000");

  // faktur lunas tunai tidak beredar; faktur yang batal hari ini masih beredar kemarin
  await tx((t) => voidInvoice(t, A.ctx, batal.id, "salah"));
  const lamaBatal = await lama("hutang", "L-batal", h(5), h(5), "900");
  await tx((t) => voidOpeningDebt(t, A.ctx, "hutang", lamaBatal.id, "salah"));
  cek("kemarin memuat yang batal hari ini", await sisa("hutang", h(1)), "26000/24000,0/3000,0/900");
  cek("hari ini tidak", await sisa("hutang", ini), "15000/35000");

  // jatuh tempo dihitung menurut hari di zona waktu cabang, dan pelunasan pukul 23.30 masuk hari itu
  const j = await jual(d, B, "8000", null, h(3));
  await prisma.branch.update({ where: { id: B.ctx.branch.id }, data: { timezone: "Asia/Jayapura" } });
  const tz = "Asia/Jayapura";
  await prisma.document.update({ where: { id: j.id }, data: { dueDate: startOfLocalDay(h(2), tz)! } });
  const telat = async (tanggal: string) =>
    (await lapor("hutang-piutang", "piutang-beredar", await konteks([B.ctx.branch.id], tanggal, tanggal))).baris
      .map((b) => `${b["Jatuh tempo"]}/${b["Terlambat (hari)"]}`)
      .join();
  cek(
    "terlambat: hari jatuh tempo, sehari, dua hari",
    [await telat(h(2)), await telat(h(1)), await telat(ini)].join(" "),
    `${h(2)}/0 ${h(2)}/1 ${h(2)}/2`,
  );
  const bJ = { ...B.ctx, branch: { ...B.ctx.branch, timezone: tz } };
  const p = await tx((t) =>
    postSettlement(
      t,
      bJ,
      "piutang",
      parseSettlement(
        {
          clientKey: randomUUID(),
          partyId: d.pelanggan,
          date: h(1),
          lines: [{ documentId: j.id, amount: "3000", discount: "0" }],
          money: { method: "CASH", amount: "3000" },
        },
        "piutang",
      ),
    ),
  );
  await prisma.payment.update({
    where: { id: p.id },
    data: { date: new Date(startOfLocalDay(ini, tz)!.getTime() - 30 * 60_000) },
  });
  cek(
    "pelunasan 23.30",
    `${await sisa("piutang", h(2), {}, [B.ctx.branch.id])} ${await sisa("piutang", h(1), {}, [B.ctx.branch.id])}`,
    "0/8000 3000/5000",
  );

  // saringan
  const n = async (values: Record<string, string>) =>
    (await lapor("hutang-piutang", "piutang-beredar", { ...(await konteks([A.ctx.branch.id], ini, ini)), values })).n;
  cek("lewat/belum jatuh tempo", `${await n({ tempo: "lewat" })}/${await n({ tempo: "belum" })}`, "7/1");
  cek("cari nomor faktur lama", await n({ nomor: "l91" }), 1);
  await prisma.customer.create({ data: { code: `${P}-P2`, name: `Mirip ${P}-P` } });
  cek(
    "kode persis hanya pihak itu, sebagian mencari",
    `${await n({ pihak: `${P}-P` })}/${await n({ pihak: `${P}-P2` })}/${await n({ pihak: "Pelanggan u" })}`,
    "8/0/8",
  );

  // mutasi dan buku bantu hutang: 30 hari lalu sampai kemarin, dan hari ini
  const ringkas = async (
    slug: string,
    dari: string,
    sampai: string,
    kolom: string[],
    values: Record<string, string> = {},
  ) =>
    (await lapor("hutang-piutang", slug, { ...(await konteks([A.ctx.branch.id], dari, sampai)), values })).baris
      .map((b) => kolom.map((k) => (/^-?[0-9.]+$/.test(b[k] ?? "") ? Number(b[k]) : (b[k] ?? "-"))).join("/"))
      .join(", ");
  const KOLOM = ["Saldo awal", "Faktur", "Pembayaran", "Potongan", "Retur", "Saldo akhir"];
  cek(
    "mutasi hutang 30 hari lalu sampai kemarin",
    await ringkas("hutang-mutasi", h(30), h(1), KOLOM),
    "50000/3900/25000/1000/0/27900",
  );
  cek(
    "mutasi hutang hari ini",
    await ringkas("hutang-mutasi", ini, ini, KOLOM),
    "27900/-3900/-20000/-1000/10000/35000",
  );
  cek("mutasi sebelum ada hutang", await ringkas("hutang-mutasi", h(60), h(50), KOLOM), "");
  cek(
    "mutasi: pihak tanpa kejadian tetap tampil bila bersaldo",
    await ringkas("hutang-mutasi", h(39), h(30), KOLOM),
    "50000/0/0/0/0/50000",
  );
  cek(
    "buku bantu 30 hari lalu sampai kemarin",
    await ringkas("hutang-buku", h(30), h(1), ["Jenis", "Faktur", "Bertambah", "Berkurang", "Saldo"]),
    `-/-/-/-/50000, Pembayaran/${f.number}/0/21000/29000, Pembayaran/${f.number}/0/5000/24000, Faktur/${batal.number}/3000/0/27000, Faktur lama/L-batal/900/0/27900`,
  );
  cek(
    "pembayaran hutang",
    await ringkas("hutang-pembayaran", h(30), ini, ["Nomor", "Uang", "Potongan", "Hutang lunas", "Keterangan"]),
    `${b1.number}/20000/1000/21000/-, ${b2.number}/5000/0/5000/-, ${b1.number}-V/-20000/-1000/-21000/Batal: salah catat`,
  );
  cek("pembayaran: saringan cara", await ringkas("hutang-pembayaran", h(30), ini, ["Nomor"], { cara: "TRANSFER" }), "");
  for (const [dari, sampai] of [
    [h(121), ini],
    [h(40), h(20)],
    [h(19), h(3)],
    [h(2), h(1)],
    [ini, ini],
  ])
    cek(
      `periode ${dari}..${sampai}: laporan = buku besar`,
      (await tagihanTidakCocok(await konteks([A.ctx.branch.id, B.ctx.branch.id], dari, sampai))).join("; "),
      "",
    );

  for (const t of [h(121), h(40), h(21), h(20), h(10), h(5), h(3), h(1), ini])
    cek(
      `per ${t}: laporan = buku besar`,
      (await tagihanTidakCocok(await konteks([A.ctx.branch.id, B.ctx.branch.id], t, t))).join("; "),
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
