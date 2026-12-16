// Uji faktur pajak keluaran: data pajak pelanggan, pembagian potongan nota dan PPN, saringan, nomor seri, serta isi XML dan CSV.
// Angkanya hitungan tangan. Cabang uji UJIPAJAK, dihapus otomatis.   npx tsx prisma/uji/test-faktur-pajak.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import { postSalesInvoice, saveSalesInvoice } from "../../src/lib/sales/sales-invoice";
import {
  buyerOf,
  loadTaxInvoices,
  saveTaxNumber,
  shareOut,
  taxLines,
  toCoretaxXml,
  toEfakturCsv,
  type TaxFilter,
} from "../../src/lib/sales/tax-invoice";
import { nitkuOf, npwp16, readTaxParty } from "../../src/lib/sales/tax-party";
import { beli, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, tolak, tx } from "./uji-stok-data";

const P = "UJIPAJAK";
const D = Prisma.Decimal;
const d = (v: string | number) => new D(v);
const penjual = { tin: "0111222333444555", nitku: "0111222333444555000000", name: "Toko, Uji", address: "Jl Uji" };

function ujiMurni() {
  console.log("-- data pajak dan pembagian nilai");
  cek("NPWP 16 angka", npwp16("01.112.223.3-344.4555"), "0111222333444555");
  cek("NPWP 15 angka diberi 0 di depan", npwp16("11.122.233.3-444.555"), "0111222333444555");
  cek("NPWP kurang angka ditolak", npwp16("12345"), null);
  cek("NITKU kosong = pusat", nitkuOf("", "0111222333444555"), "0111222333444555000000");
  const isi = (x: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(x)) f.set(k, v);
    const r = readTaxParty(f);
    return typeof r === "string" ? r : `${r.taxDocument} ${r.nitku} ${r.taxCountry}`;
  };
  cek("formulir kosong memakai bawaan", isi({}), "TIN null IDN");
  cek("NITKU salah panjang", isi({ nitku: "123" }), "NITKU harus 22 angka.");
  cek("dokumen asing", isi({ taxDocument: "SIM" }), "Dokumen faktur pajak tidak dikenal.");
  cek("bagian sen tidak hilang", shareOut(d(100), [d(1), d(1), d(1)]).join(" "), "33.33 33.34 33.33");
  cek("bobot nol", shareOut(d(0), [d(0)]).join(" "), "0");
  const baris = { code: "A", name: "A", taxKind: "B", taxCode: "12", qty: d(2), price: d(11100) };
  const t = taxLines({ tax: d(2000), taxRate: d(11), taxMode: "INCLUDE" }, [{ ...baris, netTotal: d("18181.82") }]);
  cek("harga termasuk pajak dikeluarkan pajaknya", t.lines[0].price.toString(), "10000");
  cek("potongan", t.lines[0].discount.toString(), "1818.18");
  cek("jenis dan kode barang", `${t.lines[0].kind} ${t.lines[0].taxCode}`, "B 120000");
  cek("pelanggan umum tidak bisa diekspor", buyerOf(null).problems.length, 1);
}

async function ujiDatabase() {
  console.log("-- faktur sungguhan");
  const data = await siapkanKeuangan(P);
  const c = data.A;
  await beli(data, c, "100000");
  const faktur = async (taxMode: "EXCLUDE" | "NONE", customerId = data.pelanggan) =>
    tx(async (t) => {
      const ctx = data.jualCtx(c);
      const x = await saveSalesInvoice(t, ctx, {
        id: null,
        clientKey: randomUUID(),
        orderId: null,
        dueDate: null,
        input: parseSalesDraft({
          customerId,
          warehouseId: c.gudang[0],
          date: localDate(new Date(), c.ctx.branch.timezone),
          taxMode,
          taxRate: "11",
          discount: "10",
          otherCost: "5000",
          lines: [
            { itemUnitId: data.barang[0].pcs, qty: "2", price: "10000", discount: "0" },
            { itemUnitId: data.barang[0].pcs, qty: "1", price: "5000", discount: "20" },
          ],
        }),
      });
      await postSalesInvoice(t, ctx, { id: x.id, deposit: "0", payment: null, overrideCredit: false });
      return x;
    });
  const kena = await faktur("EXCLUDE");
  await faktur("NONE");
  const cari = (x: Partial<TaxFilter> = {}) =>
    loadTaxInvoices(prisma, c.ctx.branch, {
      from: new Date(Date.now() - 2 * 86_400_000),
      until: new Date(Date.now() + 2 * 86_400_000),
      customer: "",
      number: "",
      warehouseId: null,
      type: null,
      ...x,
    });
  // (20.000 + 5.000 - 20%) - 10% = 21.600; PPN 11% = 2.376
  let r = await cari();
  cek("hanya yang kena pajak", r.total, 1);
  cek("jumlah DPP dan PPN", `${r.sums.base} ${r.sums.vat}`, "21600 2376");
  cek("belum lengkap", r.list[0].problems.join("; "), "alamat kosong; NPWP kosong");
  await prisma.customer.update({
    where: { id: data.pelanggan },
    data: {
      taxNumber: "1234567890123456",
      taxName: "PT Uji & Rekan",
      taxAddress: "Jl <Satu>",
      email: "uji@contoh.test",
    },
  });
  r = await cari();
  const f = r.list[0];
  cek("siap", f.problems, []);
  cek("kode 04 untuk 11%", `${f.code} ${f.vatRate}`, "04 12");
  cek("DPP tiap baris", f.lines.map((l) => l.base.toString()).join(" "), "18000 3600");
  cek("potongan tiap baris", f.lines.map((l) => l.discount.toString()).join(" "), "2000 1400");
  cek("DPP nilai lain", f.lines.map((l) => l.otherBase.toString()).join(" "), "16500 3300");
  cek("PPN baris", f.lines.map((l) => l.vat.toString()).join(" "), "1980 396");
  cek(
    "12% x DPP nilai lain = PPN",
    f.lines.every((l) => l.otherBase.mul("0.12").eq(l.vat)),
    true,
  );
  cek("total faktur cocok", f.base.eq(r.sums.base) && f.vat.eq(r.sums.vat), true);
  cek("saringan nomor", (await cari({ number: "tidak-ada" })).total, 0);
  cek("saringan pelanggan", (await cari({ customer: `${P}-P` })).total, 1);
  cek("saringan gudang", (await cari({ warehouseId: c.gudang[1] })).total, 0);
  cek("saringan kasir", (await cari({ type: "POS_SALE" })).total, 0);
  cek(
    "cabang lain tidak melihat",
    (
      await loadTaxInvoices(prisma, data.B.ctx.branch, {
        from: new Date(0),
        until: new Date(Date.now() + 86_400_000),
        customer: "",
        number: "",
        warehouseId: null,
        type: null,
      })
    ).total,
    0,
  );

  console.log("-- nomor seri dan berkas");
  const id = kena.id;
  const isi = (x: object, branchId = c.ctx.branch.id) =>
    tx((t) => saveTaxNumber(t, branchId, { id, taxInvoiceNo: "", taxCode: "", ...x }));
  await tolak("nomor berhuruf", () => isi({ taxInvoiceNo: "ABC" }), "hanya berisi angka");
  await tolak("kode asing", () => isi({ taxCode: "99" }), "tidak dikenal");
  await tolak("cabang lain", () => isi({ taxInvoiceNo: "1" }, data.B.ctx.branch.id), "tidak ditemukan");
  await isi({ taxInvoiceNo: "04.002-600000001", taxCode: "05" });
  const dua = await faktur("EXCLUDE");
  await tolak("nomor kembar", () => isi({ id: dua.id, taxInvoiceNo: "04002600000001" }), "sudah dipakai");
  r = await cari();
  cek("kode diketik menang", r.list[0].code, "05");
  const xml = toCoretaxXml(penjual, r.list);
  cek("jumlah TaxInvoice", xml.match(/<TaxInvoice>/g)?.length, 2);
  for (const teks of [
    "<TIN>0111222333444555</TIN>",
    "<TrxCode>05</TrxCode>",
    "<SellerIDTKU>0111222333444555000000</SellerIDTKU>",
    "<BuyerTin>1234567890123456</BuyerTin>",
    "<BuyerDocumentNumber />",
    "<BuyerName>PT Uji &amp; Rekan</BuyerName>",
    "<BuyerAdress>Jl &lt;Satu&gt;</BuyerAdress>",
    "<BuyerIDTKU>1234567890123456000000</BuyerIDTKU>",
    "<OtherTaxBase>16500</OtherTaxBase>",
    "<VAT>1980</VAT>",
  ])
    cek(`XML memuat ${teks}`, xml.includes(teks), true);
  const buka = [...xml.matchAll(/<(\w+)(?: [^>]*[^/])?>/g)].length;
  cek("semua elemen ditutup", buka, xml.match(/<\/\w+>/g)?.length);
  const csv = toEfakturCsv(penjual, r.list).trimEnd().split("\r\n");
  cek("baris CSV", csv.length, 3 + 2 * 4);
  cek(
    "tiap baris 20 kolom",
    csv.every((x) => x.replace(/"[^"]*"/g, "").split(",").length === 20),
    true,
  );
  cek("baris FK", csv[3].startsWith("FK,05,0,04002600000001,"), true);
  cek("nilai FK", csv[3].includes(",21600,2376,0,"), true);
  cek("penjual berkoma dikutip", csv[4].startsWith('FAPR,"Toko, Uji",Jl Uji,'), true);
  cek("baris OF", csv[5].endsWith(",10000,2,20000,2000,18000,1980,0,0,,,,,,,,,"), true);
}

async function main() {
  ujiMurni();
  await bersihkan(P);
  try {
    await ujiDatabase();
  } finally {
    await bersihkan(P);
    await prisma.$disconnect();
  }
  console.log(hitung.gagal ? `GAGAL: ${hitung.gagal}` : "SEMUA LULUS");
  process.exitCode = hitung.gagal ? 1 : 0;
}
main();
