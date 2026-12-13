// Pembantu Saldo Awal Item (dokumen StockDocument bertipe OPENING).

export const STATUS_LABEL: Record<string, string> = { DRAFT: "Draf", POSTED: "Terposting", VOID: "Dibatalkan" };

const PARTS = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
} as const;

function offsetMs(at: number, timeZone: string): number {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-CA", { timeZone, ...PARTS }).formatToParts(new Date(at)))
    p[x.type] = x.value;
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return local - Math.floor(at / 1000) * 1000;
}

/** "2026-12-01" menjadi awal hari itu menurut zona waktu cabang (dalam UTC). null bila tanggal tidak sah. */
export function startOfLocalDay(text: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const utc = Date.UTC(y, mo - 1, d);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  const first = utc - offsetMs(utc, timeZone);
  return new Date(utc - offsetMs(first, timeZone));
}

/** Tanggal "YYYY-MM-DD" menurut zona waktu cabang. */
export function localDate(at: Date, timeZone: string): string {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at))
    p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}
