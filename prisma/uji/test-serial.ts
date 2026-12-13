// Uji mesin nomor seri (Modul 10): masuk, keluar, pindah, retur, pembatalan, dan dua penjualan bersamaan.
// Cabang uji UJI10S, dihapus otomatis.   npx tsx prisma/uji/test-serial.ts
import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";
import { liveHistory, readSerials, verifySerials } from "../../src/lib/stock/serial";
import { postStockIn, postStockOut, verifyBalances } from "../../src/lib/stock/stock";
import { postStockReturn, voidStock, voidStockReturn } from "../../src/lib/stock/stock-return";
import { postStockTransfer } from "../../src/lib/stock/stock-transfer";
import { barangBerseri, bersihkan, cek, hitung, seri, siapkan, stok, tolak, tx } from "./uji-stok-data";

const P = "UJI10S";

async function main() {
  // isian
  cek("rapikan isian", readSerials([" sn1 ", "", "SN2"], "Baris 1").join(), "SN1,SN2");
  for (const [nama, isi, pesan] of [
    ["kembar beda huruf", ["sn1", "SN1"], "lebih dari sekali"],
    ["berspasi", ["SN 1"], "tidak valid"],
    ["berkoma", ["SN1,SN2"], "tidak valid"],
    ["bukan teks", [1], "tidak valid"],
    ["terlalu panjang", ["X".repeat(51)], "tidak valid"],
  ] as const)
    await tolak(`isian ${nama}`, async () => readSerials(isi, "Baris 1"), pesan);
  const r = (refType: string, refNo: string) => ({ refType, refNo });
  cek(
    "riwayat berlaku",
    liveHistory([r("SALE", "1"), r("SALE", "2"), r("SALE_VOID", "2"), r("SALE", "3"), r("SALE_VOID", "3")]).length,
    1,
  );

  const d = await siapkan(P);
  const S = await barangBerseri(P);
  const { branch } = d.A.ctx;
  const [g1, g2] = d.A.gudang;
  let n = 0;
  const ref = (refType: string, refNo: string) => ({
    branch,
    refType,
    refNo: `${P}/${refNo}`,
    date: new Date(Date.now() + n++),
  });
  const masuk = (no: string, serials: string[], qty = String(serials.length), warehouseId = g1) =>
    tx((t) =>
      postStockIn(t, {
        ...ref("PURCHASE", no),
        lines: [{ itemId: S.id, warehouseId, qty, unitCost: "60000", serials }],
      }),
    );
  const keluar = (no: string, serials: string[], refType = "SALE", warehouseId = g1, qty = String(serials.length)) =>
    tx((t) => postStockOut(t, { ...ref(refType, no), lines: [{ itemId: S.id, warehouseId, qty, serials }] }));
  const batal = (refType: string, no: string) => tx((t) => voidStock(t, ref(refType, no)));
  const cocok = async (nama: string) =>
    cek(
      `${nama}: serial = stok`,
      (await verifySerials(prisma, [S.id])).length + (await verifyBalances(prisma, [S.id])).length,
      0,
    );

  // masuk
  await tolak("serial kurang", () => masuk("M0", ["A1"], "2"), "perlu 2 nomor seri, baru diisi 1");
  await tolak("tanpa serial", () => masuk("M0", [], "1"), "perlu 1 nomor seri");
  await tolak("jumlah pecahan", () => masuk("M0", ["A1"], "1.5"), "harus bulat");
  await tolak(
    "item biasa diberi serial",
    () =>
      tx((t) =>
        postStockIn(t, {
          ...ref("PURCHASE", "M0"),
          lines: [{ itemId: d.barang[0].id, warehouseId: g1, qty: "1", unitCost: "1", serials: ["X"] }],
        }),
      ),
    "tidak memakai nomor seri",
  );
  cek("yang ditolak tidak menyisakan serial", await prisma.itemSerial.count({ where: { itemId: S.id } }), 0);
  await masuk("M1", ["A1", "A2", "A3"]);
  cek("masuk", `${await seri(S.id, "A1")} stok ${await stok(S.id, g1)}`, `IN_STOCK ${P}-G1 stok 3`);
  await tolak("serial yang sama masuk lagi", () => masuk("M2", ["A4", "A2"]), "A2 sudah ada di stok");
  cek("A4 tidak ikut tersimpan", await seri(S.id, "A4"), "tidak ada");
  await cocok("masuk");

  // keluar
  await keluar("J1", ["A2"]);
  cek("terjual", await seri(S.id, "A2"), "SOLD -");
  await tolak("jual serial yang sudah keluar", () => keluar("J2", ["A2"]), "A2 sudah terjual");
  await tolak("serial tidak terdaftar", () => keluar("J2", ["ZZ"]), "ZZ tidak terdaftar");
  await tolak("serial dari gudang lain", () => keluar("J2", ["A1"], "SALE", g2), "ada di gudang lain");
  await tolak("dijual tanpa serial", () => keluar("J2", [], "SALE", g1, "1"), "perlu 1 nomor seri");
  await tolak(
    "satu dokumen, serial sama di dua baris",
    () =>
      tx((t) =>
        postStockOut(t, {
          ...ref("SALE", "J2"),
          lines: [1, 2].map(() => ({ itemId: S.id, warehouseId: g1, qty: "1", serials: ["A1"] })),
        }),
      ),
    "A1 sudah terjual",
  );
  await cocok("keluar");
  const serentak = await Promise.allSettled([keluar("J3", ["A1"]), keluar("J4", ["A1"])]);
  cek("dua penjualan bersamaan: hanya satu berhasil", serentak.filter((x) => x.status === "fulfilled").length, 1);
  const menang = serentak[0].status === "fulfilled" ? "J3" : "J4";
  await cocok("bersamaan");

  // batal penjualan
  await batal("SALE", menang);
  cek("batal jual: kembali ke gudang", await seri(S.id, "A1"), `IN_STOCK ${P}-G1`);
  await batal("SALE", menang);
  cek(
    "batal dua kali tidak menambah riwayat",
    await prisma.serialHistory.count({ where: { serial: { itemId: S.id, serialNo: "A1" } } }),
    3,
  );
  await cocok("batal jual");

  // pembatalan barang masuk yang serialnya sudah dipakai
  await masuk("M3", ["B1", "B2"]);
  await keluar("J5", ["B1"]);
  await tolak("batal masuk saat serialnya sudah terjual", () => batal("PURCHASE", "M3"), "B1 sudah dipakai");
  await batal("SALE", "J5");
  await batal("PURCHASE", "M3");
  cek("batal masuk", await seri(S.id, "B1"), "CANCELLED -");
  await tolak("jual serial yang dibatalkan", () => keluar("J6", ["B1"]), "B1 sudah dibatalkan");
  await masuk("M4", ["B1"]);
  cek("serial yang dibatalkan boleh masuk lagi", await seri(S.id, "B1"), `IN_STOCK ${P}-G1`);
  await cocok("batal masuk");

  // retur jual
  const retur = (no: string, dari: string, serials: string[]) =>
    tx((t) =>
      postStockReturn(t, {
        ...ref("SALES_RETURN", no),
        lines: [
          {
            itemId: S.id,
            warehouseId: g1,
            qty: String(serials.length),
            serials,
            sourceRefType: "SALE",
            sourceRefNo: `${P}/${dari}`,
          },
        ],
      }),
    );
  await keluar("J7", ["A1", "A3"]);
  await tolak("retur serial penjualan lain", () => retur("R1", "J7", ["A2"]), "A2 tidak terjual lewat");
  await retur("R1", "J7", ["A3"]);
  cek("retur", await seri(S.id, "A3"), `IN_STOCK ${P}-G1`);
  await tolak("retur dua kali", () => retur("R2", "J7", ["A3"]), "sudah kembali");
  await tx((t) => voidStockReturn(t, ref("SALES_RETURN", "R1")));
  cek("batal retur: terjual lagi", await seri(S.id, "A3"), "SOLD -");
  await retur("R3", "J7", ["A3"]);
  await keluar("J8", ["A3"]);
  await tolak(
    "batal retur yang barangnya sudah dijual lagi",
    () => tx((t) => voidStockReturn(t, ref("SALES_RETURN", "R3"))),
    "A3 sudah dipakai",
  );
  await tolak("retur ke penjualan lama", () => retur("R4", "J7", ["A3"]), "tidak terjual lewat");
  await cocok("retur");

  // pindah gudang dan retur ke supplier
  const pindah = (no: string, serials: string[], dari = g1, ke = g2) =>
    tx((t) =>
      postStockTransfer(t, {
        ...ref("TRANSFER", no),
        lines: [{ itemId: S.id, fromWarehouseId: dari, toWarehouseId: ke, qty: String(serials.length), serials }],
      }),
    );
  await pindah("T1", ["B1"]);
  cek("pindah", `${await seri(S.id, "B1")} ${await stok(S.id, g2)}`, `IN_STOCK ${P}-G2 1`);
  await tolak("pindah dari gudang yang salah", () => pindah("T2", ["B1"]), "ada di gudang lain");
  await keluar("J9", ["B1"], "PURCHASE_RETURN", g2);
  cek("retur ke supplier", await seri(S.id, "B1"), "RETURNED -");
  await tolak("batal pindah setelah keluar", () => batal("TRANSFER", "T1"), "B1 sudah dipakai");
  await batal("PURCHASE_RETURN", "J9");
  cek("batal retur supplier: kembali ke gudang terakhir", await seri(S.id, "B1"), `IN_STOCK ${P}-G2`);
  await batal("TRANSFER", "T1");
  cek("batal pindah", await seri(S.id, "B1"), `IN_STOCK ${P}-G1`);
  await cocok("akhir");

  await tolak(
    "database menolak serial di stok tanpa gudang",
    () => prisma.itemSerial.updateMany({ where: { itemId: S.id, serialNo: "B1" }, data: { warehouseId: null } }),
    "ItemSerial_status_gudang_check",
  );
}

main()
  .finally(() => bersihkan(P))
  .then(() => console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS"))
  .finally(() => prisma.$disconnect());
