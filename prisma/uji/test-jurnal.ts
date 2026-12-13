// Uji pembuat jurnal Modul 4 (Tugas 2). Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-jurnal.ts
import "dotenv/config";
import { JournalError, mappedAccounts, postJournal, reverseJournal } from "../../src/lib/accounting/journal";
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

const PERIODE_TUTUP = "2001-01";
let periodeSudahAda = false;

async function bersihkan() {
  const js = await prisma.journal.findMany({ where: { refType: { startsWith: "UJI4" } }, select: { id: true } });
  const ids = js.map((j) => j.id);
  await prisma.journalLine.deleteMany({ where: { journalId: { in: ids } } });
  await prisma.journal.deleteMany({ where: { reversesId: { in: ids } } }); // pembalik dulu
  await prisma.journal.deleteMany({ where: { id: { in: ids } } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI4" } } });
  if (!periodeSudahAda) await prisma.closedPeriod.deleteMany({ where: { period: PERIODE_TUTUP } });
}

async function main() {
  periodeSudahAda = !!(await prisma.closedPeriod.findUnique({ where: { period: PERIODE_TUTUP } }));
  await bersihkan();

  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const mk = (code: string, extra: object = {}) =>
    prisma.account.create({ data: { code, name: code, type: "ASSET", ...extra } });
  const a = await mk("UJI4A");
  const b = await mk("UJI4B");
  const grup = await mk("UJI4G", { isGroup: true });
  const mati = await mk("UJI4N", { active: false });
  const sekarang = new Date();
  const dasar = { branch: cab, date: sekarang };

  // 1. jurnal seimbang
  const j1 = await prisma.$transaction((tx) =>
    postJournal(tx, {
      ...dasar,
      refType: "UJI4",
      refNo: "A-1",
      lines: [
        { accountId: a.id, debit: "1000.00" },
        { accountId: b.id, credit: "1000.00" },
      ],
    }),
  );
  cek("jurnal seimbang dibuat", j1.created, true);
  const baris = await prisma.journalLine.findMany({ where: { journalId: j1.journal!.id } });
  const sd = baris.reduce((s, l) => s + Number(l.debit), 0);
  const sk = baris.reduce((s, l) => s + Number(l.credit), 0);
  cek("debit = kredit di database", `${sd}=${sk}`, "1000=1000");

  // 2. tidak seimbang
  await tolak(
    "tidak seimbang ditolak",
    () =>
      prisma.$transaction((tx) =>
        postJournal(tx, {
          ...dasar,
          refType: "UJI4",
          refNo: "A-2",
          lines: [
            { accountId: a.id, debit: "1000" },
            { accountId: b.id, credit: "999.99" },
          ],
        }),
      ),
    "tidak seimbang",
  );

  // 3. akun induk, nonaktif, tak ada
  await tolak(
    "akun induk ditolak",
    () =>
      prisma.$transaction((tx) =>
        postJournal(tx, {
          ...dasar,
          refType: "UJI4",
          refNo: "A-3",
          lines: [
            { accountId: grup.id, debit: "10" },
            { accountId: b.id, credit: "10" },
          ],
        }),
      ),
    "akun induk",
  );
  await tolak(
    "akun nonaktif ditolak",
    () =>
      prisma.$transaction((tx) =>
        postJournal(tx, {
          ...dasar,
          refType: "UJI4",
          refNo: "A-4",
          lines: [
            { accountId: mati.id, debit: "10" },
            { accountId: b.id, credit: "10" },
          ],
        }),
      ),
    "nonaktif",
  );
  await tolak(
    "akun tidak ada ditolak",
    () =>
      prisma.$transaction((tx) =>
        postJournal(tx, {
          ...dasar,
          refType: "UJI4",
          refNo: "A-5",
          lines: [
            { accountId: 999999999, debit: "10" },
            { accountId: b.id, credit: "10" },
          ],
        }),
      ),
    "tidak ditemukan",
  );
  await tolak(
    "angka negatif ditolak",
    () =>
      prisma.$transaction((tx) =>
        postJournal(tx, {
          ...dasar,
          refType: "UJI4",
          refNo: "A-6",
          lines: [
            { accountId: a.id, debit: "-5" },
            { accountId: b.id, credit: "-5" },
          ],
        }),
      ),
    "negatif",
  );

  // 4. posting ulang tidak menggandakan
  const j1b = await prisma.$transaction((tx) =>
    postJournal(tx, {
      ...dasar,
      refType: "UJI4",
      refNo: "A-1",
      lines: [
        { accountId: a.id, debit: "1000.00" },
        { accountId: b.id, credit: "1000.00" },
      ],
    }),
  );
  cek("posting ulang: created", j1b.created, false);
  cek("posting ulang: jurnal sama", j1b.journal!.id, j1.journal!.id);
  cek("jumlah jurnal A-1", await prisma.journal.count({ where: { refType: "UJI4", refNo: "A-1" } }), 1);

  // 5. serentak
  const hasil = await Promise.all(
    [1, 2, 3, 4, 5].map(() =>
      prisma.$transaction((tx) =>
        postJournal(tx, {
          ...dasar,
          refType: "UJI4",
          refNo: "SERENTAK",
          lines: [
            { accountId: a.id, debit: "50" },
            { accountId: b.id, credit: "50" },
          ],
        }),
      ),
    ),
  );
  cek("5 permintaan serentak: yang membuat", hasil.filter((h) => h.created).length, 1);
  cek(
    "5 permintaan serentak: jumlah jurnal",
    await prisma.journal.count({ where: { refType: "UJI4", refNo: "SERENTAK" } }),
    1,
  );

  // 6. pembulatan dan penggabungan akun
  const j6 = await prisma.$transaction((tx) =>
    postJournal(tx, {
      ...dasar,
      refType: "UJI4",
      refNo: "A-7",
      lines: [
        { accountId: a.id, debit: "10.004" },
        { accountId: a.id, debit: "5.005" },
        { accountId: b.id, credit: "15.01" },
      ],
    }),
  );
  const b6 = await prisma.journalLine.findMany({ where: { journalId: j6.journal!.id } });
  cek("akun sama digabung jadi 2 baris", b6.length, 2);
  cek("pembulatan 10.004+5.005 = 10.00+5.01", b6.find((l) => l.accountId === a.id)!.debit.toFixed(2), "15.01");

  // 7. tanpa nilai
  const nol = await prisma.$transaction((tx) =>
    postJournal(tx, {
      ...dasar,
      refType: "UJI4",
      refNo: "A-8",
      lines: [
        { accountId: a.id, debit: "0" },
        { accountId: b.id, credit: "0" },
      ],
    }),
  );
  cek("baris nol: tidak ada jurnal", nol.journal, null);

  // 8. gagal di tengah transaksi = jurnal ikut batal
  await prisma
    .$transaction(async (tx) => {
      await postJournal(tx, {
        ...dasar,
        refType: "UJI4",
        refNo: "BATAL",
        lines: [
          { accountId: a.id, debit: "7" },
          { accountId: b.id, credit: "7" },
        ],
      });
      throw new Error("sengaja gagal");
    })
    .catch(() => undefined);
  cek("rollback: jurnal tidak tersimpan", await prisma.journal.count({ where: { refNo: "BATAL" } }), 0);

  // 9. periode tutup
  if (!periodeSudahAda) await prisma.closedPeriod.create({ data: { period: PERIODE_TUTUP } });
  await tolak(
    "periode tutup ditolak",
    () =>
      prisma.$transaction((tx) =>
        postJournal(tx, {
          branch: cab,
          date: new Date("2001-01-15T05:00:00Z"),
          refType: "UJI4",
          refNo: "TUTUP",
          lines: [
            { accountId: a.id, debit: "1" },
            { accountId: b.id, credit: "1" },
          ],
        }),
      ),
    "ditutup",
  );

  // 10. jurnal pembalik
  const r1 = await prisma.$transaction((tx) => reverseJournal(tx, { ...dasar, refType: "UJI4", refNo: "A-1" }));
  cek("pembalik dibuat", r1.created, true);
  const rl = await prisma.journalLine.findMany({ where: { journalId: r1.journal!.id } });
  cek(
    "pembalik menukar sisi",
    `${rl.find((l) => l.accountId === a.id)!.credit.toFixed(2)}/${rl.find((l) => l.accountId === b.id)!.debit.toFixed(2)}`,
    "1000.00/1000.00",
  );
  const r2 = await prisma.$transaction((tx) => reverseJournal(tx, { ...dasar, refType: "UJI4", refNo: "A-1" }));
  cek("pembalik kedua: tidak menggandakan", `${r2.created}/${r2.journal!.id === r1.journal!.id}`, "false/true");
  const rs = await Promise.all(
    [1, 2, 3].map(() =>
      prisma.$transaction((tx) => reverseJournal(tx, { ...dasar, refType: "UJI4", refNo: "SERENTAK" })),
    ),
  );
  cek("pembalik serentak: yang membuat", rs.filter((h) => h.created).length, 1);
  const tanpa = await prisma.$transaction((tx) =>
    reverseJournal(tx, { ...dasar, refType: "UJI4", refNo: "TIDAK-ADA" }),
  );
  cek("pembalik tanpa jurnal asal", tanpa.journal, null);

  // 11. kunci perkiraan
  await tolak(
    "kunci perkiraan belum diatur",
    () => prisma.$transaction((tx) => mappedAccounts(tx, branch.id, ["ZZ_TIDAK_ADA"] as const)),
    "belum diatur",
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
