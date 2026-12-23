// Uji menu Pengaturan ikut iPOS: hapus pengguna, halaman pertama sesudah masuk.   npx tsx prisma/uji/test-pengaturan.ts
// Memakai database dari DATABASE_URL; semua data berawalan UJISET dihapus lagi di akhir.
import "dotenv/config";
import { yearPeriods } from "../../src/lib/accounting/closing";
import { ACCENTS } from "../../src/lib/core/appearance";
import { prisma } from "../../src/lib/core/prisma";
import { landingPage } from "../../src/lib/core/landing";
import { mayGive } from "../../src/lib/core/limits";
import { runLimited, withoutLimits } from "../../src/lib/core/limit-scope";
import { localDate } from "../../src/lib/core/dates";
import { randomUUID } from "node:crypto";
import { guardDiscounts, inputDate, INVOICE, parseDraft, saveDraft } from "../../src/lib/purchase/purchase";
import { guardCommissions } from "../../src/lib/sales/sales";
import { priceSale, parseSalesPricing } from "../../src/lib/sales/sales-pricing";
import { parseStockDraft, saveStockDraft } from "../../src/lib/stock/stock-doc";
import { toGeneral } from "../../src/lib/core/app-settings";
import { itemExtra, rowsPerUnit } from "../../src/lib/catalog/item-search";
import { readCompany } from "../../src/lib/pos/receipt";
import { bersihkan as bersihkanStok, denganUmum, siapkan, tx } from "./uji-stok-data";
import { removeUser } from "../../src/lib/core/user";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};

async function bersihkan() {
  const users = (await prisma.user.findMany({ where: { username: { startsWith: "UJISET" } } })).map((u) => u.id);
  await prisma.importBatch.deleteMany({ where: { userId: { in: users } } });
  await prisma.userBranch.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.role.deleteMany({ where: { name: { startsWith: "UJISET" } } });
}

async function pengguna() {
  console.log("-- pengguna");
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const role = (name: string, permissions: string[], limits: string[] = []) =>
    prisma.role.create({ data: { name: `UJISET ${name}`, permissions, limits } });
  const user = (name: string, roleId: number) =>
    prisma.user.create({
      data: { username: `UJISET-${name}`, passwordHash: "x", roleId, branches: { create: { branchId: branch.id } } },
      include: { role: true },
    });
  const kecil = await role("kecil", ["item.view"]);
  const besar = await role("besar", ["item.view", "user.delete", "kasir.create"], ["potongan"]);
  const pelaku = await user("pelaku", besar.id);
  const biasa = await user("biasa", kecil.id);
  const hapus = (actor: typeof pelaku, id: number) => prisma.$transaction((tx) => removeUser(tx, actor, id));

  cek("akun sendiri tidak bisa dihapus", await hapus(pelaku, pelaku.id), "Akun sendiri tidak bisa dihapus.");
  cek("nomor yang tidak sah", await hapus(pelaku, NaN), "Pengguna tidak ditemukan.");
  cek(
    "role yang batasannya lebih longgar ditolak",
    await hapus(pelaku, biasa.id),
    "Anda tidak boleh menghapus user ini.",
  );
  await prisma.role.update({ where: { id: kecil.id }, data: { limits: ["potongan"] } });
  await prisma.importBatch.create({
    data: {
      clientKey: `UJISET-${biasa.id}`,
      kind: "item",
      fileName: "x",
      created: 0,
      updated: 0,
      skipped: 0,
      userId: biasa.id,
    },
  });
  cek(
    "yang punya riwayat ditolak",
    await hapus(pelaku, biasa.id),
    "Pengguna ini sudah punya riwayat transaksi, jadi hanya bisa dinonaktifkan.",
  );
  await prisma.importBatch.deleteMany({ where: { userId: biasa.id } });
  await prisma.session.create({ data: { id: `UJISET-${biasa.id}`, userId: biasa.id, expiresAt: new Date() } });
  cek("yang belum dipakai terhapus", await hapus(pelaku, biasa.id), null);
  cek("sesinya ikut hilang", await prisma.session.count({ where: { userId: biasa.id } }), 0);

  cek("Admin boleh memberi role apa pun", mayGive({ permissions: ["*"], limits: [] }, kecil), true);
  const masuk = (p: object, r: object = {}) =>
    landingPage({ ...pelaku, ...p, role: { ...pelaku.role, ...r } }, branch.id);
  cek("halaman pertama bawaan", await masuk({}), "/");
  cek("login dengan shift", await masuk({ shiftLogin: true }), "/kasir/shift");
  cek("langsung ke kasir", await masuk({}, { limits: ["mulaikasir"] }), "/kasir");
  cek("tanpa hak kasir tetap ke dashboard", await masuk({ shiftLogin: true }, { permissions: [] }), "/");
}

const P = "UJIBTS";
/** Hasil fn, atau pesan penolakannya, saat dijalankan role dengan batasan ini. */
const dibatasi = (limits: string[], hak: string, fn: () => Promise<unknown>, permissions = [hak]) =>
  runLimited({ permissions, limits }, hak, fn).then(
    (v) => v,
    (e) => (e instanceof Error ? e.message : String(e)),
  );

async function batasan() {
  console.log("-- batasan role");
  const { A, barang, supplier } = await siapkan(P);
  const { ctx } = A;
  const tz = ctx.branch.timezone;
  const hariIni = localDate(new Date(), tz);
  const kemarin = localDate(new Date(Date.now() - 86_400_000), tz);

  // tanggal
  const tanggal = (teks: string, lama?: Date) => async () => {
    inputDate(teks, tz, lama);
    return "boleh";
  };
  const KUNCI = "Role Anda tidak boleh mengubah tanggal transaksi. Pakai tanggal hari ini.";
  const L = ["tgl:pembelian"];
  cek("tanggal kemarin ditolak", await dibatasi(L, "pembelian.create", tanggal(kemarin)), KUNCI);
  cek("tanggal hari ini diterima", await dibatasi(L, "pembelian.create", tanggal(hariIni)), "boleh");
  const lama = new Date(Date.now() - 86_400_000);
  cek("tanggal lama draf tetap diterima", await dibatasi(L, "pembelian.update", tanggal(kemarin, lama)), "boleh");
  cek("menu lain tidak ikut terkunci", await dibatasi(L, "penjualan.create", tanggal(kemarin)), "boleh");
  cek("Admin tidak dibatasi", await dibatasi(L, "pembelian.create", tanggal(kemarin), ["*"]), "boleh");
  cek("di luar aksi tidak ada batasan", await tanggal(kemarin)(), "boleh");
  cek(
    "salinan Batalkan dan ubah tidak dibatasi",
    await dibatasi(L, "pembelian.create", () => withoutLimits(tanggal(kemarin))),
    "boleh",
  );

  // faktur pembelian sungguhan
  const simpan =
    (x: object, baris: object = {}, id: number | null = null) =>
    async () => {
      const input = parseDraft({
        supplierId: supplier,
        warehouseId: A.gudang[0],
        date: hariIni,
        dueDate: null,
        note: "uji",
        discount: "",
        otherCost: "0",
        taxMode: "NONE",
        taxRate: "0",
        ...x,
        lines: [{ itemUnitId: barang[0].pcs, qty: "2", price: "1000", discount: "", ...baris }],
      });
      return tx((t) => saveDraft(t, ctx, INVOICE, { id, clientKey: randomUUID(), input }));
    };
  const beli = (limits: string[], fn: () => Promise<unknown>) => dibatasi(limits, "pembelian.create", fn);
  const jenis = (v: unknown) => (typeof v === "string" ? v : "tersimpan");
  cek("faktur tanpa potongan tersimpan", jenis(await beli(["potongan"], simpan({}))), "tersimpan");
  cek(
    "potongan baris ditolak",
    jenis(await beli(["potongan"], simpan({}, { discount: "10" }))),
    "Baris 1: role Anda tidak boleh mengisi potongan.",
  );
  cek(
    "diskon nota ditolak",
    jenis(await beli(["potongan"], simpan({ discount: "5" }))),
    "Role Anda tidak boleh mengisi diskon nota.",
  );
  const draf = (await simpan({ discount: "5" }, { discount: "10" })()) as { id: number };
  cek(
    "potongan draf yang sama tetap boleh disimpan",
    jenis(await beli(["potongan"], simpan({ discount: "5" }, { discount: "10" }, draf.id))),
    "tersimpan",
  );
  cek(
    "potongan draf yang dinaikkan ditolak",
    jenis(await beli(["potongan"], simpan({ discount: "5" }, { discount: "20" }, draf.id))),
    "Baris 1: role Anda tidak boleh mengisi potongan.",
  );
  cek(
    "akun pilihan ditolak",
    jenis(
      await beli(["akun"], simpan({ taxMode: "EXCLUDE", taxRate: "11", accounts: { taxAccountId: A.akun.KSR_POT } })),
    ),
    "Role Anda tidak boleh memilih akun transaksi. Kosongkan pilihan akunnya.",
  );
  cek(
    "potongan pesanan boleh dibawa",
    await beli(["potongan"], async () => {
      const baris = { itemUnitId: 1, discount: "10", discountPerUnit: null };
      guardDiscounts({ discount: "", lines: [baris] }, [{ discount: "", lines: [baris] }]);
      return "boleh";
    }),
    "boleh",
  );

  // harga dan potongan jual dipisah
  const jual = (baris: object, hak: { canPrice: boolean; canDiscount: boolean }) =>
    tx((t) =>
      priceSale(
        t,
        parseSalesPricing({
          customerId: null,
          discount: "",
          otherCost: "0",
          taxMode: "NONE",
          taxRate: "0",
          lines: [{ itemUnitId: barang[0].pcs, qty: "1", price: null, discount: null, ...baris }],
        }),
        { timezone: tz, at: new Date(), menu: "SALE", ...hak },
      ),
    ).then(
      (r) => r.total.toFixed(0),
      (e) => (e as Error).message,
    );
  const hanyaHarga = { canPrice: true, canDiscount: false };
  const hanyaDiskon = { canPrice: false, canDiscount: true };
  cek("harga boleh, potongan dikunci: harga diterima", await jual({ price: "4000" }, hanyaHarga), "4000");
  cek("harga boleh, potongan dikunci: diskon ditolak", /^\d+$/.test(await jual({ discount: "10" }, hanyaHarga)), false);
  cek("potongan boleh, harga dikunci: diskon diterima", await jual({ discount: "10" }, hanyaDiskon), "4500");
  cek("potongan boleh, harga dikunci: harga ditolak", /^\d+$/.test(await jual({ price: "4000" }, hanyaDiskon)), false);

  // komisi
  const komisi = (nilai: string) => async () => {
    guardCommissions({ sales: [1], commissions: [nilai] });
    return "boleh";
  };
  cek(
    "komisi diketik ditolak",
    await dibatasi(["komisi"], "penjualan.create", komisi("500")),
    "Role Anda tidak boleh mengisi komisi sales.",
  );
  cek("komisi nol diterima", await dibatasi(["komisi"], "penjualan.create", komisi("0")), "boleh");

  // harga pokok item masuk diisi server
  const masuk = async () => {
    const input = parseStockDraft(
      {
        warehouseId: A.gudang[0],
        date: hariIni,
        note: "uji",
        lines: [
          { itemUnitId: barang[0].pcs, qty: "1", cost: "1" },
          { itemUnitId: barang[0].dus, qty: "1", cost: "1" },
        ],
      },
      "ITEM_IN",
    );
    const { id } = await tx((t) => saveStockDraft(t, ctx, "ITEM_IN", { id: null, clientKey: randomUUID(), input }));
    const baris = await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: id }, orderBy: { id: "asc" } });
    return baris.map((b) => b.cost.toFixed(2));
  };
  cek("harga pokok diambil dari master", await dibatasi(["pokokmasuk"], "itemmasuk.create", masuk), [
    "900.00",
    "10800.00",
  ]);
  cek("tanpa batasan memakai yang diketik", await dibatasi([], "itemmasuk.create", masuk), ["1.00", "1.00"]);

  // memberi role
  const pelaku = { permissions: ["item.view"], limits: ["potongan", "mulaikasir"] };
  cek("role lebih longgar tidak boleh diberikan", mayGive(pelaku, { permissions: ["item.view"], limits: [] }), false);
  cek("role sama ketatnya boleh", mayGive(pelaku, { permissions: [], limits: ["potongan", "akun"] }), true);
}

async function tampilan() {
  console.log("-- Pengaturan Umum: tampilan transaksi");
  const bawaan = toGeneral({});
  cek(
    "bawaannya seperti sebelum pengaturan ini ada",
    [bawaan.searchLimit, bawaan.showImage, bawaan.showBrand, bawaan.itemRows, bawaan.customerBy, bawaan.companySource],
    [20, true, false, "ITEM", "NAME", "COMPANY"],
  );
  const rusak = toGeneral({ searchLimit: 7, itemRows: "APA", opnameModel: 1, returnPaper: null, showImage: "ya" });
  cek(
    "isi yang rusak kembali ke bawaan",
    [rusak.searchLimit, rusak.itemRows, rusak.opnameModel, rusak.returnPaper, rusak.showImage],
    [20, "ITEM", "ALL", "DOC", true],
  );
  const item = { brand: { name: "Merek A" }, description: " rak depan " };
  cek("merek dan keterangan", itemExtra(item, { showBrand: true, showInfo: true }), "Merek A · rak depan");
  cek("merek dan keterangan mati", itemExtra(item, { showBrand: false, showInfo: false }), "");
  const hasil = [
    { id: 1, units: [{ id: 11 }, { id: 12 }], unitId: 11 },
    { id: 2, units: [{ id: 21 }], unitId: 21 },
    { id: 3, units: [{ id: 31 }, { id: 32 }], unitId: 32 }, // dipindai lewat barcode satuannya
  ];
  const baris = (mode: "ITEM" | "UNIT") =>
    rowsPerUnit(
      hasil,
      mode,
      (i) => i.id === 3,
      (i, unitId) => ({ ...i, unitId }),
    ).map((i) => i.unitId);
  cek("satu baris per item", baris("ITEM"), [11, 21, 32]);
  cek("satu baris tiap satuan, yang dipindai tetap satu", baris("UNIT"), [11, 12, 21, 32]);

  const status = (last: string | null) =>
    yearPeriods("2026-03", last)
      .map((p) => p.status[0] + p.status[2])
      .join(" ");
  cek("status bulan sebelum ada yang ditutup", status(null), "Tr Tr Br Bl Bl Bl Bl Bl Bl Bl Bl Bl");
  cek(
    "status bulan sesudah Januari ditutup",
    yearPeriods("2026-03", "2026-01")
      .slice(0, 3)
      .map((p) => p.status),
    ["Terkunci", "Terbuka", "Berjalan"],
  );
  cek("tahun lalu ditutup tidak mengunci tahun ini", yearPeriods("2026-03", "2025-12")[0].status, "Terbuka");
  const kontras = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
  };
  cek(
    "teks putih terbaca di semua warna tema",
    Object.values(ACCENTS)
      .filter((a) => kontras(a.light) < 4.5 || kontras(a.dark) < 3.5)
      .map((a) => a.label),
    [],
  );

  const cabang = await prisma.branch.findFirstOrThrow({ where: { code: { startsWith: P } }, orderBy: { id: "asc" } });
  await denganUmum({ companySource: "BRANCH" }, async (t) => {
    const gudang = await t.warehouse.findFirstOrThrow({ where: { branchId: cabang.id }, orderBy: { id: "asc" } });
    await t.warehouse.update({ where: { id: gudang.id }, data: { address: "Jalan Uji 1", phone: "021" } });
    const kop = await readCompany(t, cabang);
    cek(
      "kop dari cabang dan gudang pertamanya",
      [kop.name, kop.address, kop.phone],
      [cabang.name, "Jalan Uji 1", "021"],
    );
  });
}

async function main() {
  await bersihkan();
  await pengguna();
  await batasan();
  await tampilan();
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan();
    await bersihkanStok(P);
    await prisma.$disconnect();
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
  });
