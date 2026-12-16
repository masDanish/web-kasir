// Tampilan isi sel laporan di layar dan cetakan.
import type { Cell, Kind } from "./types";

const DAY = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", dateStyle: "medium" });

/** "2026-12-14" atau "2026-12-14 23:30" yang sudah menurut zona waktu cabang. */
export function dayText(v: string): string {
  const [day, time] = v.split(" ");
  const text = DAY.format(new Date(`${day}T00:00:00Z`)).replace(/ /g, " ");
  return time ? `${text}, ${time.replace(":", ".")}` : text;
}

const MONTH = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "long", year: "numeric" });
/** "2026-03" atau "2026-03-01" menjadi "Maret 2026". */
export const monthText = (v: string) => MONTH.format(new Date(`${v.slice(0, 7)}-01T00:00:00Z`));

export function cellText(v: Cell, kind: Kind = "text"): string {
  if (v === null || v === "") return "";
  if (kind === "text") return v;
  if (kind === "date") return dayText(v);
  return Number(v).toLocaleString("id-ID", { maximumFractionDigits: kind === "money" ? 2 : 4 });
}

export const isNumber = (kind?: Kind) => kind === "money" || kind === "qty";
