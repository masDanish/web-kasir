// Menu Laporan > Akuntansi di iPOS: kas, jurnal, buku besar, neraca saldo, dan laporan keuangan bertingkat menurut akun induknya.
import { Prisma, type AccountType, type CashType } from "../../generated/prisma/client";
import { ACCOUNT_TYPE_LABEL, DEBIT_TYPES, PROFIT_TYPES } from "../accounting/account-types";
import { journalLabel } from "../accounting/journal-view";
import { startOfLocalDay } from "../core/dates";
import { accountList, unbalancedJournals } from "./books";
import { between, branchTable, localText } from "./context";
import { contains, NOTE_VOID } from "./documents";
import { dayText } from "./format";
import { PROFIT_MENUS } from "./ipos-sales";
import { accountSums, ledgerLink, normalSign } from "./ledger";
import { BRANCH, col, numberRange, sum } from "./parts";
import { sqlReport, type Raw } from "./sql-report";
import { STATEMENT_REPORTS } from "./statements";
import type { Db, Filter, ReportCtx, ReportDef, ReportMenu, Row } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

const noteFilter: Filter = { type: "text", name: "ket", label: "Keterangan" };
const accountRange: Filter = {
  type: "range",
  name: "akun",
  label: "Perkiraan",
  suggest: async (db) =>
    (
      await db.account.findMany({
        where: { isGroup: false },
        select: { code: true, name: true },
        orderBy: { code: "asc" },
      })
    ).map((a) => ({ value: a.code, label: a.name })),
};

// ---------- KAS ----------

function cash(type: CashType, slug: string, name: string, path: string, permission: string): ReportDef {
  const main = { IN: "Masuk ke", OUT: "Keluar dari", TRANSFER: "Dari" }[type];
  return sqlReport({
    slug,
    title: `Laporan ${name}`,
    description: `Perkiraan dan jumlah tiap transaksi ${name.toLowerCase()}.`,
    time: "period",
    branch: true,
    filters: [numberRange, noteFilter],
    columns: [col("code", "Kode"), col("name", "Nama"), col("lineNote", "Keterangan"), sum("amount", "Jumlah")],
    groups: [
      {
        key: "docKey",
        row: true,
        head: (r) =>
          [r.number, dayText(String(r.day)), `${main} ${r.main}`, r.note, r.sign === "-1" && "BATAL"]
            .filter(Boolean)
            .join("  |  "),
      },
    ],
    note: NOTE_VOID,
    extra: ["docKey", "docId", "branchId", "sign", "number", "day", "main", "note"],
    order: sql`t."at", t."docId", t."sign" DESC, t."lineId"`,
    row: (r, ctx) => ({
      href: Number(r.branchId) === ctx.active.id && ctx.can(permission) ? `${path}/${r.docId}` : undefined,
      tone: r.sign === "-1" ? "minus" : undefined,
    }),
    query: ({ values: v, ...ctx }) => sql`
      SELECT l."id" || ':' || e."sign" AS "id", l."id" AS "lineId", d."id" || ':' || e."sign" AS "docKey", d."id" AS "docId", d."branchId", e."sign", e."at", d."number", ${localText(sql`e."at"`)} AS "day",
        m."code" || ' ' || m."name" AS "main", o."code", o."name", l."note" AS "lineNote", e."sign" * l."amount" AS "amount",
        CASE WHEN e."sign" = -1 THEN 'Batal: ' || COALESCE(d."voidReason", '-') ELSE d."note" END AS "note"
      FROM ${branchTable(ctx)} JOIN "CashTransaction" d ON d."branchId" = b."id" CROSS JOIN LATERAL (VALUES (1, d."date"), (-1, d."voidedAt")) AS e("sign", "at")
        JOIN "CashTransactionLine" l ON l."cashTransactionId" = d."id" JOIN "Account" m ON m."id" = d."accountId" JOIN "Account" o ON o."id" = l."accountId"
      WHERE d."type" = ${type}::"CashType" AND d."status" <> 'DRAFT' AND e."at" >= b."from" AND e."at" < b."until" ${between(v, "no", sql`d."number"`)}
        ${contains(v.ket, sql`d."note"`, sql`l."note"`)}`,
  });
}

// ---------- JURNAL DAN BUKU BESAR ----------

const journal = sqlReport({
  slug: "daftar-jurnal",
  title: "Daftar Jurnal",
  description: "Jurnal tiap transaksi beserta baris debet dan kreditnya.",
  time: "period",
  branch: true,
  unit: "baris",
  filters: [numberRange, noteFilter],
  columns: [
    col("code", "Kode"),
    col("account", "Nama"),
    col("note", "Keterangan"),
    sum("debit", "Debet"),
    sum("credit", "Kredit"),
  ],
  groups: [
    {
      key: "journalId",
      row: true,
      head: (r) => [r.refNo, r.day, r.number, journalLabel(String(r.refType)), r.branch].filter(Boolean).join("  |  "),
      foot: "Jumlah",
    },
  ],
  note: "Pembatalan dicatat sebagai jurnal pembalik tersendiri.",
  extra: ["journalId", "branchId", "refNo", "day", "number", "refType", "branch"],
  order: sql`t."at", t."journalId", t."lineId"`,
  row: (r, ctx) => ({
    href: Number(r.branchId) === ctx.active.id && ctx.can("jurnal.view") ? `/jurnal/${r.journalId}` : undefined,
  }),
  query: ({ values: v, ...ctx }) => sql`
    SELECT l."id"::text AS "id", l."id" AS "lineId", j."id" AS "journalId", j."branchId", j."date" AS "at", b."name" AS "branch", j."number", ${localText(sql`j."date"`, true)} AS "day",
      j."refType", j."refNo", a."code", a."name" AS "account", l."debit", l."credit", j."note"
    FROM ${branchTable(ctx)} JOIN "Journal" j ON j."branchId" = b."id" AND j."date" >= b."from" AND j."date" < b."until"
      JOIN "JournalLine" l ON l."journalId" = j."id" JOIN "Account" a ON a."id" = l."accountId"
    WHERE TRUE ${between(v, "no", sql`j."refNo"`)} ${contains(v.ket, sql`j."note"`)}`,
});

const ledger = sqlReport({
  slug: "buku-besar-akun",
  title: "Buku Besar",
  description: "Mutasi tiap perkiraan dengan saldo berjalan.",
  time: "period",
  branch: true,
  filters: [accountRange, { type: "check", name: "rekap", label: "Direkap per hari" }],
  columns: [
    col("no", "No"),
    col("refNo", "No Transaksi"),
    col("day", "Tanggal", "date"),
    BRANCH,
    {
      field: "note",
      header: "Keterangan",
      text: (r: Raw) => (r.note as string | null) ?? ((r.refType && journalLabel(String(r.refType))) as string | null),
    },
    sum("debit", "Debet"),
    sum("credit", "Kredit"),
    col("balance", "Saldo", "money"),
  ],
  groups: [{ key: "accountId", head: (r) => `${r.code} ${r.account}`, foot: "Total" }],
  note: "Saldo aset, HPP, dan beban positif di debet; yang lain positif di kredit. Perkiraan yang tampil bisa dibatasi di Role & Hak Akses.",
  extra: ["accountId", "code", "account", "refType", "journalId", "branchId"],
  order: sql`t."code", t."accountId", t."no"`,
  row: (r, ctx) => ({
    href:
      r.journalId && Number(r.branchId) === ctx.active.id && ctx.can("jurnal.view")
        ? `/jurnal/${r.journalId}`
        : undefined,
  }),
  query: ({ values: v, ledgerAccounts: own = [], ...ctx }) => {
    const running = sql`s."normal" * (s."open" + SUM(x."debit" - x."credit") OVER w)`;
    const lines = sql`${branchTable(ctx)} JOIN "Journal" j ON j."branchId" = b."id" AND j."date" >= b."from" AND j."date" < b."until" JOIN "JournalLine" l ON l."journalId" = j."id"`;
    return sql`
      WITH s AS (
        SELECT x.*, a."code", a."name" AS "account", ${normalSign(sql`a."type"`)} AS "normal" FROM (${accountSums(ctx)}) x JOIN "Account" a ON a."id" = x."accountId"
        WHERE (x."moves" > 0 OR x."open" <> 0) ${between(v, "akun", sql`a."code"`)} ${own.length ? sql`AND a."id" = ANY(${own})` : none}
      )
      SELECT 'A' || s."accountId" AS "id", 0::bigint AS "no", s."accountId", s."code", s."account", NULL::text AS "refNo", ${ctx.from}::text AS "day", NULL::text AS "branch", 'Saldo awal'::text AS "note",
        NULL::text AS "refType", NULL::int AS "journalId", NULL::int AS "branchId", NULL::numeric AS "debit", NULL::numeric AS "credit", s."normal" * s."open" AS "balance"
      FROM s
      UNION ALL
      ${
        v.rekap
          ? sql`SELECT 'H' || s."accountId" || ':' || x."day", ROW_NUMBER() OVER w, s."accountId", s."code", s."account", NULL, x."day", NULL, 'Rekap harian', NULL, NULL, NULL, x."debit", x."credit", ${running}
        FROM (SELECT l."accountId", ${localText(sql`j."date"`)} AS "day", SUM(l."debit") AS "debit", SUM(l."credit") AS "credit" FROM ${lines} GROUP BY 1, 2) x JOIN s ON s."accountId" = x."accountId"
        WINDOW w AS (PARTITION BY s."accountId" ORDER BY x."day")`
          : sql`SELECT 'L' || x."id", ROW_NUMBER() OVER w, s."accountId", s."code", s."account", x."refNo", x."day", x."branch", x."note", x."refType", x."journalId", x."branchId", x."debit", x."credit", ${running}
        FROM (SELECT l."id", l."accountId", l."debit", l."credit", j."id" AS "journalId", j."date", j."refNo", j."refType", j."note", j."branchId", b."name" AS "branch", ${localText(sql`j."date"`)} AS "day" FROM ${lines}) x
          JOIN s ON s."accountId" = x."accountId"
        WINDOW w AS (PARTITION BY s."accountId" ORDER BY x."date", x."journalId", x."id")`
      }`;
  },
});

const trial = sqlReport({
  slug: "neraca-saldo-akhir",
  title: "Neraca Saldo",
  description: "Saldo akhir tiap perkiraan di sisi debet atau kredit.",
  time: "period",
  branch: true,
  unit: "perkiraan",
  filters: [],
  columns: [col("code", "Kode Akun"), col("account", "Nama Akun"), sum("debit", "Debet"), sum("credit", "Kredit")],
  note: "Saldo pada hari terakhir periode. Jumlah debet dan kredit harus sama.",
  order: sql`t."code", t."id"`,
  row: (r, ctx) => ({ href: ledgerLink(ctx, String(r.code)) }),
  query: (ctx) => sql`
    SELECT a."id"::text AS "id", a."code", a."name" AS "account", GREATEST(s."end", 0) AS "debit", GREATEST(-s."end", 0) AS "credit"
    FROM (SELECT x."accountId", x."open" + x."debit" - x."credit" AS "end" FROM (${accountSums(ctx)}) x) s JOIN "Account" a ON a."id" = s."accountId" WHERE s."end" <> 0`,
});

// ---------- LAPORAN KEUANGAN BERTINGKAT ----------

type Amounts = Dec[]; // satu angka per kolom jumlah
type Sums = Map<number, Amounts>;
const ZERO = new D(0);
const plus = (a: Amounts, b: Amounts) => a.map((x, i) => x.add(b[i]));
const minus = (a: Amounts, b: Amounts) => a.map((x, i) => x.sub(b[i]));
const empty = (a: Amounts) => a.every((x) => x.isZero());

/** Jumlah debit - kredit tiap akun: sebelum `from` (open) dan sejak `from` sampai akhir laporan (move). */
async function movements(db: Db, ctx: ReportCtx, from: string, beforeClosing: boolean) {
  const branches = ctx.branches.map((b) => ({ ...b, from: startOfLocalDay(from, b.timezone)! }));
  const rows = await db.$queryRaw<{ accountId: number; open: string; move: string }[]>`
    SELECT x."accountId", x."open"::text AS "open", (x."debit" - x."credit")::text AS "move" FROM (${accountSums({ branches }, beforeClosing)}) x`;
  return new Map(rows.map((r) => [r.accountId, { open: new D(r.open), move: new D(r.move) }]));
}

type Line = Omit<Row, "cells"> & { text: string; code?: string; amounts?: Amounts };
/**
 * Baris bertingkat satu kelompok akun: judul akun induk, isinya, lalu "TOTAL <induk>". Akun bernilai nol dan induk tanpa isi dilewati.
 * Akun yang induknya berbeda kelompok, atau tidak punya induk, tampil langsung di bawah judul kelompoknya.
 */
async function tree(db: Db, ctx: ReportCtx, from: string) {
  const accounts = await db.account.findMany({
    select: { id: true, code: true, name: true, type: true, parentId: true },
    orderBy: { code: "asc" },
  });
  const typeOf = new Map(accounts.map((a) => [a.id, a.type]));
  const width = (sums: Sums): number => sums.values().next().value?.length ?? 1;
  return (type: AccountType, sums: Sums, more: Line[] = []) => {
    const none: Amounts = Array.from({ length: Math.max(width(sums), more[0]?.amounts?.length ?? 1) }, () => ZERO);
    const mine = accounts.filter((a) => a.type === type);
    const walk = (parent: number | null, level: number): { lines: Line[]; total: Amounts } => {
      let total = none;
      const lines: Line[] = [];
      for (const a of mine) {
        const up = a.parentId !== null && typeOf.get(a.parentId) === type ? a.parentId : null;
        if (up !== parent) continue;
        const own = sums.get(a.id) ?? none;
        const inner = walk(a.id, level + 1);
        const leaf: Line = {
          id: `A${a.id}`,
          text: a.name,
          code: a.code,
          amounts: own,
          level,
          href: ledgerLink(ctx, a.code, from),
        };
        if (inner.lines.length) {
          const sub = plus(own, inner.total);
          lines.push({ id: `H${a.id}`, text: a.name, code: a.code, tone: "head", level });
          if (!empty(own)) lines.push({ ...leaf, level: level + 1 });
          lines.push(...inner.lines, { id: `T${a.id}`, text: `TOTAL ${a.name}`, amounts: sub, tone: "total", level });
          total = plus(total, sub);
        } else if (!empty(own)) {
          lines.push(leaf);
          total = plus(total, own);
        }
      }
      return { lines, total };
    };
    const { lines, total } = walk(null, 1);
    const all = more.filter((l) => !empty(l.amounts!)).reduce((s, l) => plus(s, l.amounts!), total);
    const label = ACCOUNT_TYPE_LABEL[type];
    return {
      total: all,
      lines: [
        { id: `J${type}`, text: label, tone: "head" },
        ...lines,
        ...more.filter((l) => !empty(l.amounts!)),
        { id: `S${type}`, text: `TOTAL ${label}`, amounts: all, tone: "total" },
      ] as Line[],
    };
  };
}

function statement(
  p: Pick<ReportDef, "slug" | "title" | "description" | "time" | "note"> & {
    amounts: string[];
    lines: (db: Db, ctx: ReportCtx) => Promise<Line[]>;
  },
): ReportDef {
  const { amounts, lines, ...rest } = p;
  return {
    ...rest,
    branch: true,
    filters: [],
    columns: [
      { header: "Perkiraan" },
      { header: "Kode" },
      ...amounts.map((header) => ({ header, kind: "money" as const })),
    ],
    summary: async (db, ctx) => ({ n: (await lines(db, ctx)).length }),
    rows: async (db, ctx, page) =>
      (await lines(db, ctx)).slice(page.skip, page.skip + page.take).map(({ text, code, amounts: a, ...r }) => ({
        ...r,
        cells: [text, code ?? null, ...amounts.map((_, i) => a?.[i].toFixed(2) ?? null)],
      })),
  };
}
const signOf = (type: AccountType) => ((DEBIT_TYPES as readonly string[]).includes(type) ? 1 : -1);
const signedSums = (
  moves: Awaited<ReturnType<typeof movements>>[],
  types: Map<number, AccountType>,
  pick: "move" | "end",
): Sums => {
  const ids = new Set(moves.flatMap((m) => [...m.keys()]));
  return new Map(
    [...ids].map((id) => [
      id,
      moves.map((m) => {
        const x = m.get(id);
        const v = !x ? ZERO : pick === "move" ? x.move : x.open.add(x.move);
        return v.mul(signOf(types.get(id)!));
      }),
    ]),
  );
};
const accountTypes = async (db: Db) =>
  new Map((await db.account.findMany({ select: { id: true, type: true } })).map((a) => [a.id, a.type]));
const yearStart = (ctx: Pick<ReportCtx, "to">) => `${ctx.to.slice(0, 4)}-01-01`;

/** Baris laba rugi; starts = awal periode tiap kolom jumlah. */
async function profitLines(db: Db, ctx: ReportCtx, starts: string[]): Promise<Line[]> {
  const moves = [];
  for (const s of starts) moves.push(await movements(db, ctx, s, true));
  const sums = signedSums(moves, await accountTypes(db), "move");
  const part = await tree(db, ctx, starts[starts.length - 1]);
  const zero = starts.map(() => ZERO);
  const of = (t: AccountType) => {
    const x = part(t, sums.size ? sums : new Map([[0, zero]]));
    return x;
  };
  const [revenue, cogs, expense, more, less] = PROFIT_TYPES.map(of);
  const gross = minus(revenue.total, cogs.total);
  const operating = minus(gross, expense.total);
  const net = minus(plus(operating, more.total), less.total);
  const result = (id: string, text: string, amounts: Amounts): Line => ({ id, text, amounts, tone: "total" });
  return [
    ...revenue.lines,
    ...cogs.lines,
    result("KOTOR", "LABA (RUGI) KOTOR", gross),
    ...expense.lines,
    result("USAHA", "LABA (RUGI) USAHA", operating),
    ...more.lines,
    ...less.lines,
    result("BERSIH", "LABA (RUGI) BERSIH", net),
  ];
}

async function balanceLines(db: Db, ctx: ReportCtx): Promise<Line[]> {
  const from = yearStart(ctx);
  const [moves, types] = [await movements(db, ctx, from, false), await accountTypes(db)];
  const sums = signedSums([moves], types, "end");
  if (!sums.size) sums.set(0, [ZERO]);
  const part = await tree(db, ctx, from);
  const profit = (pick: "open" | "move") =>
    [...moves]
      .filter(([id]) => (PROFIT_TYPES as readonly string[]).includes(types.get(id)!))
      .reduce((s, [, x]) => s.sub(x[pick]), ZERO);
  const assets = part("ASSET", sums);
  const debts = part("LIABILITY", sums);
  const equity = part("EQUITY", sums, [
    { id: "LALU", text: "Laba (rugi) belum ditutup dari tahun lalu", amounts: [profit("open")], level: 1 },
    { id: "JALAN", text: "Laba (rugi) tahun berjalan", amounts: [profit("move")], level: 1 },
  ]);
  const both = plus(debts.total, equity.total);
  const gap = minus(assets.total, both);
  return [
    ...assets.lines,
    ...debts.lines,
    ...equity.lines,
    { id: "PASIVA", text: "TOTAL Kewajiban dan Modal", amounts: both, tone: "total" },
    ...(empty(gap)
      ? []
      : [{ id: "SELISIH", text: "Selisih (neraca tidak seimbang)", amounts: gap, tone: "total" } as Line]),
  ];
}
const NOTE_CLOSING = "Jurnal tutup tahun tidak ikut dihitung.";
const balance = statement({
  slug: "neraca-akun",
  title: "Laporan Neraca",
  description: "Aktiva, kewajiban, dan modal menurut akun induknya.",
  time: "date",
  amounts: ["Jumlah"],
  note: "Laba tahun berjalan dihitung sejak 1 Januari dan belum dipindahkan ke laba ditahan. Total aktiva harus sama dengan total kewajiban dan modal.",
  lines: balanceLines,
});
const profit = statement({
  slug: "laba-rugi-bulan",
  title: "Laporan Laba Rugi",
  description: "Pendapatan, HPP, dan biaya satu bulan menurut akun induknya.",
  time: "month",
  amounts: ["Jumlah"],
  note: NOTE_CLOSING,
  lines: (db, ctx) => profitLines(db, ctx, [ctx.from]),
});
const yearToDate = statement({
  slug: "laba-rugi-tahun",
  title: "Laporan Laba Rugi YTD",
  description: "Laba rugi bulan berjalan dan jumlahnya sejak Januari.",
  time: "date",
  amounts: ["Bulan Ini", "Year To Date"],
  note: `Bulan ini dihitung dari tanggal 1 sampai tanggal yang dipilih. ${NOTE_CLOSING}`,
  lines: (db, ctx) => profitLines(db, ctx, [`${ctx.to.slice(0, 8)}01`, yearStart(ctx)]),
});

const one = (def: ReportDef): ReportMenu => ({ title: def.title, kinds: [def] });
export const BOOK_MENUS: ReportMenu[] = [
  one(accountList),
  one(cash("IN", "kas-masuk-rinci", "Kas Masuk", "/kas/masuk", "kasmasuk.view")),
  one(cash("OUT", "kas-keluar-rinci", "Kas Keluar", "/kas/keluar", "kaskeluar.view")),
  one(cash("TRANSFER", "kas-transfer-rinci", "Kas Transfer", "/kas/transfer", "kastransfer.view")),
  ...PROFIT_MENUS,
  one(journal),
  one(unbalancedJournals),
  one(ledger),
  one(trial),
  one(STATEMENT_REPORTS.find((r) => r.slug === "neraca-lajur")!),
  one(balance),
  one(profit),
  one(yearToDate),
];
