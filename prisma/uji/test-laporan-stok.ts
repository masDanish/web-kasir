// Uji laporan persediaan (Modul 11): item masuk, keluar, tukar poin, dan transfer, dihitung manual dan dicocokkan dengan buku besar.
//   npx tsx prisma/uji/test-laporan-stok.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { localDate, startOfLocalDay } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { adjustPoints } from "../../src/lib/points/points";
import { parseRedeem, postRedeem, saveReward } from "../../src/lib/points/redeem";
import {
  parseStockDraft,
  postItemIn,
  postItemOut,
  saveStockDraft,
  voidStockDoc,
  type FormType,
} from "../../src/lib/stock/stock-doc";
import { postTransfer, receiveTransfer, rejectTransfer } from "../../src/lib/stock/stock-send";
import { addDays } from "../../src/lib/stock/stock-card";
import { konteks, lapor, persediaanTidakCocok } from "./periksa-laporan";
import { bersihkan, cek, hitung, siapkan, tx } from "./uji-stok-data";

const P = "UJILS";
const TZ = "Asia/Jakarta";

async function main() {
  const d = await siapkan(P);
  const { A, B } = d;
  const [a, b] = d.barang;
  const ini = localDate(new Date(), TZ);
  const h = (n: number) => addDays(ini, -n)!;
  type Baris = [unit: number, qty: string, cost?: string];
  const simpan = (
    c: typeof A,
    type: FormType,
    warehouseId: number,
    date: string,
    lines: Baris[],
    toWarehouseId?: number,
  ) =>
    tx((t) =>
      saveStockDraft(t, c.ctx, type, {
        id: null,
        clientKey: randomUUID(),
        input: parseStockDraft(
          {
            warehouseId,
            toWarehouseId,
            date,
            note: "uji",
            lines: lines.map(([itemUnitId, qty, cost]) => ({ itemUnitId, qty, cost: cost ?? "0" })),
          },
          type,
        ),
      }),
    );
  const isi = async (
    slug: string,
    dari: string,
    sampai: string,
    kolom: string[],
    values: Record<string, string> = {},
    cabang = [A],
  ) =>
    (
      await lapor("persediaan", slug, {
        ...(await konteks(
          cabang.map((c) => c.ctx.branch.id),
          dari,
          sampai,
        )),
        values,
      })
    ).baris
      .map((x) => kolom.map((k) => (/^-?[0-9.]+$/.test(x[k] ?? "") ? Number(x[k]) : (x[k] ?? "-"))).join("/"))
      .join(", ")
      .replaceAll(`${P}-`, "");

  // masuk 3 hari lalu: 2 dus isi 12 @ 12.000 dan 10 pcs @ 333,33; yang kedua hari ini lalu dibatalkan
  const m1 = await simpan(A, "ITEM_IN", A.gudang[0], h(3), [
    [a.dus, "2", "12000"],
    [b.pcs, "10", "333.33"],
  ]);
  await tx((t) => postItemIn(t, A.ctx, m1.id));
  const m2 = await simpan(A, "ITEM_IN", A.gudang[1], h(2), [[a.pcs, "5", "2000"]]);
  await tx((t) => postItemIn(t, A.ctx, m2.id));
  await tx((t) => voidStockDoc(t, A.ctx, "ITEM_IN", m2.id, "salah gudang"));
  await simpan(A, "ITEM_IN", A.gudang[0], ini, [[a.pcs, "99", "1"]]); // draf tidak ikut
  const KOLOM = ["Kode barang", "Jumlah", "Satuan", "Harga pokok", "Nilai"];
  cek(
    "item masuk 3 hari lalu",
    await isi("item-masuk", h(3), h(3), KOLOM),
    "A/2/dus/12000/24000, B/10/pcs/333.33/3333.3",
  );
  cek(
    "item masuk sampai kemarin memuat yang batal hari ini",
    await isi("item-masuk", h(2), h(1), KOLOM),
    "A/5/pcs/2000/10000",
  );
  cek(
    "pembatalannya hari ini",
    await isi("item-masuk", ini, ini, [...KOLOM, "Keterangan"]),
    "A/-5/pcs/2000/-10000/Batal: salah gudang",
  );

  // keluar 1 dus + 5 pcs @ 1.000 per pcs; tukar poin 2 pcs B
  const k1 = await simpan(A, "ITEM_OUT", A.gudang[0], h(1), [
    [a.dus, "1"],
    [a.pcs, "5"],
  ]);
  await tx((t) => postItemOut(t, A.ctx, k1.id));
  const pelanggan = (await prisma.customer.create({ data: { code: `${P}-P`, name: "Pelanggan uji" } })).id;
  await tx((t) =>
    adjustPoints(t, A.ctx, { customerId: pelanggan, points: 100, note: "awal", clientKey: randomUUID() }),
  );
  await tx((t) => saveReward(t, { itemUnitId: b.pcs, points: 10 }));
  await tx((t) =>
    postRedeem(
      t,
      A.ctx,
      parseRedeem({
        clientKey: randomUUID(),
        customerId: pelanggan,
        warehouseId: A.gudang[0],
        expectedPoints: 20,
        lines: [{ itemUnitId: b.pcs, qty: 2 }],
      }),
    ),
  );
  cek(
    "item keluar",
    await isi("item-keluar", h(1), ini, ["Jenis", ...KOLOM]),
    "Item keluar/A/1/dus/12000/12000, Item keluar/A/5/pcs/1000/5000, Tukar poin/B/2/pcs/333.33/666.66",
  );
  cek("hanya tukar poin", await isi("item-keluar", h(1), ini, ["Nilai"], { macam: "POINT_REDEEM" }), "666.66");

  // transfer: dalam cabang 1 pcs, ke cabang B 2 pcs (diterima), 3 pcs (di jalan), 1 pcs (ditolak). Sisa A = 7 pcs @ 1.000
  const pindah = async (qty: string, ke: number) => {
    const x = await simpan(A, "TRANSFER", A.gudang[0], ini, [[a.pcs, qty]], ke);
    await tx((t) => postTransfer(t, A.ctx, x.id));
    return x;
  };
  await pindah("1", A.gudang[1]);
  const t2 = await pindah("2", B.gudang[0]);
  const t3 = await pindah("3", B.gudang[0]);
  const t4 = await pindah("1", B.gudang[0]);
  await tx((t) => receiveTransfer(t, B.ctx, t2.id));
  await tx((t) => rejectTransfer(t, B.ctx, t4.id, "rusak"));
  const T = ["Dari", "Ke", "Jumlah", "Nilai", "Status", "Diterima"];
  const kirim = "Gudang 1 (Cabang A)/Gudang 3 (Cabang B)";
  const harap = [
    `Gudang 1/Gudang 2/1/1000/Selesai/${ini}`,
    `${kirim}/2/2000/Selesai/${ini}`,
    `${kirim}/3/3000/Dalam perjalanan/-`,
    `${kirim}/1/1000/Dibatalkan atau ditolak/-`,
    `${kirim}/-1/-1000/Dibatalkan atau ditolak/-`,
  ];
  cek("transfer cabang pengirim", await isi("transfer", ini, ini, T), harap.join(", "));
  cek("transfer cabang penerima", await isi("transfer", ini, ini, T, {}, [B]), harap.slice(1).join(", "));
  cek("kedua cabang: tidak ganda", await isi("transfer", ini, ini, T, {}, [A, B]), harap.join(", "));
  const arah = async (values: Record<string, string>, c: typeof A) =>
    (await isi("transfer", ini, ini, ["Jumlah"], values, [c])).replaceAll(", ", " ");
  cek(
    "saringan arah: dalam, kirim, terima di A; terima di B",
    [
      await arah({ arah: "dalam" }, A),
      await arah({ arah: "kirim" }, A),
      await arah({ arah: "terima" }, A),
      await arah({ arah: "terima" }, B),
    ].join("|"),
    "1|2 3 1 -1||2 3 1 -1",
  );
  cek("saringan gudang tujuan", await arah({ gudang: String(A.gudang[1]) }, A), "1");
  cek("saringan status", await arah({ status: "JALAN" }, A), "3");

  // batas hari mengikuti cabang pengirim: pukul 23.30 WIB sudah besok di WIT
  await prisma.branch.update({ where: { id: B.ctx.branch.id }, data: { timezone: "Asia/Jayapura" } });
  const larut = new Date(startOfLocalDay(ini, TZ)!.getTime() - 30 * 60_000);
  await prisma.stockDocument.update({ where: { id: t3.id }, data: { date: larut } });
  const nilai = async (hari: string, c: (typeof A)[]) =>
    isi("transfer", hari, hari, ["Jumlah", "Tanggal"], { status: "JALAN" }, c);
  cek("23.30 menurut pengirim", await nilai(h(1), [A, B]), `3/${h(1)}`);
  cek("hanya penerima yang dipilih: hari penerima", await nilai(ini, [B]), `3/${ini}`);
  await prisma.branch.update({ where: { id: B.ctx.branch.id }, data: { timezone: TZ } });

  for (const [nama, c] of [
    ["cabang A", [A]],
    ["semua cabang", [A, B]],
  ] as const)
    cek(
      `${nama}: laporan = buku besar dan gudang transit`,
      (
        await persediaanTidakCocok(
          await konteks(
            c.map((x) => x.ctx.branch.id),
            h(5),
            ini,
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
