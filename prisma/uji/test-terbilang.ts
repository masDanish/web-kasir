// Uji angka dengan kata untuk cetakan dokumen, murni tanpa database.   npx tsx prisma/uji/test-terbilang.ts
import { Prisma } from "../../src/generated/prisma/client";
import { kataBilangan, terbilang } from "../../src/lib/core/terbilang";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  if (ada === harus) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${JSON.stringify(ada)} (seharusnya ${JSON.stringify(harus)})`);
};

const kata: [bigint, string][] = [
  [BigInt(0), "nol"],
  [BigInt(1), "satu"],
  [BigInt(10), "sepuluh"],
  [BigInt(11), "sebelas"],
  [BigInt(15), "lima belas"],
  [BigInt(20), "dua puluh"],
  [BigInt(99), "sembilan puluh sembilan"],
  [BigInt(100), "seratus"],
  [BigInt(101), "seratus satu"],
  [BigInt(110), "seratus sepuluh"],
  [BigInt(999), "sembilan ratus sembilan puluh sembilan"],
  [BigInt(1000), "seribu"],
  [BigInt(1001), "seribu satu"],
  [BigInt(1100), "seribu seratus"],
  [BigInt(2000), "dua ribu"],
  [BigInt(11000), "sebelas ribu"],
  [BigInt(100000), "seratus ribu"],
  [BigInt(101000), "seratus satu ribu"],
  [BigInt(1000000), "satu juta"],
  [BigInt(1001000), "satu juta seribu"],
  [BigInt(1250000), "satu juta dua ratus lima puluh ribu"],
  [BigInt(1000000000), "satu miliar"],
  [BigInt(2000000000000), "dua triliun"],
  [
    BigInt(123456789),
    "seratus dua puluh tiga juta empat ratus lima puluh enam ribu tujuh ratus delapan puluh sembilan",
  ],
];
for (const [n, k] of kata) cek(`kata ${n}`, kataBilangan(n), k);

const D = (s: string) => new Prisma.Decimal(s);
cek("uang bulat", terbilang(D("150000")), "Seratus lima puluh ribu rupiah");
cek("uang nol", terbilang(D("0")), "Nol rupiah");
cek("uang dengan sen", terbilang(D("1250.5")), "Seribu dua ratus lima puluh rupiah lima puluh sen");
cek("sen dibulatkan half-up", terbilang("10.005"), "Sepuluh rupiah satu sen");
cek("sen genap ke rupiah", terbilang("9.996"), "Sepuluh rupiah");
cek("minus", terbilang(D("-2500")), "Minus dua ribu lima ratus rupiah");
cek("minus nol bukan minus", terbilang("-0.001"), "Nol rupiah");
cek("bigint", terbilang(BigInt(7000)), "Tujuh ribu rupiah");
cek(
  "angka besar dari Decimal tanpa float",
  terbilang(D("9007199254740993")),
  "Sembilan kuadriliun tujuh triliun seratus sembilan puluh sembilan miliar dua ratus lima puluh empat juta tujuh ratus empat puluh ribu sembilan ratus sembilan puluh tiga rupiah",
);
let tolak = "";
try {
  terbilang("12,5");
} catch (e) {
  tolak = (e as Error).message;
}
cek("teks bukan angka ditolak", tolak.startsWith("Bukan angka"), true);

console.log(gagal ? `GAGAL ${gagal} pemeriksaan` : "Semua pemeriksaan terbilang lulus.");
process.exitCode = gagal ? 1 : 0;
