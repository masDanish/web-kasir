// Cocokkan laporan dengan buku besar atas data contoh (prisma/data-transaksi.ts) di database yang dipakai. Hanya membaca.
//   npx tsx prisma/uji/periksa-contoh.ts
import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";
import { verifySerials } from "../../src/lib/stock/serial";
import { verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import * as L from "./periksa-laporan";

let gagal = 0;
const cek = (nama: string, masalah: unknown[]) => {
  if (masalah.length) gagal++;
  console.log(
    `${masalah.length ? "GAGAL" : "OK   "} ${nama}${masalah.length ? `: ${JSON.stringify(masalah).slice(0, 600)}` : ""}`,
  );
};

async function main() {
  const penanda = await prisma.setting.findUnique({ where: { key: "data-transaksi" } });
  if (!penanda) throw new Error("Data transaksi contoh belum dibuat di database ini.");
  const { dari, sampai } = penanda.value as { dari: string; sampai: string };
  const cabang = await prisma.branch.findMany({ where: { active: true }, orderBy: { id: "asc" } });
  const bulan = `${sampai.slice(0, 8)}01`;
  const semua = cabang.map((c) => c.id);
  for (const [nama, ids] of [...cabang.map((c) => [c.name, [c.id]] as const), ["Semua cabang", semua] as const])
    for (const awal of [dari, bulan]) {
      const ctx = await L.konteks([...ids], awal, sampai);
      for (const periksa of [
        L.laporanBeliTidakCocok,
        L.laporanJualTidakCocok,
        L.tagihanTidakCocok,
        L.persediaanTidakCocok,
        L.stokTidakCocok,
        L.kasJurnalTidakCocok,
        L.bukuTidakCocok,
        L.labaNeracaTidakCocok,
      ])
        cek(`${periksa.name}, ${nama} sejak ${awal}`, await periksa(ctx));
      if (awal === dari) {
        const r = await L.lapor("akuntansi", "laba-rugi", ctx);
        for (const b of r.baris.filter((x) => /^(Laba|Jumlah)/.test(x.Perkiraan ?? "")))
          console.log(`        ${b.Perkiraan}: ${Number(b.Jumlah).toLocaleString("id-ID")}`);
      }
    }
  cek("saldo stok", await verifyBalances(prisma));
  cek("lapisan HPP", await verifyLayers(prisma));
  cek("nomor seri", await verifySerials(prisma));
}

main()
  .catch((e) => {
    console.error(e);
    gagal++;
  })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(gagal ? `GAGAL: ${gagal} pemeriksaan` : "Semua lulus.");
    process.exitCode = gagal ? 1 : 0;
  });
