// Data contoh transaksi: cabang berjualan sejak tanggal 1 bulan lalu sampai hari ini, lewat layanan yang sama dengan layar.
// Jalankan sesudah prisma/data-contoh.ts dan prisma/data-demo.ts, sekali saja (kedua kali ditolak). Hanya untuk database lokal.
//   npx tsx prisma/data-transaksi.ts
import "dotenv/config";
import { localDate, startOfLocalDay } from "../src/lib/core/dates";
import { prisma } from "../src/lib/core/prisma";
import { verifySerials } from "../src/lib/stock/serial";
import { verifyBalances, verifyLayers } from "../src/lib/stock/stock";
import * as beli from "./contoh/beli";
import * as lain from "./contoh/gudang-uang";
import { acak, Asli, jam, jamSungguhan, mulaiJam, peluang } from "./contoh/jam";
import * as jual from "./contoh/jual";
import * as kasir from "./contoh/kasir";
import { isiMaster } from "./contoh/master";
import { isiAkun } from "./contoh/pihak";
import { ditolak, HARI, jumlah, T, tambahHari, type Cabang } from "./contoh/toko";

const PENANDA = "data-transaksi";
const JAM = 3_600_000;

async function siapkan() {
  const host = new URL(process.env.DATABASE_URL ?? "").hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host))
    throw new Error("Data contoh hanya untuk database lokal.");
  if (await prisma.setting.findUnique({ where: { key: PENANDA } }))
    throw new Error("Data transaksi contoh sudah pernah dibuat di database ini.");
  if (await prisma.document.count())
    throw new Error("Database ini sudah punya dokumen, data contoh tidak ditambahkan.");

  const pengguna = async (username: string) => {
    const u = await prisma.user.findUnique({ where: { username } });
    if (!u) throw new Error(`Pengguna ${username} belum ada. Jalankan prisma/data-demo.ts lebih dulu.`);
    return u.id;
  };
  const admin = await pengguna("admin");
  const uKasir = await pengguna("demo-kasir");
  T.orang = { admin, gudang: await pengguna("demo-gudang"), akun: await pengguna("demo-akuntansi") };
  const db = await prisma.branch.findMany({
    where: { active: true },
    orderBy: { id: "asc" },
    take: 3,
    include: { warehouses: { where: { active: true, isTransit: false }, orderBy: { id: "asc" } } },
  });
  if (db.length < 2 || db.some((c) => !c.warehouses.length))
    throw new Error("Perlu minimal dua cabang aktif yang punya gudang. Jalankan prisma/data-contoh.ts lebih dulu.");
  await prisma.userBranch.createMany({
    data: db.map((c) => ({ userId: admin, branchId: c.id })),
    skipDuplicates: true,
  });
  T.cabang = db.map((c, nomor) => ({
    branch: { id: c.id, code: c.code, timezone: c.timezone },
    nama: c.name,
    gudang: c.warehouses[0].id,
    kasir: nomor === 0 ? uKasir : admin,
    ramai: [11, 6, 5][nomor],
    nomor,
  }));
  T.pusat = T.cabang[0];
  T.akun = await isiAkun(db.map((c) => c.id));
  const lama = await prisma.stockDocument.findFirst({ where: { type: "OPENING", note: "Data contoh" } });
  T.saldoLama = lama?.date.getTime() ?? null;

  const akhir = localDate(new Date(), T.pusat.branch.timezone);
  const bulanIni = `${akhir.slice(0, 8)}01`;
  const awal = `${tambahHari(bulanIni, -1).slice(0, 8)}01`;
  Object.assign(T, await isiMaster(T.akun, awal, bulanIni));
  return { awal, akhir, gudangToko: db[0].warehouses[1]?.id };
}

type Acara = [menit: number, fn: () => Promise<unknown>];
const perjalanan: { c: Cabang; id: number; tolak: boolean }[] = [];

/** Keluarkan yang sudah waktunya dari antrean, supaya dikerjakan sekali saja. */
function ambil<X>(antrean: X[], siap: (x: X) => boolean): X[] {
  const jadi = antrean.filter(siap);
  for (const x of jadi) antrean.splice(antrean.indexOf(x), 1);
  return jadi;
}

function acaraCabang(c: Cabang, h: number, tanggal: string, terakhir: boolean): Acara[] {
  const acara: Acara[] = [];
  const di = (pukul: number, fn: () => Promise<unknown>) => acara.push([pukul * 60 + acak() * 4, fn]);
  const n = c.nomor;
  const tgl = Number(tanggal.slice(8));
  const hari = new Asli(`${tanggal}T00:00:00Z`).getUTCDay(); // 0 = Minggu

  di(7.5 + n / 10, () => kasir.bukaShift(c));
  const akhirPekan = hari === 0 || hari === 6 ? 1.4 : 1;
  const banyak = Math.round(c.ramai * akhirPekan * (0.75 + acak() * 0.5) * (terakhir ? 0.5 : 1));
  for (let i = 0; i < banyak; i++) di(8 + acak() * 12, () => kasir.nota(c));
  if (peluang(0.3)) di(20.3, () => kasir.kasLaci(c));
  if (hari === 5 && peluang(0.7)) di(18.5, () => kasir.returNota(c));

  if (hari === [1, 2, 3][n] || (n === 0 && hari === 4)) di(9, () => beli.belanja(c, h, h < 4 || h % 14 < 7));
  for (const p of ambil(beli.ditunggu, (x) => x.c === c && x.tiba <= h))
    di(10, async () => {
      if (await beli.terimaPesanan(p, peluang(0.25))) beli.ditunggu.push({ ...p, tiba: h + 4 });
    });
  for (const p of ambil(jual.dikirim, (x) => x.c === c && x.tiba <= h))
    di(11, async () => {
      const sebagian = peluang(0.2);
      await jual.antar(p, sebagian);
      if (sebagian) jual.dikirim.push({ ...p, tiba: h + 3 });
    });
  if (hari !== 0 && peluang([0.65, 0.35, 0.35][n])) di(14, () => jual.jual(c, h));
  if (h % 13 === 8 + n) di(14.8, () => jual.returFaktur(c));
  if (h % 15 === 11 + n) di(10.8, () => beli.returBeli(c));

  if (tgl === 2) di(16, () => lain.kas(c, "OUT", "1102", "5404", [2.5, 1.5, 1.8][n] * 1e6, "Bayar sewa tempat"));
  if (tgl === 5) di(16, () => lain.kas(c, "OUT", "1100", "5401", [850, 420, 460][n] * 1e3, "Bayar listrik dan air"));
  if (tgl === 12) di(16, () => lain.kas(c, "OUT", "1100", "5406", [185, 90, 95][n] * 1e3, "Kantong dan kertas struk"));
  if (tgl === 15) di(16, () => lain.kas(c, "IN", "1100", "4201", n === 0 ? 300_000 : 150_000, "Sewa lapak depan toko"));
  if (tgl === 28) di(16, () => lain.kas(c, "OUT", "1102", "5402", [5.2, 2.4, 2.6][n] * 1e6, "Gaji karyawan"));
  if (tambahHari(tanggal, 1).endsWith("-01")) di(20.5, () => lain.penyusutan(c));
  if (tgl === 10 + n * 2 || tgl === 24 + n) di(17, () => lain.barangKeluar(c, "Barang rusak dan kedaluwarsa"));
  if (tgl === 29 - n || tgl === 9 + n) di(17.5, () => lain.opname(c, 8, true));
  if (terakhir) return acara;

  if (hari !== 0) {
    di(15, () => lain.lunasi(c, "piutang", h));
    di(15.5, () => lain.lunasi(c, "hutang", h));
  }
  if (hari === 6) di(19.5, () => lain.setor(c));
  if (peluang(n === 0 ? 0.2 : 0.1)) di(20.6, () => kasir.batalNota(c));
  if (n > 0 && hari === 3 + n)
    di(15.2, async () => {
      const id = await lain.kirimBarang(T.pusat, c.gudang, `Isi ulang ${c.nama}`);
      if (id) perjalanan.push({ c, id, tolak: n === 1 && h > 20 && h < 28 });
    });
  di(21, () => kasir.tutupShift(c));
  return acara;
}

/** Kejadian yang tidak terikat satu cabang, atau hanya terjadi sekali. */
function acaraLain(h: number, tanggal: string, terakhir: boolean, gudangToko: number | undefined): Acara[] {
  const { pusat, cabang } = T;
  const acara: Acara[] = [];
  const di = (pukul: number, fn: () => Promise<unknown>) => acara.push([pukul * 60, fn]);
  const tgl = Number(tanggal.slice(8));
  for (const k of ambil(perjalanan, () => true)) di(10.5, () => lain.terimaKiriman(k.c, k.id, k.tolak));
  for (const g of ambil(lain.giro, (x) => x.cair <= h)) di(11.5, () => lain.cairkan(g));
  if (gudangToko && tgl === 14) di(15.4, () => lain.kirimBarang(pusat, gudangToko, "Pindah ke gudang toko"));
  if (tgl === 6) di(13.5, () => lain.barangBonus(pusat));
  if (h === 18 || h === 33 || h === 43) di(18, () => lain.tukarPoin(pusat));
  if (h === 16) di(16.8, () => jual.batalFakturJual(pusat));
  if (h === 22) di(16.9, () => beli.batalFakturBeli(pusat));
  if (h === 26) di(17.2, () => lain.batalKas(pusat));
  if (h === 29) di(17.4, () => beli.returBeliBebas(pusat));
  if (h === 31) di(17.6, () => jual.returJualBebas(pusat));
  if (terakhir) {
    // sisakan pekerjaan yang belum selesai, supaya setiap layar punya isi
    di(20.6, () => kasir.tahan(pusat, "Ibu baju merah, ambil uang"));
    di(20.61, () => kasir.tahan(pusat, "Pak RT, tambah belanja"));
    di(20.62, () => kasir.tahan(cabang[1], "Titip sebentar"));
    di(20.7, () => beli.pembelianBelumSelesai(pusat));
    di(20.75, () => jual.penjualanBelumSelesai(pusat));
    di(20.8, () => lain.kirimBarang(pusat, cabang[1].gudang, `Isi ulang ${cabang[1].nama}, belum diterima`));
    di(20.82, () => lain.barangKeluar(pusat, "Barang untuk dipakai toko", false));
    di(20.84, () => lain.opname(pusat, 6, false));
  }
  return acara;
}

async function main() {
  const { awal, akhir, gudangToko } = await siapkan();
  const sekarang = Asli.now();
  const pagi = (tanggal: string) => startOfLocalDay(tanggal, T.pusat.branch.timezone)!.getTime();
  mulaiJam(Math.min(pagi(awal) + 6 * JAM, sekarang - 3 * JAM));

  for (const c of T.cabang) {
    await lain.saldoAwalBarang(c);
    await lain.saldoAwalAkun(c);
  }
  await lain.tagihanLama(T.pusat, "hutang", T.pemasok.CTHV4, "SR-10-0871", "4250000", 9);
  await lain.tagihanLama(T.pusat, "hutang", T.pemasok.CTHV6, "RB/2210", "2780000", 16);
  await lain.tagihanLama(T.pusat, "piutang", T.pelanggan.CTHP4.id, "LAMA-118", "1850000", 8);
  await lain.tagihanLama(T.pusat, "piutang", T.pelanggan.CTHP6.id, "LAMA-121", "2400000", 20);

  const banyakHari = Math.round((pagi(akhir) - pagi(awal)) / HARI);
  for (let h = 0; h <= banyakHari; h++) {
    const tanggal = tambahHari(awal, h);
    const terakhir = h === banyakHari;
    kasir.notaHariIni.clear();
    const acara = [
      ...T.cabang.flatMap((c) => acaraCabang(c, h, tanggal, terakhir)),
      ...acaraLain(h, tanggal, terakhir, gudangToko),
    ].sort((x, y) => x[0] - y[0]);
    // hari ini dipadatkan ke dua jam terakhir, supaya tidak ada transaksi bertanggal nanti
    const dari = Math.max(pagi(akhir) + 60_000, sekarang - 2 * JAM);
    for (const [i, [menit, fn]] of acara.entries()) {
      jam(terakhir ? dari + ((sekarang - 60_000 - dari) * i) / acara.length : pagi(tanggal) + menit * 60_000);
      await fn();
    }
    if (h % 7 === 6 || terakhir) console.log(`${tanggal}: ${await prisma.document.count()} dokumen`);
  }
  jamSungguhan();
  await prisma.setting.create({ data: { key: PENANDA, value: { dari: awal, sampai: akhir } } });

  console.log("Berhasil:", Object.fromEntries([...jumlah].sort()));
  console.log("Ditolak aturan:", ditolak.size ? Object.fromEntries(ditolak) : "tidak ada");
  const salah = [...(await verifyBalances(prisma)), ...(await verifyLayers(prisma)), ...(await verifySerials(prisma))];
  console.log(salah.length ? `TIDAK COCOK: ${JSON.stringify(salah.slice(0, 10))}` : "Stok, lapisan, dan serial cocok.");
  if (salah.length) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
