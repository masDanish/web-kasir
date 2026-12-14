// Uji jurnal pembalik menurut id (layar Jurnal, Modul 4 Tugas 10). Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-jurnal-balik.ts
import "dotenv/config";
import { JournalError, postJournal, reverseJournal, reverseJournalById } from "../../src/lib/accounting/journal";
import { journalLabel } from "../../src/lib/accounting/journal-view";
import { prisma } from "../../src/lib/core/prisma";

let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const a = String(hasil);
  const b = String(harapan);
  const ok = a === b;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${a}${ok ? "" : ` (seharusnya ${b})`}`);
}
async function tolak(nama: string, fn: () => Promise<unknown>, potongan: string) {
  try {
    await fn();
    gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const pesan = e instanceof JournalError ? e.message : `BUKAN JournalError: ${String(e)}`;
    const ok = e instanceof JournalError && pesan.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${pesan}`);
  }
}

const PERIODE = "2001-02";
let periodeAda = false;

async function bersihkan() {
  const js = await prisma.journal.findMany({
    where: { OR: [{ refType: { startsWith: "UJI4" } }, { note: { startsWith: "UJI4" } }] },
    select: { id: true },
  });
  const ids = js.map((j) => j.id);
  const pembalik = (await prisma.journal.findMany({ where: { reversesId: { in: ids } }, select: { id: true } })).map(
    (j) => j.id,
  );
  const semua = [...new Set([...ids, ...pembalik])];
  await prisma.journalLine.deleteMany({ where: { journalId: { in: semua } } });
  await prisma.journal.deleteMany({ where: { id: { in: pembalik } } });
  await prisma.journal.deleteMany({ where: { id: { in: ids } } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI4" } } });
  if (!periodeAda) await prisma.closedPeriod.deleteMany({ where: { period: PERIODE } });
}

async function main() {
  periodeAda = !!(await prisma.closedPeriod.findUnique({ where: { period: PERIODE } }));
  await bersihkan();
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const lain = await prisma.branch.findFirst({ where: { id: { not: branch.id } } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const a = await prisma.account.create({ data: { code: "UJI4A", name: "A", type: "ASSET" } });
  const b = await prisma.account.create({ data: { code: "UJI4B", name: "B", type: "ASSET" } });
  const now = new Date();
  const manual = (note: string) =>
    prisma.$transaction((tx) =>
      postJournal(tx, {
        branch: cab,
        date: now,
        refType: "MANUAL",
        refNo: null,
        note,
        lines: [
          { accountId: a.id, debit: "250.50" },
          { accountId: b.id, credit: "250.50" },
        ],
      }),
    );

  // 1. dua jurnal manual tanpa referensi tidak bentrok
  const m1 = await manual("UJI4 manual 1");
  const m2 = await manual("UJI4 manual 2");
  cek(
    "dua jurnal manual (refNo kosong) berdampingan",
    `${m1.created}/${m2.created}/${m1.journal!.id !== m2.journal!.id}`,
    "true/true/true",
  );

  // 2. balik menurut id
  const r1 = await prisma.$transaction((tx) =>
    reverseJournalById(tx, { branch: cab, id: m1.journal!.id, date: now, note: "UJI4 balik" }),
  );
  cek("pembalik dibuat", r1.created, true);
  const asal = await prisma.journal.findUniqueOrThrow({ where: { id: m1.journal!.id }, include: { reversedBy: true } });
  cek("asal menunjuk pembaliknya", asal.reversedBy?.id === r1.journal!.id, true);
  const pb = await prisma.journal.findUniqueOrThrow({ where: { id: r1.journal!.id }, include: { lines: true } });
  cek(
    "pembalik: jenis dan sisi tertukar",
    `${pb.refType}/${pb.lines.find((l) => l.accountId === a.id)!.credit.toFixed(2)}/${pb.lines.find((l) => l.accountId === b.id)!.debit.toFixed(2)}`,
    "MANUAL_VOID/250.50/250.50",
  );

  // 3. idempotensi dan serentak
  const r1b = await prisma.$transaction((tx) => reverseJournalById(tx, { branch: cab, id: m1.journal!.id, date: now }));
  cek("balik ulang: tidak menggandakan", `${r1b.created}/${r1b.journal!.id === r1.journal!.id}`, "false/true");
  const serentak = await Promise.all(
    [1, 2, 3, 4].map(() =>
      prisma.$transaction((tx) => reverseJournalById(tx, { branch: cab, id: m2.journal!.id, date: now })),
    ),
  );
  cek("balik serentak: yang membuat", serentak.filter((h) => h.created).length, 1);
  cek("balik serentak: jumlah pembalik", await prisma.journal.count({ where: { reversesId: m2.journal!.id } }), 1);

  // 4. penolakan
  await tolak(
    "pembalik tidak bisa dibalik lagi",
    () => prisma.$transaction((tx) => reverseJournalById(tx, { branch: cab, id: r1.journal!.id, date: now })),
    "tidak bisa dibalik lagi",
  );
  await tolak(
    "jurnal tidak ada",
    () => prisma.$transaction((tx) => reverseJournalById(tx, { branch: cab, id: 999999999, date: now })),
    "tidak ditemukan",
  );
  if (lain) {
    await tolak(
      "jurnal cabang lain",
      () =>
        prisma.$transaction((tx) =>
          reverseJournalById(tx, {
            branch: { id: lain.id, code: lain.code, timezone: lain.timezone },
            id: m2.journal!.id,
            date: now,
          }),
        ),
      "cabang lain",
    );
  } else console.log("LEWAT jurnal cabang lain: hanya ada satu cabang");

  // 5. periode tutup
  const m3 = await manual("UJI4 manual 3");
  if (!periodeAda) await prisma.closedPeriod.create({ data: { period: PERIODE } });
  await tolak(
    "balik di periode tutup",
    () =>
      prisma.$transaction((tx) =>
        reverseJournalById(tx, { branch: cab, id: m3.journal!.id, date: new Date("2001-02-10T05:00:00Z") }),
      ),
    "ditutup",
  );
  cek("jurnal tetap utuh setelah gagal", await prisma.journal.count({ where: { reversesId: m3.journal!.id } }), 0);

  // 6. jurnal dokumen (refNo) tetap bisa dibalik lewat kedua jalur tanpa ganda
  const d = await prisma.$transaction((tx) =>
    postJournal(tx, {
      branch: cab,
      date: now,
      refType: "UJI4D",
      refNo: "D-1",
      lines: [
        { accountId: a.id, debit: "10" },
        { accountId: b.id, credit: "10" },
      ],
    }),
  );
  const lewatRef = await prisma.$transaction((tx) =>
    reverseJournal(tx, { branch: cab, date: now, refType: "UJI4D", refNo: "D-1" }),
  );
  const lewatId = await prisma.$transaction((tx) =>
    reverseJournalById(tx, { branch: cab, id: d.journal!.id, date: now }),
  );
  cek(
    "dua jalur balik: satu pembalik",
    `${lewatRef.created}/${lewatId.created}/${lewatRef.journal!.id === lewatId.journal!.id}`,
    "true/false/true",
  );

  // 6b. tanda penyesuaian ikut ke pembaliknya, supaya kolom penyesuaian neraca lajur kembali nol
  const py = await prisma.$transaction((tx) =>
    postJournal(tx, {
      branch: cab,
      date: now,
      refType: "MANUAL",
      note: "UJI4 penyesuaian",
      isAdjustment: true,
      lines: [
        { accountId: a.id, debit: "5" },
        { accountId: b.id, credit: "5" },
      ],
    }),
  );
  const pyb = await prisma.$transaction((tx) => reverseJournalById(tx, { branch: cab, id: py.journal!.id, date: now }));
  const tanda = await prisma.journal.findMany({
    where: { id: { in: [m1.journal!.id, py.journal!.id, pyb.journal!.id] } },
    orderBy: { id: "asc" },
  });
  cek("tanda penyesuaian: biasa, asal, pembalik", tanda.map((j) => j.isAdjustment).join("/"), "false/true/true");

  // 7. label tampilan
  cek(
    "label jenis",
    [
      journalLabel("MANUAL"),
      journalLabel("MANUAL_VOID"),
      journalLabel("OPENING"),
      journalLabel("SALE_VOID"),
      journalLabel("OPENING_SELISIH"),
    ].join(" | "),
    "Jurnal manual | Pembalik jurnal manual | Saldo awal item | Batal penjualan | Penyesuaian HPP (saldo awal item)",
  );

  await bersihkan();
  console.log("Data uji dihapus.");
  console.log(gagal === 0 ? "SEMUA LULUS" : `${gagal} GAGAL`);
  process.exitCode = gagal === 0 ? 0 : 1;
}

main()
  .catch(async (e) => {
    console.error(e);
    await bersihkan().catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
