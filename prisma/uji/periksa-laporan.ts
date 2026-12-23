// Pemeriksaan bersama: laporan dokumen harus sama dengan buku besar untuk periode yang sama. Dipakai uji acak dan uji laporan.
import { Prisma } from "../../src/generated/prisma/client";
import { localDate, startOfLocalDay } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { shiftSummary } from "../../src/lib/pos/shift";
import { orderState } from "../../src/lib/purchase/orders";
import { findReport } from "../../src/lib/report/registry";
import type { Db, ReportCtx, Row } from "../../src/lib/report/types";
import { addDays } from "../../src/lib/stock/stock-card";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export async function konteks(
  branchIds: number[],
  from: string,
  to: string,
  values: Record<string, string> = {},
): Promise<ReportCtx> {
  const branches = await prisma.branch.findMany({ where: { id: { in: branchIds } }, orderBy: { id: "asc" } });
  return {
    branches: branches.map((b) => ({
      ...b,
      from: startOfLocalDay(from, b.timezone)!,
      until: startOfLocalDay(addDays(to, 1)!, b.timezone)!,
    })),
    active: branches[0],
    from,
    to,
    values,
    can: () => true,
  };
}

/** Jalankan laporan: total menurut judul kolom (tanpa " (Rp)"), dan semua barisnya. */
export async function lapor(kelompok: string, slug: string, ctx: ReportCtx, db: Db = prisma) {
  const { def } = findReport(kelompok, slug)!;
  const nama = def.columns.map((c) => c.header.replace(" (Rp)", ""));
  const s = await def.summary(db, ctx);
  const rows = await def.rows(db, ctx, { skip: 0, take: 100_000 });
  const total = Object.fromEntries((s.totals ?? []).flatMap((t, i) => (t === null ? [] : [[nama[i], new D(t)]])));
  const isi = (r: Row) => Object.fromEntries(r.cells.map((c, i) => [nama[i], c])) as Record<string, string | null>;
  return { n: s.n, total: total as Record<string, Dec>, rows, baris: rows.map(isi) };
}

/** Saldo (debit - kredit) beberapa akun dari jurnal jenis tertentu di periode laporan. Akun diambil dari Setting Perkiraan. */
export async function besar(ctx: ReportCtx, refTypes: string[], keys: string[] | "BANK", extra: number[] = []) {
  let sum = new D(0);
  for (const b of ctx.branches) {
    const bank = await prisma.bank.findMany({ select: { debitAccountId: true, creditAccountId: true } });
    const dompet = await prisma.eMoneyProduct.findMany({ select: { accountId: true } });
    const akun =
      keys === "BANK"
        ? [...bank.flatMap((x) => [x.debitAccountId, x.creditAccountId]), ...dompet.map((x) => x.accountId)].filter(
            (x) => x !== null,
          )
        : (await prisma.accountMapping.findMany({ where: { branchId: b.id, key: { in: keys } } })).map(
            (m) => m.accountId,
          );
    const r = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: {
        accountId: { in: [...new Set([...akun, ...extra])] },
        journal: { branchId: b.id, refType: { in: refTypes }, date: { gte: b.from, lt: b.until } },
      },
    });
    sum = sum.add(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
  }
  return sum;
}
const berpasangan = (t: string) => [t, `${t}_VOID`];

/** Laporan pembelian dibanding jurnalnya, rincian dibanding rekap, dan pesanan dibanding hitungan layanannya. */
export async function laporanBeliTidakCocok(ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const sama = (nama: string, a: Dec, b: Dec) => {
    if (!a.eq(b)) beda.push(`laporan ${nama}: ${a.toFixed(2)}, seharusnya ${b.toFixed(2)}`);
  };
  const faktur = await lapor("pembelian", "pembelian", ctx);
  const PB = berpasangan("PURCHASE");
  // akun pilihan per faktur (ikut iPOS): pajak, akun kas tunai, dan kas yang membayar biaya terpisah
  const branchId = { in: ctx.branches.map((b) => b.id) };
  const pilihan = await prisma.document.findMany({
    where: { branchId, type: "PURCHASE" },
    select: { taxAccountId: true, otherCostFromId: true },
  });
  const kasPilihan = await prisma.payment.findMany({
    where: { branchId, cashAccountId: { not: null }, allocations: { some: { document: { type: "PURCHASE" } } } },
    select: { cashAccountId: true },
  });
  const ada = (xs: (number | null)[]) => xs.filter((x) => x !== null);
  const kasLain = ada([...kasPilihan.map((p) => p.cashAccountId), ...pilihan.map((d) => d.otherCostFromId)]);
  sama("pembelian: hutang", faktur.total.Hutang, (await besar(ctx, PB, ["BELI_KREDIT"])).neg());
  sama(
    "pembelian: pajak",
    faktur.total.Pajak,
    await besar(ctx, PB, ["BELI_PAJAK"], ada(pilihan.map((d) => d.taxAccountId))),
  );
  sama("pembelian: DP", faktur.total.DP, (await besar(ctx, PB, ["PO_DP"])).neg());
  sama(
    "pembelian: dibayar dan biaya terpisah",
    faktur.total.Dibayar.add(faktur.total["Biaya dibayar terpisah"]),
    (await besar(ctx, PB, ["BELI_TUNAI"], kasLain)).add(await besar(ctx, PB, "BANK")).neg(),
  );
  sama(
    "pembelian: barang + pajak + biaya = total",
    faktur.total["Nilai barang"].add(faktur.total.Pajak).add(faktur.total["Biaya lain"]),
    faktur.total.Total,
  );
  const harian = await lapor("pembelian", "harian", ctx);
  sama("pembelian harian: total = rekap", harian.total["Total pembelian"], faktur.total.Total);
  sama("pembelian harian: tunai = dibayar", harian.total["Bayar tunai"], faktur.total.Dibayar);
  sama("pembelian harian: kredit = hutang", harian.total.Kredit, faktur.total.Hutang);
  sama(
    "pembelian: rincian = rekap",
    (await lapor("pembelian", "pembelian-rincian", ctx)).total["Nilai bersih"],
    faktur.total["Nilai barang"],
  );
  const retur = await lapor("pembelian", "retur", ctx);
  const RB = berpasangan("PURCHASE_RETURN");
  sama("retur beli: potong hutang", retur.total["Potong hutang"], await besar(ctx, RB, ["RB_KREDIT"]));
  // retur tanpa faktur boleh memilih akun pajak, akun biaya, dan kas pembayar biaya; uang kembali boleh ke kas pilihan
  const returPilihan = await prisma.document.findMany({
    where: { branchId, type: "PURCHASE_RETURN" },
    select: { taxAccountId: true, otherCostFromId: true },
  });
  const kasRetur = await prisma.payment.findMany({
    where: { branchId, cashAccountId: { not: null }, allocations: { some: { document: { type: "PURCHASE_RETURN" } } } },
    select: { cashAccountId: true },
  });
  sama(
    "retur beli: pajak",
    retur.total.Pajak,
    (await besar(ctx, RB, ["RB_PAJAK"], ada(returPilihan.map((d) => d.taxAccountId)))).neg(),
  );
  sama(
    "retur beli: uang kembali dan biaya terpisah",
    retur.total["Uang kembali"].sub(retur.total["Biaya dibayar terpisah"] ?? new D(0)),
    (
      await besar(
        ctx,
        RB,
        ["RB_TUNAI"],
        ada([...kasRetur.map((p) => p.cashAccountId), ...returPilihan.map((d) => d.otherCostFromId)]),
      )
    ).add(await besar(ctx, RB, "BANK")),
  );
  sama(
    "retur beli: barang + pajak + biaya = total",
    retur.total["Nilai barang"].add(retur.total.Pajak).add(retur.total["Biaya lain"]),
    retur.total.Total,
  );
  sama("retur beli: total", retur.total["Potong hutang"].add(retur.total["Uang kembali"]), retur.total.Total);
  sama(
    "retur beli: rincian = rekap",
    (await lapor("pembelian", "retur-rincian", ctx)).total["Nilai bersih"],
    retur.total["Nilai barang"],
  );
  for (const kelompok of ["barang", "jenis", "supplier"]) {
    const { total: t } = await lapor("pembelian", "per-item", { ...ctx, values: { ...ctx.values, kelompok } });
    sama(`pembelian per ${kelompok}`, t.Pembelian, faktur.total["Nilai barang"]);
    sama(`retur beli per ${kelompok}`, t.Retur, retur.total["Nilai barang"]);
  }
  beda.push(...(await pesananTidakCocok("pembelian", ctx)));
  beda.push(...(await iposTidakCocok("pembelian", ctx)));
  return beda;
}

/** Biaya yang ditanggung toko: mendebit akun biaya lain dan mengurangi kas (BIAYA_POTONG = akun tunai), tanpa ikut di laporan. */
async function biayaToko(ctx: ReportCtx, macam: string): Promise<Dec> {
  const docs = await prisma.document.findMany({
    where: { type: macam as "SALE", storeCost: { gt: 0 }, branchId: { in: ctx.branches.map((b) => b.id) } },
  });
  return docs.reduce((s, d) => {
    const b = ctx.branches.find((x) => x.id === d.branchId)!;
    const masuk = (t: Date | null) => Number(t !== null && t >= b.from && t < b.until);
    return d.status === "DRAFT" ? s : s.add(d.storeCost.mul(masuk(d.date) - masuk(d.voidedAt)));
  }, new D(0));
}

/**
 * Laporan penjualan dibanding jurnalnya. Nilai barang = pendapatan dikurangi akun potongan; poin yang dipakai membayar
 * dijurnal ke akun potongan juga, jadi harus ditambahkan kembali. Biaya lain dan pajak punya akunnya sendiri.
 */
export async function laporanJualTidakCocok(ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const sama = (nama: string, a: Dec, b: Dec) => {
    if (!a.eq(b)) beda.push(`laporan ${nama}: ${a.toFixed(2)}, seharusnya ${b.toFixed(2)}`);
  };
  const PENDAPATAN = ["ITEM_JUAL", "ITEM_JASA", "ITEM_NONINVENTORY"];
  for (const [macam, KODE] of [
    ["SALE", "JUAL"],
    ["POS_SALE", "KSR"],
  ]) {
    const c = { ...ctx, values: { ...ctx.values, macam } };
    const { total: t } = await lapor("penjualan", "penjualan", c);
    const J = berpasangan(macam);
    const akun = (...keys: string[]) => besar(ctx, J, keys);
    const nama = `penjualan ${macam}`;
    const toko = await biayaToko(ctx, macam);
    sama(`${nama}: piutang`, t.Piutang, await akun(`${KODE}_KREDIT`));
    sama(`${nama}: pajak`, t.Pajak, (await akun(`${KODE}_PAJAK`)).neg());
    sama(`${nama}: DP`, t.DP, await akun("SO_DP"));
    sama(`${nama}: biaya lain`, t["Biaya lain"], (await akun(`${KODE}_BIAYA`)).neg().add(toko));
    sama(`${nama}: dibayar`, t.Dibayar, (await akun(`${KODE}_TUNAI`)).add(await besar(ctx, J, "BANK")).add(toko));
    sama(`${nama}: nilai barang`, t["Nilai barang"], (await akun(...PENDAPATAN, `${KODE}_POT`)).neg().add(t.Poin));
    sama(`${nama}: potongan nota dan poin`, t["Potongan nota"].add(t.Poin), await akun(`${KODE}_POT`));
    sama(`${nama}: jumlah`, t["Nilai barang"].add(t.Pajak).add(t["Biaya lain"]).add(t.Pembulatan), t.Total);
    sama(
      `${nama}: rincian = rekap`,
      (await lapor("penjualan", "penjualan-rincian", c)).total["Nilai bersih"],
      t["Nilai barang"],
    );
  }
  const { total: r } = await lapor("penjualan", "retur", ctx);
  const RJ = berpasangan("SALES_RETURN");
  const akun = (...keys: string[]) => besar(ctx, RJ, keys);
  sama("retur jual: potong piutang", r["Potong piutang"], (await akun("RJ_KREDIT")).neg());
  sama("retur jual: pajak", r.Pajak, await akun("RJ_PAJAK"));
  sama("retur jual: uang kembali", r["Uang kembali"], (await akun("RJ_TUNAI")).add(await besar(ctx, RJ, "BANK")).neg());
  sama("retur jual: nilai barang", r["Nilai barang"], (await akun(...PENDAPATAN, "RJ_POT")).add(r["Kembali poin"]));
  sama("retur jual: jumlah", r["Potong piutang"].add(r["Uang kembali"]).add(r["Kembali poin"]), r.Total);
  sama(
    "retur jual: rincian = rekap",
    (await lapor("penjualan", "retur-rincian", ctx)).total["Nilai bersih"],
    r["Nilai barang"],
  );
  // rekap per barang dan per supplier: sama dengan penjualan dikurangi retur, dan HPP-nya sama dengan akun HPP
  const semuaJual = (await lapor("penjualan", "penjualan", ctx)).total["Nilai barang"];
  const J = ["SALE", "POS_SALE", "SALES_RETURN"].flatMap(berpasangan);
  const hpp = await besar(ctx, J, ["ITEM_HPP"]);
  for (const slug of ["per-item", "per-supplier", "per-wilayah", "per-wilayah-jenis"]) {
    const { total: t, baris } = await lapor("penjualan", slug, ctx);
    sama(`${slug}: penjualan`, t.Penjualan, semuaJual);
    sama(`${slug}: retur`, t.Retur, r["Nilai barang"]);
    sama(`${slug}: HPP`, t.HPP, hpp);
    sama(`${slug}: laba kotor`, t["Laba kotor"], semuaJual.sub(r["Nilai barang"]).sub(hpp));
    const laba = baris.reduce((s, b) => s.add(b["Laba kotor"]!), new D(0));
    sama(`${slug}: jumlah baris`, laba, t["Laba kotor"]);
  }
  const sub = await lapor("penjualan", "per-wilayah", { ...ctx, values: { ...ctx.values, tingkat: "sub" } });
  sama("per sub wilayah: penjualan", sub.total.Penjualan, semuaJual);
  // laba per nota dan per barang hanya penjualannya, tanpa retur
  const hppJual = await besar(ctx, ["SALE", "POS_SALE"].flatMap(berpasangan), ["ITEM_HPP"]);
  for (const [slug, kolom] of [
    ["laba-nota", "Penjualan"],
    ["laba-rinci", "Nilai bersih"],
  ]) {
    const { total: t } = await lapor("penjualan", slug, ctx);
    sama(`${slug}: penjualan`, t[kolom], semuaJual);
    sama(`${slug}: HPP`, t.HPP, hppJual);
    sama(`${slug}: laba`, t["Laba kotor"], semuaJual.sub(hppJual));
  }
  const harian = await lapor("penjualan", "grafik-harian", ctx);
  sama("grafik harian", harian.total["Penjualan bersih"], semuaJual.sub(r["Nilai barang"]));
  const nHari = Math.round((Date.parse(ctx.to) - Date.parse(ctx.from)) / 86_400_000) + 1;
  if (harian.n !== nHari) beda.push(`grafik harian: ${harian.n} hari, seharusnya ${nHari}`);
  const poin = await lapor("penjualan", "poin-pelanggan", ctx);
  const gerakPoin = await prisma.pointMovement.aggregate({
    _sum: { points: true },
    where: { OR: ctx.branches.map((b) => ({ branchId: b.id, date: { gte: b.from, lt: b.until } })) },
  });
  sama("poin pelanggan", poin.total.Perubahan, new D(gerakPoin._sum.points ?? 0));
  sama("poin per bulan", (await lapor("penjualan", "poin-bulanan", ctx)).total.Perubahan, poin.total.Perubahan);
  // semua uang nontunai penjualan sama dengan akun bank dan e-money
  const UANG = [...J, ...["SO_DP", "SO_DP_RETURN", "BAYAR_PIUTANG"].flatMap(berpasangan)];
  const nontunai = await lapor("penjualan", "pembayaran-kartu", { ...ctx, values: { cara: "NONTUNAI" } });
  sama("pembayaran nontunai", nontunai.total.Bersih, await besar(ctx, UANG, "BANK"));
  if (nontunai.baris.some((b) => !b.Asal || !b["Cara bayar"])) beda.push("pembayaran nontunai: asal tidak dikenal");
  // tiap shift: angkanya sama dengan ringkasan di layar shift
  for (const { id, cells } of (await lapor("penjualan", "shift-kasir", ctx)).rows) {
    const s = await shiftSummary(prisma, Number(id));
    const lain = s.nonCash.reduce((t, x) => t.add(x.amount), new D(0));
    const harus = [s.posted, s.voided, null, s.cashSales, lain, s.openingCash, s.drawerIn, s.drawerOut, s.expectedCash];
    harus.forEach((h, i) => {
      if (h !== null) sama(`shift ${id} kolom ${i + 4}`, new D(cells[i + 4]!), new D(h));
    });
  }

  // komisi: laporan sama dengan dokumennya dan dengan akun bebannya
  const berkomisi = await prisma.document.findMany({
    where: {
      branchId: { in: ctx.branches.map((b) => b.id) },
      sales: { some: {} },
      status: { not: "DRAFT" },
      type: { not: "SALES_ORDER" },
    },
    include: { sales: true },
  });
  let komisi = new D(0);
  for (const x of berkomisi) {
    const b = ctx.branches.find((y) => y.id === x.branchId)!;
    const masuk = (t: Date | null) => t !== null && t >= b.from && t < b.until;
    const isi = x.sales.reduce((s, y) => s.add(y.commission), new D(0));
    komisi = komisi.add(isi.mul(Number(masuk(x.date)) - Number(masuk(x.voidedAt))));
  }
  sama("komisi", (await lapor("penjualan", "komisi", ctx)).total["Komisi bersih"], komisi);
  sama("komisi: rincian = rekap", (await lapor("penjualan", "komisi-rincian", ctx)).total.Komisi, komisi);
  const KOMISI = ["SALE", "POS_SALE", "SALES_RETURN"].flatMap((t) => berpasangan(`${t}_KOMISI`));
  const beban = await prisma.journalLine.aggregate({
    _sum: { debit: true, credit: true },
    where: {
      OR: ctx.branches.map((b) => ({
        journal: { branchId: b.id, refType: { in: KOMISI }, date: { gte: b.from, lt: b.until } },
        account: { mappings: { some: { branchId: b.id, key: { in: ["KSR_KOMISI", "JUAL_KOMISI", "RJ_KOMISI"] } } } },
      })),
    },
  });
  sama("komisi: beban di buku besar", komisi, new D(beban._sum.debit ?? 0).sub(beban._sum.credit ?? 0));
  beda.push(...(await pesananTidakCocok("penjualan", ctx)));
  beda.push(...(await iposTidakCocok("penjualan", ctx)));
  return beda;
}

/**
 * Hutang dan piutang beredar per tanggal (ctx.to) dibanding saldo akunnya sampai hari itu. Umur dan beredar harus berjumlah sama.
 * Hanya berlaku bila tidak ada jurnal manual ke akun hutang atau piutang.
 */
export async function tagihanTidakCocok(ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const awal = { ...ctx, branches: ctx.branches.map((b) => ({ ...b, from: new Date(0) })) };
  const jenis = await prisma.journal.findMany({
    where: { branchId: { in: ctx.branches.map((b) => b.id) } },
    select: { refType: true },
    distinct: ["refType"],
  });
  for (const [apa, key, FAKTUR, BAYAR, RETUR, POTONGAN] of [
    ["hutang", "BELI_KREDIT", ["PURCHASE", "SALDO_HUTANG"], "BAYAR_HUTANG", "PURCHASE_RETURN", "HU_POT"],
    ["piutang", "JUAL_KREDIT", ["SALE", "SALDO_PIUTANG"], "BAYAR_PIUTANG", "SALES_RETURN", "PI_POT"],
  ] as const) {
    const akun = await besar(
      awal,
      jenis.map((j) => j.refType),
      [key],
    );
    const saldo = apa === "hutang" ? akun.neg() : akun;
    const beredar = await lapor("hutang-piutang", `${apa}-beredar`, ctx);
    const umur = await lapor("hutang-piutang", `${apa}-umur`, ctx);
    const total = umur.total[`Total ${apa}`];
    for (const [nama, nilai] of [
      [`${apa} beredar`, beredar.total[`Sisa ${apa}`]],
      [`umur ${apa}`, total],
      [
        `kelompok umur ${apa}`,
        Object.entries(umur.total).reduce((s, [k, v]) => (/hari|tempo/.test(k) ? s.add(v) : s), new D(0)),
      ],
    ] as const)
      if (!nilai.eq(saldo)) beda.push(`laporan ${nama} per ${ctx.to}: ${nilai}, akun ${saldo}`);
    if (apa === "piutang")
      for (const slug of ["piutang-per-sales", "piutang-per-wilayah"]) {
        const { total: t } = await lapor("hutang-piutang", slug, ctx);
        if (!t["Total piutang"].eq(saldo) || !t["Belum jatuh tempo"].add(t["Lewat jatuh tempo"]).eq(saldo))
          beda.push(`laporan ${slug}: ${t["Total piutang"]}, akun ${saldo}`);
      }
    // dengan periode sejak awal, sisa tiap faktur harus berjumlah sama dengan yang beredar
    const transaksi = await lapor("hutang-piutang", `${apa}-transaksi`, awal);
    if (!transaksi.total[`Sisa ${apa}`].eq(saldo))
      beda.push(`laporan ${apa} per transaksi: ${transaksi.total[`Sisa ${apa}`]}, akun ${saldo}`);
    if (!umur.total["Jumlah faktur"].eq(beredar.n)) beda.push(`umur ${apa}: jumlah faktur berbeda`);

    // mutasi periode: tiap kolom dibanding jurnal jenisnya, saldo awal dibanding saldo akun sebelum periode
    const arah = (v: Dec) => (apa === "hutang" ? v.neg() : v);
    const sama = (nama: string, a: Dec, b: Dec) => {
      if (!a.eq(b)) beda.push(`${nama} ${apa} ${ctx.from}..${ctx.to}: ${a}, seharusnya ${b}`);
    };
    const { total: m, baris } = await lapor("hutang-piutang", `${apa}-mutasi`, ctx);
    const diPeriode = await besar(
      ctx,
      jenis.map((j) => j.refType),
      [key],
    );
    sama("mutasi: saldo awal", m["Saldo awal"], saldo.sub(arah(diPeriode)));
    sama("mutasi: faktur", m.Faktur, arah(await besar(ctx, FAKTUR.flatMap(berpasangan), [key])));
    sama("mutasi: retur", m.Retur.neg(), arah(await besar(ctx, berpasangan(RETUR), [key])));
    sama("mutasi: pembayaran", m.Pembayaran.add(m.Potongan).neg(), arah(await besar(ctx, berpasangan(BAYAR), [key])));
    sama("mutasi: potongan", m.Potongan, arah(await besar(ctx, berpasangan(BAYAR), [POTONGAN])));
    sama("mutasi: saldo akhir", m["Saldo akhir"], saldo);

    const bayar = (await lapor("hutang-piutang", `${apa}-pembayaran`, ctx)).total;
    sama("pembayaran: uang", bayar.Uang, m.Pembayaran);
    sama("pembayaran: potongan", bayar.Potongan, m.Potongan);

    // buku bantu: saldo berjalan ditelusuri ulang baris demi baris, dan baris terakhir tiap pihak = saldo akhir mutasinya
    const buku = await lapor("hutang-piutang", `${apa}-buku`, ctx);
    sama("buku bantu: saldo akhir", buku.total.Saldo, saldo);
    const pihak = apa === "hutang" ? "Supplier" : "Pelanggan";
    const akhir = new Map<string, Dec>();
    for (const b of buku.baris) {
      const nama = b[pihak]!;
      const seharusnya =
        b.Nomor === "Saldo awal" ? new D(b.Saldo!) : akhir.get(nama)!.add(b.Bertambah!).sub(b.Berkurang!);
      sama(`buku bantu: ${nama} ${b.Nomor}`, new D(b.Saldo!), seharusnya);
      akhir.set(nama, seharusnya);
    }
    for (const b of baris) sama(`buku bantu: ${b[pihak]}`, akhir.get(b[pihak]!) ?? new D(0), new D(b["Saldo akhir"]!));
  }
  beda.push(...(await iposTidakCocok("hutang", ctx)));
  return beda;
}

/** Item masuk, item keluar, dan transfer dibanding jurnal dan isi gudang transit. Periodenya harus memuat semua transfer. */
export async function persediaanTidakCocok(ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const sama = (nama: string, a: Dec, b: Dec, toleransi: Dec | number = 0) => {
    if (a.sub(b).abs().gt(toleransi)) beda.push(`laporan ${nama}: ${a}, seharusnya ${b}`);
  };
  const masuk = (await lapor("persediaan", "item-masuk", ctx)).total.Nilai;
  sama("item masuk", masuk, (await besar(ctx, berpasangan("ITEM_IN"), ["IM_HPP"])).neg());
  const keluar = (await lapor("persediaan", "item-keluar", ctx)).total.Nilai;
  sama("item keluar", keluar, await besar(ctx, ["ITEM_OUT", "POINT_REDEEM"].flatMap(berpasangan), ["IK_HPP"]));
  const opname = (await lapor("persediaan", "item-opname", ctx)).total["Nilai selisih"];
  sama("item opname", opname, (await besar(ctx, berpasangan("OPNAME"), ["OP_HPP"])).neg());
  // barang antar cabang dinilai lagi saat diterima, jadi boleh berbeda satu sen per baris
  const transfer = (values: Record<string, string>) =>
    lapor("persediaan", "transfer", { ...ctx, values: { ...ctx.values, ...values } });
  const kirim = await transfer({ arah: "kirim", status: "SELESAI" });
  sama("transfer diterima", kirim.total.Nilai, await besar(ctx, ["TRANSFER"], ["TR_ANTAR"]), new D(kirim.n).div(100));
  const jalan = await transfer({ arah: "kirim", status: "JALAN" }); // gudang transit milik pengirim
  const transit = await prisma.stockMovement.aggregate({
    _sum: { value: true },
    where: { warehouse: { isTransit: true, branchId: { in: ctx.branches.map((b) => b.id) } } },
  });
  const gerak = kirim.n + jalan.n + (await transfer({ status: "BATAL" })).n;
  sama("transfer dalam perjalanan", jalan.total.Nilai, transit._sum.value ?? new D(0), new D(gerak).div(100));
  sama("transfer batal saling meniadakan", (await transfer({ status: "BATAL" })).total.Nilai, new D(0));
  return beda;
}

/** Mutasi stok dibanding saldo akun persediaan, dan nomor seri "di stok" dibanding jumlah stok barang berseri pada tanggal akhir. */
export async function stokTidakCocok(ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const mutasi = (await lapor("persediaan", "mutasi-stok", ctx)).total;
  let [buku, serial, pindah] = [new D(0), new D(0), 0];
  for (const b of ctx.branches) {
    const akun = await prisma.accountMapping.findMany({ where: { branchId: b.id, key: "ITEM_PERS" } });
    const g = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountId: { in: akun.map((a) => a.accountId) }, journal: { branchId: b.id, date: { lt: b.until } } },
    });
    buku = buku.add(g._sum.debit ?? 0).sub(g._sum.credit ?? 0);
    const milik = { warehouse: { branchId: b.id }, date: { lt: b.until } };
    const q = await prisma.stockMovement.aggregate({
      _sum: { qty: true },
      where: { ...milik, item: { useSerial: true } },
    });
    serial = serial.add(q._sum.qty ?? 0);
    pindah += await prisma.stockMovement.count({ where: { ...milik, qty: { gt: 0 } } });
  }
  // barang yang kembali atau pindah dibulatkan per lapisan, sedangkan jurnalnya per baris: paling banyak satu sen per gerakan
  if (mutasi["Nilai akhir"].sub(buku).abs().gt(new D(pindah).div(100)))
    beda.push(`laporan mutasi stok: ${mutasi["Nilai akhir"]}, akun persediaan ${buku}`);
  const akhir = mutasi["Nilai awal"].add(mutasi["Nilai masuk"]).sub(mutasi["Nilai keluar"]);
  if (!akhir.eq(mutasi["Nilai akhir"])) beda.push("laporan mutasi stok: awal + masuk - keluar tidak sama dengan akhir");
  let ada = 0;
  for (const keadaan of ["IN_STOCK", "TRANSIT"])
    ada += (await lapor("persediaan", "serial", { ...ctx, values: { ...ctx.values, keadaan } })).n;
  if (!serial.eq(ada)) beda.push(`laporan nomor seri: ${ada} di stok, menurut mutasi ${serial}`);
  beda.push(...(await iposTidakCocok("persediaan", ctx)));
  return beda;
}

/** Laporan kas dibanding mutasi tiap akun kas dan bank di buku besar, dan laporan jurnal dibanding seluruh baris jurnal. */
export async function kasJurnalTidakCocok(ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const [masuk, keluar, pindah] = [
    await lapor("akuntansi", "kas-masuk", ctx),
    await lapor("akuntansi", "kas-keluar", ctx),
    await lapor("akuntansi", "kas-transfer", ctx),
  ];
  const jumlah = (baris: typeof masuk.baris, kolom: string, akun: string) =>
    baris.filter((r) => r[kolom] === akun).reduce((s, r) => s.add(r.Jumlah!), new D(0));
  const periode = { OR: ctx.branches.map((b) => ({ branchId: b.id, date: { gte: b.from, lt: b.until } })) };
  const saldo = (s: { debit: Dec | null; credit: Dec | null }) => new D(s.debit ?? 0).sub(s.credit ?? 0);
  const refType = { in: ["KAS_MASUK", "KAS_KELUAR", "KAS_TRANSFER"].flatMap(berpasangan) };
  const baris = await prisma.journalLine.groupBy({
    by: ["accountId"],
    _sum: { debit: true, credit: true },
    where: { journal: { ...periode, refType } },
  });
  const akun = await prisma.account.findMany({ where: { id: { in: baris.map((b) => b.accountId) } } });
  for (const a of akun) {
    const nama = `${a.code} ${a.name}`;
    const laporan = jumlah(masuk.baris, "Masuk ke", nama)
      .sub(jumlah(masuk.baris, "Dari perkiraan", nama))
      .sub(jumlah(keluar.baris, "Keluar dari", nama))
      .add(jumlah(keluar.baris, "Untuk perkiraan", nama))
      .sub(jumlah(pindah.baris, "Dari", nama))
      .add(jumlah(pindah.baris, "Ke", nama));
    const buku = saldo(baris.find((b) => b.accountId === a.id)!._sum);
    if (!laporan.eq(buku)) beda.push(`laporan kas ${nama}: ${laporan}, buku besar ${buku}`);
  }
  const jurnal = await lapor("akuntansi", "jurnal", ctx);
  const semua = await prisma.journalLine.aggregate({
    _count: true,
    _sum: { debit: true },
    where: { journal: periode },
  });
  const total = semua._sum.debit ?? new D(0);
  if (jurnal.n !== semua._count || !jurnal.total.Debit.eq(total) || !jurnal.total.Kredit.eq(total))
    beda.push(
      `laporan jurnal: ${jurnal.n} baris ${jurnal.total.Debit}/${jurnal.total.Kredit}, seharusnya ${semua._count} baris ${total}`,
    );
  return beda;
}

/** Neraca saldo dibanding jumlah jurnal tiap akun, dan buku besar (saldo awal, saldo berjalan, saldo akhir) dibanding neraca saldo. */
export async function bukuTidakCocok(ctx: ReportCtx, db: Db = prisma): Promise<string[]> {
  const beda: string[] = [];
  const neraca = await lapor("akuntansi", "neraca-saldo", ctx, db);
  for (const k of ["Awal", "Mutasi", "Akhir"])
    if (!neraca.total[`${k} debit`].eq(neraca.total[`${k} kredit`])) beda.push(`neraca saldo: ${k} tidak seimbang`);
  const jumlah = new Map<number, [Dec, Dec]>();
  for (const b of ctx.branches)
    for (const [i, batas] of [b.from, b.until].entries())
      for (const r of await db.journalLine.groupBy({
        by: ["accountId"],
        _sum: { debit: true, credit: true },
        where: { journal: { branchId: b.id, date: { lt: batas } } },
      })) {
        const x = jumlah.get(r.accountId) ?? [new D(0), new D(0)];
        x[i] = x[i].add(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
        jumlah.set(r.accountId, x);
      }
  const buku = await lapor("akuntansi", "buku-besar", ctx, db);
  const barisAkun = new Map<string, typeof buku.baris>();
  for (const r of buku.baris) barisAkun.set(r.Kode!, [...(barisAkun.get(r.Kode!) ?? []), r]);
  for (const a of await db.account.findMany({ where: { id: { in: [...jumlah.keys()] } } })) {
    const [awal, akhir] = jumlah.get(a.id)!;
    const n = neraca.baris.find((r) => r.Kode === a.code);
    const baris = barisAkun.get(a.code) ?? [];
    if (!n || baris.length === 0) {
      if (!awal.isZero() || !akhir.isZero()) beda.push(`${a.code} hilang dari neraca saldo atau buku besar`);
      continue;
    }
    const tanda = ["ASSET", "COGS", "EXPENSE", "OTHER_EXPENSE"].includes(a.type) ? 1 : -1;
    for (const [nama, isi, harus] of [
      ["neraca saldo awal", new D(n["Awal debit"]!).sub(n["Awal kredit"]!), awal],
      ["neraca saldo akhir", new D(n["Akhir debit"]!).sub(n["Akhir kredit"]!), akhir],
      ["buku besar saldo awal", new D(baris[0].Saldo!).mul(tanda), awal],
      ["buku besar saldo berjalan", new D(baris.at(-2)!.Saldo!).mul(tanda), akhir],
      ["buku besar saldo akhir", new D(baris.at(-1)!.Saldo!).mul(tanda), akhir],
    ] as const)
      if (!isi.eq(harus)) beda.push(`${nama} ${a.code}: ${isi}, seharusnya ${harus}`);
  }
  for (const k of ["Debit", "Kredit"])
    if (!buku.total[k].eq(neraca.total[`Mutasi ${k.toLowerCase()}`])) beda.push(`buku besar: total ${k} berbeda`);
  return beda;
}

/** Laba rugi, neraca, dan neraca lajur dibanding jumlah jurnal menurut tipe akun. */
export async function labaNeracaTidakCocok(ctx: ReportCtx, db: Db = prisma): Promise<string[]> {
  const beda: string[] = [];
  const sama = (nama: string, a: Dec, b: Dec) => {
    if (!a.eq(b)) beda.push(`${nama}: ${a}, seharusnya ${b}`);
  };
  const LABA = ["REVENUE", "COGS", "EXPENSE", "OTHER_INCOME", "OTHER_EXPENSE"] as const;
  const TUTUP = { refType: { in: ["TUTUP_TAHUN", "TUTUP_TAHUN_VOID"] } };
  const nol = new D(0);
  let [labaPeriode, labaSemua, aset] = [nol, nol, nol];
  for (const b of ctx.branches) {
    const jumlah = async (types: readonly (typeof LABA)[number][] | ["ASSET"], journal: Prisma.JournalWhereInput) => {
      const r = await db.journalLine.aggregate({
        _sum: { debit: true, credit: true },
        where: { account: { type: { in: [...types] } }, journal: { branchId: b.id, ...journal } },
      });
      return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
    };
    const periode = { gte: b.from, lt: b.until };
    labaPeriode = labaPeriode.sub(await jumlah(LABA, { date: periode, NOT: TUTUP }));
    labaSemua = labaSemua.sub(await jumlah(LABA, { date: { lt: b.until }, NOT: { ...TUTUP, date: periode } }));
    aset = aset.add(await jumlah(["ASSET"], { date: { lt: b.until } }));
  }
  const baris = (r: Awaited<ReturnType<typeof lapor>>, nama: string) =>
    new D(r.baris.find((x) => x.Perkiraan === nama)?.Jumlah ?? "NaN");
  const jumlahRincian = (r: Awaited<ReturnType<typeof lapor>>) =>
    r.rows.filter((x) => x.level === 1).reduce((s, x) => s.add(x.cells[2]!), nol);
  const rugi = await lapor("akuntansi", "laba-rugi", ctx, db);
  sama("laba rugi: laba bersih", baris(rugi, "Laba (rugi) bersih"), labaPeriode);
  const bagian = ["Jumlah pendapatan", "Jumlah HPP", "Jumlah biaya", "Jumlah pendapatan lain", "Jumlah biaya lain"].map(
    (n) => baris(rugi, n),
  );
  sama(
    "laba rugi: pendapatan - HPP - biaya + pendapatan lain - biaya lain",
    bagian[0].sub(bagian[1]).sub(bagian[2]).add(bagian[3]).sub(bagian[4]),
    labaPeriode,
  );
  sama(
    "laba rugi: rincian = jumlah",
    jumlahRincian(rugi),
    bagian.reduce((s, x) => s.add(x), nol),
  );
  // laba rugi sejak awal tahun dibanding laba rugi biasa untuk rentang yang sama
  const ytd = await lapor("akuntansi", "laba-rugi-ytd", ctx, db);
  const rentang = async (hari: string) => {
    const c = { ...ctx, branches: ctx.branches.map((b) => ({ ...b, from: startOfLocalDay(hari, b.timezone)! })) };
    return baris(await lapor("akuntansi", "laba-rugi", c, db), "Laba (rugi) bersih");
  };
  const bersih = ytd.baris.find((x) => x.Perkiraan === "Laba (rugi) bersih")!;
  sama("laba rugi YTD: bulan ini", new D(bersih["Bulan ini"]!), await rentang(`${ctx.to.slice(0, 8)}01`));
  sama("laba rugi YTD: setahun", new D(bersih["Sejak 1 Januari"]!), await rentang(`${ctx.to.slice(0, 4)}-01-01`));
  if ((await lapor("akuntansi", "jurnal-tidak-seimbang", ctx, db)).n) beda.push("ada jurnal yang tidak seimbang");
  const neraca = await lapor("akuntansi", "neraca", ctx, db);
  sama("neraca: aset", baris(neraca, "Jumlah aktiva"), aset);
  sama("neraca: kewajiban dan modal", baris(neraca, "Jumlah kewajiban dan modal"), aset);
  sama("neraca: rincian = jumlah", jumlahRincian(neraca), aset.mul(2));
  for (const r of [rugi, neraca])
    if (new Set(r.rows.map((x) => x.id)).size !== r.rows.length) beda.push("ada baris dengan pengenal kembar");
  if (neraca.rows.some((r) => r.id === "SELISIH")) beda.push("neraca: ada baris selisih");
  const lajur = await lapor("akuntansi", "neraca-lajur", ctx, db);
  for (const k of ["Neraca saldo", "Penyesuaian", "Disesuaikan", "Laba rugi", "Neraca"])
    sama(`neraca lajur: ${k} debit = kredit`, lajur.total[`${k} debit`], lajur.total[`${k} kredit`]);
  const laba = lajur.baris.at(-1);
  if (laba)
    sama("neraca lajur: laba bersih", new D(laba["Laba rugi debit"]!).sub(laba["Laba rugi kredit"]!), labaSemua);
  beda.push(...(await iposTidakCocok("akuntansi", ctx, db)));
  return beda;
}

const STATUS: Record<string, RegExp> = {
  WAITING: /^Belum /,
  PARTIAL: / sebagian$/,
  DONE: /^Selesai$/,
  CLOSED: /^Ditutup$/,
};
export async function pesananTidakCocok(kelompok: "pembelian" | "penjualan", ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const r = await lapor(kelompok, "pesanan", ctx);
  const docs = await prisma.document.findMany({
    where: {
      type: kelompok === "pembelian" ? "PURCHASE_ORDER" : "SALES_ORDER",
      status: "POSTED",
      OR: ctx.branches.map((b) => ({ branchId: b.id, date: { gte: b.from, lt: b.until } })),
    },
    include: { lines: true },
  });
  if (docs.length !== r.n) beda.push(`laporan pesanan: ${r.n} baris, seharusnya ${docs.length}`);
  for (const d of docs) {
    const b = r.baris.find((x) => x.Nomor === d.number);
    if (!b || !STATUS[orderState(d)].test(b.Status!))
      beda.push(`pesanan ${d.number}: ${b?.Status} dan ${orderState(d)}`);
  }
  // sisa DP semua pesanan = saldo akun uang muka, selama periode laporannya mencakup semua pesanan
  const akun = kelompok === "pembelian" ? "PO_DP" : "SO_DP";
  const semua = await prisma.journal.findMany({
    where: { branchId: { in: ctx.branches.map((b) => b.id) } },
    select: { refType: true },
    distinct: ["refType"],
  });
  const saldo = await besar(
    ctx,
    semua.map((j) => j.refType),
    [akun],
  );
  const lebihLama = await prisma.document.count({
    where: {
      type: kelompok === "pembelian" ? "PURCHASE_ORDER" : "SALES_ORDER",
      OR: ctx.branches.map((b) => ({ branchId: b.id, date: { lt: b.from } })),
    },
  });
  if (!lebihLama && !r.total["Sisa DP"].eq(kelompok === "pembelian" ? saldo : saldo.neg()))
    beda.push(`laporan pesanan: sisa DP ${r.total["Sisa DP"]}, akun ${saldo}`);
  const rinci = await lapor(kelompok, `pesanan-rincian`, ctx);
  if (!rinci.total["Nilai sisa"].eq(r.total["Nilai sisa"])) beda.push("laporan pesanan: nilai sisa rincian != rekap");
  return beda;
}

/** Kolom laporan susunan iPOS yang jumlahnya harus sama dengan kolom laporan lama: [laporan, kolom, laporan lama, kolom lama]. */
const PASANGAN: Record<string, [string, string, string, string][]> = {
  pembelian: [
    ["pembelian-rekap", "Total Akhir", "pembelian", "Total"],
    ["pembelian-rekap", "Bayar Tunai", "pembelian", "Dibayar"],
    ["pembelian-rekap", "Bayar Kredit", "pembelian", "Hutang"],
    ["pembelian-harian", "Total Transaksi", "pembelian", "Total"],
    ["pembelian-detail", "Total", "pembelian-rekap", "Sub Total"],
    ["item", "Total Harga", "pembelian-rekap", "Sub Total"],
    ["item-per-jenis", "Total Harga", "item", "Total Harga"],
    ["item-per-supplier", "Total Harga", "item", "Total Harga"],
    ["retur-rekap", "Total Akhir", "retur", "Total"],
    ["retur-rekap", "Potong Kredit", "retur", "Potong hutang"],
    ["retur-detail", "Total", "retur-rekap", "Sub Total"],
  ],
  penjualan: [
    ["penjualan-rekap", "Total Akhir", "penjualan", "Total"],
    ["penjualan-rekap", "Bayar Kredit", "penjualan", "Piutang"],
    ["penjualan-harian", "Jml Bayar Kredit", "penjualan", "Piutang"],
    ["jual-pelanggan-detail", "Total Transaksi", "penjualan", "Total"],
    ["jual-pelanggan-rekap", "Total Transaksi", "penjualan", "Total"],
    ["jual-wilayah-rekap", "Total Transaksi", "penjualan", "Total"],
    ["jual-sub-wilayah-detail", "Total Transaksi", "penjualan", "Total"],
    ["jual-sales-detail", "Total Transaksi", "jual-sales-rekap", "Total Transaksi"],
    ["jual-sales-pelanggan", "Total Transaksi", "jual-sales-rekap", "Total Transaksi"],
    ["penjualan-detail", "Total", "penjualan-rekap", "Sub Total"],
    ["item", "Total Harga", "penjualan-rekap", "Sub Total"],
    ["item-per-hari", "Total Harga", "item", "Total Harga"],
    ["item-per-pelanggan", "Total Harga", "item", "Total Harga"],
    ["item-per-supplier-global", "Total Harga", "item", "Total Harga"],
    ["item-per-sales-supplier", "Total Harga", "item-per-sales", "Total Harga"],
    ["retur-rekap", "Total Akhir", "retur", "Total"],
    ["retur-rekap", "Bayar Tunai", "retur", "Uang kembali"],
    ["retur-item", "Total Harga", "retur-rekap", "Sub Total"],
    ["komisi-sales-rekap", "Komisi", "komisi", "Komisi bersih"],
    ["komisi-sales-detail", "Komisi", "komisi", "Komisi bersih"],
    ["kartu-rekap", "Jumlah", "pembayaran-kartu", "Bersih"],
    ["kartu-detail", "Jumlah", "pembayaran-kartu", "Bersih"],
  ],
  hutang: [
    ["hutang-daftar", "Sisa Kredit", "hutang-beredar", "Sisa hutang"],
    ["hutang-umur-rekap", "Nilai Kredit", "hutang-beredar", "Sisa hutang"],
    ["hutang-mutasi-saldo", "Akhir", "hutang-mutasi", "Saldo akhir"],
    ["hutang-buku-bantu", "Kredit", "hutang-buku", "Bertambah"],
    ["hutang-buku-bantu", "Debet", "hutang-buku", "Berkurang"],
    ["hutang-bayar", "Jumlah Bayar", "hutang-pembayaran", "Uang"],
    ["hutang-bayar", "Potongan", "hutang-pembayaran", "Potongan"],
    ["piutang-daftar", "Sisa Kredit", "piutang-beredar", "Sisa piutang"],
    ["piutang-umur-rekap", "Nilai Kredit", "piutang-beredar", "Sisa piutang"],
    ["piutang-sales", "Sisa Kredit", "piutang-beredar", "Sisa piutang"],
    ["piutang-wilayah", "Sisa Kredit", "piutang-beredar", "Sisa piutang"],
    ["piutang-sub-wilayah-pelanggan", "Sisa Kredit", "piutang-beredar", "Sisa piutang"],
    ["piutang-wilayah-transaksi", "Sisa Kredit", "piutang-beredar", "Sisa piutang"],
    ["piutang-mutasi-saldo", "Akhir", "piutang-mutasi", "Saldo akhir"],
    ["piutang-buku-bantu", "Debet", "piutang-buku", "Bertambah"],
    ["piutang-bayar", "Jumlah Bayar", "piutang-pembayaran", "Uang"],
  ],
  persediaan: [
    ["opname-harga-pokok", "Harga Pokok", "item-opname", "Nilai selisih"],
    ["opname-harian", "Harga Pokok", "item-opname", "Nilai selisih"],
    ["mutasi-item", "Nilai Akhir", "mutasi-stok", "Nilai akhir"],
    ["mutasi-konversi", "Nilai", "mutasi-stok", "Nilai akhir"],
  ],
  akuntansi: [
    ["daftar-jurnal", "Debet", "jurnal", "Debit"],
    ["buku-besar-akun", "Debet", "buku-besar", "Debit"],
    ["buku-besar-akun", "Kredit", "buku-besar", "Kredit"],
    ["neraca-saldo-akhir", "Debet", "neraca-saldo", "Akhir debit"],
    ["kas-masuk-rinci", "Jumlah", "kas-masuk", "Jumlah"],
    ["kas-keluar-rinci", "Jumlah", "kas-keluar", "Jumlah"],
    ["kas-transfer-rinci", "Jumlah", "kas-transfer", "Jumlah"],
  ],
};
/** Laporan susunan iPOS dibandingkan dengan laporan lama, yang sudah dicocokkan dengan buku besar; juga jumlah tiap kelompoknya. */
export async function iposTidakCocok(bagian: string, ctx: ReportCtx, db: Db = prisma): Promise<string[]> {
  const kelompok = bagian === "hutang" ? "hutang-piutang" : bagian;
  const simpan = new Map<string, Awaited<ReturnType<typeof lapor>>>();
  const ambil = async (slug: string) => {
    if (!simpan.has(slug)) simpan.set(slug, await lapor(kelompok, slug, ctx, db));
    return simpan.get(slug)!;
  };
  const beda: string[] = [];
  const nol = new D(0);
  for (const [slug, kolom, lama, kolomLama] of PASANGAN[bagian]) {
    const [a, b] = [(await ambil(slug)).total, (await ambil(lama)).total];
    if (!(a[kolom] ?? nol).equals(b[kolomLama] ?? nol) || kolom in a !== kolomLama in b)
      beda.push(`${slug} ${kolom} ${a[kolom]} <> ${lama} ${kolomLama} ${b[kolomLama]}`);
  }
  // jumlah kelompok terluar yang dihitung database = total laporan
  for (const [slug, x] of simpan) {
    const kaki = x.rows.flatMap((r, i) => (r.made && r.tone === "total" && r.level === 0 ? [x.baris[i]] : []));
    if (!kaki.length) continue;
    for (const [kolom, total] of Object.entries(x.total)) {
      const isi = kaki.map((k) => k[kolom]).filter((v): v is string => typeof v === "string" && v !== "");
      if (isi.length && !isi.reduce((s, v) => s.add(v), nol).equals(total))
        beda.push(`${slug}: jumlah kelompok ${kolom} <> ${total}`);
    }
  }
  if (bagian === "akuntansi") {
    const nilai = async (slug: string, nama: string) =>
      new D((await ambil(slug)).baris.find((r) => r.Perkiraan === nama)?.Jumlah ?? 0);
    for (const [slug, nama, lama, namaLama] of [
      ["neraca-akun", "TOTAL Aktiva", "neraca", "Jumlah aktiva"],
      ["neraca-akun", "TOTAL Kewajiban dan Modal", "neraca", "Jumlah kewajiban dan modal"],
      ["laba-rugi-bulan", "LABA (RUGI) KOTOR", "laba-rugi", "Laba (rugi) kotor"],
      ["laba-rugi-bulan", "LABA (RUGI) BERSIH", "laba-rugi", "Laba (rugi) bersih"],
    ]) {
      const [a, b] = [await nilai(slug, nama), await nilai(lama, namaLama)];
      if (!a.equals(b)) beda.push(`${nama} ${a} <> ${namaLama} ${b}`);
    }
    const [jual, nota] = [
      (await ambil("laba-kotor-jual")).total,
      (await lapor("penjualan", "laba-nota", ctx, db)).total,
    ];
    const laba = nota["Laba kotor"].add(jual["Biaya Msk Total (+)"]).sub(jual["Biaya Lain"]);
    if (!jual["Laba Jual"].equals(laba)) beda.push(`Laba Jual ${jual["Laba Jual"]} <> ${laba}`);
    const rinci = (await ambil("analisa-laba-jual")).total;
    if (!rinci.Laba.equals(nota["Laba kotor"])) beda.push(`analisa laba ${rinci.Laba} <> ${nota["Laba kotor"]}`);
  }
  return beda;
}

/** Bulan ini dan bulan lalu menurut zona waktu cabang, "YYYY-MM-DD". */
export function duaBulan(timezone: string) {
  const ini = localDate(new Date(), timezone);
  const awalIni = `${ini.slice(0, 8)}01`;
  const akhirLalu = addDays(awalIni, -1)!;
  return { ini, awalIni, akhirLalu, awalLalu: `${akhirLalu.slice(0, 8)}01` };
}
