// Saringan laporan dari alamat halaman. Semuanya diperiksa di sini: cabang, periode, dan pilihan yang tidak dikenal dianggap tidak diisi.
import { Prisma } from "../../generated/prisma/client";
import { localDate, startOfLocalDay } from "../core/dates";
import { first } from "../core/paging";
import type { Db, Filter, Option, ReportBranch, ReportCtx, ReportDef } from "./types";

const sql = Prisma.sql;
export type RawParams = Record<string, string | string[] | undefined>;
export type LoadedFilter = Filter & { value: string; choices: Option[] };
export type ReportUser = { id: number; permissions: string[]; ledgerAccounts?: number[] };
export type ReadReport = {
  ctx: ReportCtx;
  filters: LoadedFilter[];
  branchChoice: { value: string; choices: Option[] } | null; // null = laporan ini tidak per cabang
  query: Record<string, string>; // saringan yang dipakai, untuk halaman berikutnya, cetakan, dan CSV
  badPeriod: boolean;
  labels: string[]; // keterangan saringan di cetakan
};

const ALL = "semua";
const validDay = (v: string) => startOfLocalDay(v, "UTC") !== null && v >= "2000-01-01" && v < "2100-01-01";

/** Hari terakhir bulan yang memuat tanggal itu. */
export const monthEnd = (day: string) =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);

export async function readReport(
  db: Db,
  user: ReportUser,
  active: { id: number; timezone: string },
  def: ReportDef,
  raw: RawParams,
  now: Date,
): Promise<ReadReport> {
  const query: Record<string, string> = {};
  const labels: string[] = [];

  // hanya cabang yang boleh dibuka pengguna; cabang lain di alamat halaman diabaikan
  const own = (
    await db.userBranch.findMany({
      where: { userId: user.id, branch: { active: true } },
      select: { branch: { select: { id: true, code: true, name: true, timezone: true } } },
      orderBy: { branchId: "asc" },
    })
  ).map((x) => x.branch);
  const asked = first(raw.cabang);
  let chosen = own.filter((b) => b.id === active.id);
  let branchChoice: ReadReport["branchChoice"] = null;
  if (def.branch) {
    if (asked === ALL) chosen = own;
    else if (own.some((b) => String(b.id) === asked)) chosen = own.filter((b) => String(b.id) === asked);
    const value = asked === ALL && own.length > 1 ? ALL : String(chosen[0]?.id ?? "");
    branchChoice = {
      value,
      choices: [
        ...own.map((b) => ({ value: String(b.id), label: b.name })),
        ...(own.length > 1 ? [{ value: ALL, label: "Semua cabang saya" }] : []),
      ],
    };
    if (value !== String(active.id)) query.cabang = value;
    labels.push(`Cabang: ${chosen.map((b) => b.name).join(", ")}`);
  }

  const today = localDate(now, active.timezone);
  const monthStart = `${today.slice(0, 8)}01`;
  // bawaannya seperti iPOS: tanggal 1 sampai akhir bulan
  let [from, to] = [first(raw.dari) || monthStart, first(raw.sampai) || monthEnd(today)];
  if (def.time === "date") from = to = first(raw.sampai) || today;
  if (def.time === "month") {
    // tautan dari laporan lain membawa `sampai`, formulirnya sendiri membawa bulan dan tahun
    const near = validDay(first(raw.sampai)) ? first(raw.sampai) : today;
    from = `${first(raw.tahun) || near.slice(0, 4)}-${(first(raw.bulan) || near.slice(5, 7)).padStart(2, "0")}-01`;
    to = validDay(from) ? monthEnd(from) : from;
  }
  let badPeriod = def.time !== "none" && !(validDay(from) && validDay(to) && from <= to);
  if (badPeriod) [from, to] = def.time === "date" ? [today, today] : [monthStart, monthEnd(today)];
  if (def.time === "period") query.dari = from;
  if (def.time === "month") Object.assign(query, { bulan: from.slice(5, 7), tahun: from.slice(0, 4) });
  else if (def.time !== "none") query.sampai = to;
  // jam menurut zona waktu tiap cabang; menit "sampai" ikut dihitung penuh
  const clock = [first(raw.jam1), first(raw.jam2)].map((v) =>
    def.clock && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : "",
  );
  const minutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
  let [early, late] = [clock[0] ? minutes(clock[0]) : 0, clock[1] ? minutes(clock[1]) + 1 : 1440];
  if (from === to && early >= late) {
    badPeriod = true;
    [early, late, clock[0], clock[1]] = [0, 1440, "", ""];
  }
  if (clock[0]) query.jam1 = clock[0];
  if (clock[1]) query.jam2 = clock[1];
  if (clock[0] || clock[1]) labels.push(`Jam: ${clock[0] || "00:00"} s/d ${clock[1] || "23:59"}`);
  const plus = (d: Date, n: number) => new Date(d.getTime() + n * 60_000);
  const branches: ReportBranch[] = chosen.map((b) => ({
    ...b,
    from: plus(startOfLocalDay(from, b.timezone)!, early),
    until: plus(startOfLocalDay(to, b.timezone)!, late),
  }));

  const values: Record<string, string> = {};
  const filters: LoadedFilter[] = [];
  for (const f of def.filters) {
    const read = (name: string) => first(raw[name]).trim().slice(0, 100);
    const text = read(f.name);
    if (f.type === "text") {
      filters.push({ ...f, value: text, choices: [] });
      values[f.name] = text;
      if (text) labels.push(`${f.label}: "${text}"`);
    } else if (f.type === "range") {
      const [a, z] = [read(`${f.name}1`), read(`${f.name}2`)];
      filters.push({ ...f, value: "", choices: f.suggest ? await f.suggest(db) : [] });
      Object.assign(values, { [`${f.name}1`]: a, [`${f.name}2`]: z });
      if (a) query[`${f.name}1`] = a;
      if (z) query[`${f.name}2`] = z;
      if (a || z) labels.push(`${f.label}: ${a || "awal"} s/d ${z || "akhir"}`);
      continue;
    } else if (f.type === "check") {
      values[f.name] = text === "1" ? "1" : "";
      filters.push({ ...f, value: values[f.name], choices: [] });
      if (values[f.name]) labels.push(f.label);
    } else {
      const choices = typeof f.options === "function" ? await f.options(db, branches) : f.options;
      if (f.type === "multi") {
        // kotak centang mengirim nama yang sama berkali-kali; halaman berikutnya memakai satu teks berpemisah koma
        const asked = [raw[f.name] ?? []].flat().flatMap((v) => v.split(","));
        const found = choices.filter((o) => asked.includes(o.value));
        values[f.name] = found.length === choices.length ? "" : found.map((o) => o.value).join(",");
        filters.push({ ...f, value: values[f.name], choices });
        if (values[f.name]) labels.push(`${f.label}: ${found.map((o) => o.label).join(", ")}`);
      } else {
        const found = choices.find((o) => o.value === text) ?? (f.all === undefined ? choices[0] : undefined);
        filters.push({ ...f, value: found?.value ?? "", choices });
        values[f.name] = found?.value ?? "";
        if (found) labels.push(`${f.label}: ${found.label}`);
      }
    }
    if (values[f.name]) query[f.name] = values[f.name];
  }
  const can = (p: string) => user.permissions.includes("*") || user.permissions.includes(p);
  const { ledgerAccounts } = user;
  return {
    ctx: { branches, active, from, to, values, can, ledgerAccounts },
    filters,
    branchChoice,
    query,
    badPeriod,
    labels,
  };
}

/** Kolom tanggal disimpan UTC tanpa zona waktu; dikirim sebagai teks supaya zona waktu koneksi tidak ikut campur. */
export const at = (d: Date) => sql`${d.toISOString().replace("Z", "")}::timestamp`;

/** Tabel cabang terpilih untuk di-JOIN: b."id", "name", "tz", "from", "until". Sekaligus menjadi batas cabang setiap query. */
export const branchTable = (ctx: Pick<ReportCtx, "branches">) =>
  sql`(VALUES ${Prisma.join(
    ctx.branches.map((b) => sql`(${b.id}::int, ${b.name}::text, ${b.timezone}::text, ${at(b.from)}, ${at(b.until)})`),
  )}) AS b("id", "name", "tz", "from", "until")`;

/** Waktu UTC menjadi teks menurut zona waktu cabang; time = sertakan jam. tz = kolom zona waktunya. */
export const localText = (column: Prisma.Sql, time = false, tz = sql`b."tz"`) =>
  sql`to_char(${column} AT TIME ZONE 'UTC' AT TIME ZONE ${tz}, ${time ? "YYYY-MM-DD HH24:MI" : "YYYY-MM-DD"}::text)`;

/** Pola ILIKE "mengandung teks ini"; tanda % dan _ dari pengguna dicari apa adanya. */
export const likeText = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** Rentang kode "dari s/d" (saringan jenis range); huruf besar kecil sama saja, urutannya menurut karakter. Kosong = tidak dibatasi. */
export function between(v: Record<string, string>, name: string, column: Prisma.Sql): Prisma.Sql {
  const [a, z] = [v[`${name}1`], v[`${name}2`]];
  const side = (op: Prisma.Sql, x: string | undefined) =>
    x ? sql`AND upper(${column}) COLLATE "C" ${op} upper(${x}) COLLATE "C"` : Prisma.empty;
  return sql`${side(sql`>=`, a)} ${side(sql`<=`, z)}`;
}
/** Isi saringan jenis multi sebagai daftar angka id. */
export const idList = (v: string | undefined) => (v ? v.split(",").map(Number) : []);
