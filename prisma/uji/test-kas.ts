// Uji kas masuk, kas keluar, dan transfer kas (Modul 9 Tugas 4). Cabang uji UJI10K, dihapus otomatis.   npx tsx prisma/uji/test-kas.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import type { CashType } from "../../src/generated/prisma/client";
import { cashBalances, parseCash, postCash, voidCash } from "../../src/lib/accounting/cash";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, saldo, tolak, tx } from "./uji-stok-data";

const P = "UJI10K";
async function main() {
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const A = c.ctx.branch.id;
  const [kas, bank] = [c.akun.BELI_TUNAI, d.rekening];
  const isi = (accountId: number, lines: [number, string][], o: object = {}) => ({
    clientKey: randomUUID(),
    date: localDate(new Date(), c.ctx.branch.timezone),
    accountId,
    note: "uji kas",
    lines: lines.map(([a, amount]) => ({ accountId: a, amount })),
    ...o,
  });
  const catat = (type: CashType, raw: object, k = c) => tx((t) => postCash(t, k.ctx, type, parseCash(raw, type)));
  const batal = (type: CashType, id: number, k = c) => tx((t) => voidCash(t, k.ctx, type, id, "uji batal"));
  try {
    const m = await catat(
      "IN",
      isi(kas, [
        [d.modal, "900000"],
        [d.pendapatan, "100000.50"],
      ]),
    );
    cek(
      "kas masuk dua akun",
      `${m.total} ${await saldo(A, kas)} ${await saldo(A, d.modal)} ${await saldo(A, d.pendapatan)}`,
      "1000000.5 1000000.50 -900000.00 -100000.50",
    );
    const raw = isi(kas, [[d.beban, "250000"]]);
    const k = await Promise.all([1, 2, 3].map(() => catat("OUT", raw)));
    cek(
      "kas keluar disimpan tiga kali bersamaan",
      `${new Set(k.map((x) => x.id)).size} ${await saldo(A, kas)} ${await saldo(A, d.beban)}`,
      "1 750000.50 250000.00",
    );
    const t1 = await catat("TRANSFER", isi(kas, [[bank, "500000"]], { note: "" }));
    cek("transfer kas ke bank", `${await saldo(A, kas)} ${await saldo(A, bank)}`, "250000.50 500000.00");
    cek(
      "nomor KASI, KASO, KASTR",
      [/KSIN/, /KASO/, /KASTR/].map((r, i) => r.test([m, k[0], t1][i].number)).join(),
      "true,true,true",
    );
    cek(
      "saldo kas di layar = buku besar",
      (await cashBalances(prisma, A)).find((x) => x.id === bank)!.balance.toFixed(2),
      "500000.00",
    );
    cek(
      "cabang lain tidak ikut",
      (await cashBalances(prisma, d.B.ctx.branch.id)).find((x) => x.id === bank)!.balance.toFixed(2),
      "0.00",
    );

    await tolak("akun utama bukan kas", () => catat("IN", isi(d.modal, [[d.beban, "1"]])), "bukan akun kas");
    await tolak("lawan kas lewat kas keluar", () => catat("OUT", isi(kas, [[bank, "1"]])), "Pakai Kas Transfer");
    await tolak("transfer ke akun biasa", () => catat("TRANSFER", isi(kas, [[d.beban, "1"]])), "bukan akun kas");
    await tolak("transfer ke kas yang sama", () => catat("TRANSFER", isi(kas, [[kas, "1"]])), "harus berbeda");
    await tolak(
      "transfer dua tujuan",
      () =>
        catat(
          "TRANSFER",
          isi(kas, [
            [bank, "1"],
            [c.akun.SO_KAS, "1"],
          ]),
        ),
      "Terlalu banyak",
    );
    for (const [key, nama] of [
      ["BELI_KREDIT", "hutang"],
      ["JUAL_KREDIT", "piutang"],
      ["ITEM_PERS", "persediaan"],
      ["PO_DP", "uang muka"],
    ])
      await tolak(`lawan akun ${nama}`, () => catat("OUT", isi(kas, [[c.akun[key], "1"]])), `adalah akun ${nama}`);
    const induk = await prisma.account.create({
      data: { code: `${P}-INDUK`, name: "Induk", type: "EXPENSE", isGroup: true },
    });
    const mati = await prisma.account.create({
      data: { code: `${P}-MATI`, name: "Mati", type: "EXPENSE", active: false },
    });
    await tolak("akun induk", () => catat("OUT", isi(kas, [[induk.id, "1"]])), "akun induk");
    await tolak("akun nonaktif", () => catat("OUT", isi(kas, [[mati.id, "1"]])), "nonaktif");
    await tolak("jumlah nol", () => catat("OUT", isi(kas, [[d.beban, "0"]])), "lebih dari 0");
    await tolak(
      "jumlah angka JavaScript",
      () => catat("OUT", { ...isi(kas, []), lines: [{ accountId: d.beban, amount: 5 }] }),
      "tidak valid",
    );
    await tolak("tanpa keterangan", () => catat("OUT", isi(kas, [[d.beban, "1"]], { note: " " })), "Isi keterangan");
    await tolak(
      "tanggal besok",
      () => catat("OUT", isi(kas, [[d.beban, "1"]], { date: "2099-01-01" })),
      "melewati hari ini",
    );
    const lampau = await catat("OUT", isi(kas, [[d.beban, "10"]], { date: "2026-01-31" }));
    cek(
      "tanggal mundur diterima di periode terbuka",
      localDate(
        (await prisma.cashTransaction.findUniqueOrThrow({ where: { id: lampau.id } })).date,
        c.ctx.branch.timezone,
      ),
      "2026-01-31",
    );
    await batal("OUT", lampau.id);

    await tolak("batal dari cabang lain", () => batal("OUT", k[0].id, d.B), "tidak ditemukan");
    await tolak("batal dengan jenis yang salah", () => batal("IN", k[0].id), "tidak ditemukan");
    const b = await Promise.allSettled([batal("OUT", k[0].id), batal("OUT", k[0].id)]);
    cek("batal serentak: satu berhasil", b.filter((x) => x.status === "fulfilled").length, 1);
    await tolak("kunci transaksi yang sudah batal", () => catat("OUT", raw), "sudah dibatalkan");
    await batal("TRANSFER", t1.id);
    await batal("IN", m.id);
    cek(
      "semua akun kembali nol",
      (await Promise.all([kas, bank, d.beban, d.modal, d.pendapatan].map((a) => saldo(A, a)))).join(" "),
      "0.00 0.00 0.00 0.00 0.00",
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
