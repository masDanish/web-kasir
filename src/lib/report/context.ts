// Saringan laporan dari alamat halaman. Semuanya diperiksa di sini: cabang, periode, dan pilihan yang tidak dikenal dianggap tidak diisi.
import { Prisma } from "../../generated/prisma/client";
import { localDate, startOfLocalDay } from "../core/dates";
import { first } from "../core/paging";
import { addDays } from "../stock/stock-card";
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
  let [from, to] = [first(raw.dari) || monthStart, first(raw.sampai) || today];
  if (def.time === "date") from = to;
  const badPeriod = def.time !== "none" && !(validDay(from) && validDay(to) && from <= to);
  if (badPeriod) [from, to] = def.time === "date" ? [today, today] : [monthStart, today];
  if (def.time === "period") query.dari = from;
  if (def.time !== "none") query.sampai = to;
  const branches: ReportBranch[] = chosen.map((b) => ({
    ...b,
    from: startOfLocalDay(from, b.timezone)!,
    until: startOfLocalDay(addDays(to, 1)!, b.timezone)!,
  }));

  const values: Record<string, string> = {};
  const filters: LoadedFilter[] = [];
  for (const f of def.filters) {
    const text = first(raw[f.name]).trim().slice(0, 100);
    if (f.type === "text") {
      filters.push({ ...f, value: text, choices: [] });
      values[f.name] = text;
      if (text) labels.push(`${f.label}: "${text}"`);
    } else {
      const choices = typeof f.options === "function" ? await f.options(db, branches) : f.options;
      const found = choices.find((o) => o.value === text) ?? (f.all === undefined ? choices[0] : undefined);
      filters.push({ ...f, value: found?.value ?? "", choices });
      values[f.name] = found?.value ?? "";
      if (found) labels.push(`${f.label}: ${found.label}`);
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
