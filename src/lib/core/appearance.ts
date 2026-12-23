// Tema warna dan background (Setting kunci "tampilan", gambarnya di AppImage kunci "background"). Berlaku untuk semua pengguna.
// Terang atau gelap tetap pilihan tiap orang di browsernya; di sini hanya bawaannya.

export const BACKGROUND_KEY = "background";
export const LOGO_KEY = "logo"; // logo usaha di kop laporan
export const MAX_BACKGROUND_BYTES = 800 * 1024; // di bawah batas 1 MB kiriman Server Action

/** Warna utama untuk mode terang dan gelap. Teks putih di atasnya harus tetap terbaca (kontras minimal 4,5; gelap 3,5). */
export const ACCENTS = {
  biru: { label: "Biru", light: "#2457a6", dark: "#3f7bd9" },
  toska: { label: "Toska", light: "#0f6e70", dark: "#1f8a8c" },
  hijau: { label: "Hijau", light: "#1f6f43", dark: "#2c8a56" },
  jingga: { label: "Jingga", light: "#a3480f", dark: "#c45f20" },
  merah: { label: "Merah", light: "#a12a3a", dark: "#cf4a5c" },
  ungu: { label: "Ungu", light: "#6a3fa0", dark: "#8a60c4" },
  langit: { label: "Biru langit", light: "#0369a1", dark: "#2b86bd" },
  nila: { label: "Nila", light: "#3c46a8", dark: "#6570d8" },
  muda: { label: "Merah muda", light: "#a62670", dark: "#c94f92" },
  emas: { label: "Emas", light: "#7a5a00", dark: "#a07a1a" },
  zaitun: { label: "Zaitun", light: "#566312", dark: "#78862a" },
  cokelat: { label: "Cokelat", light: "#7a4a2b", dark: "#a56a45" },
  abu: { label: "Abu-abu", light: "#475569", dark: "#64748b" },
} as const;
export type Accent = keyof typeof ACCENTS;

export const THEMES = { system: "Ikuti perangkat", light: "Terang", dark: "Gelap" } as const;
export type Theme = keyof typeof THEMES;

export const BACKGROUNDS = { polos: "Polos", titik: "Titik", kotak: "Kotak", gambar: "Gambar sendiri" } as const;
export type Background = keyof typeof BACKGROUNDS;

/** Lapisan warna di atas gambar supaya judul halaman tetap terbaca, dalam persen. */
export const VEILS = { 60: "Tipis", 75: "Sedang", 90: "Tebal" } as const;

export type Appearance = { accent: Accent; theme: Theme; background: Background; veil: number };

const has = <T extends object>(list: T, v: unknown): v is keyof T & string => typeof v === "string" && v in list;

export function toAppearance(value: unknown): Appearance {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    accent: has(ACCENTS, v.accent) ? v.accent : "biru",
    theme: has(THEMES, v.theme) ? v.theme : "system",
    background: has(BACKGROUNDS, v.background) ? v.background : "polos",
    veil: String(v.veil) in VEILS ? Number(v.veil) : 75,
  };
}

/** Token warna turunan dari satu warna utama. Tema biru bawaan memakai nilai di globals.css apa adanya. */
function accentCss(accent: Accent): string {
  if (accent === "biru") return "";
  const { light, dark } = ACCENTS[accent];
  const mix = (n: number, other: string) => `color-mix(in srgb, var(--primary) ${n}%, ${other})`;
  const tokens = (color: string, text: string) =>
    [
      `--primary:${color}`,
      `--primary-hover:${mix(86, text === "black" ? "black" : "white")}`,
      `--primary-soft:${mix(text === "black" ? 10 : 24, "var(--surface)")}`,
      `--blue-mid:${mix(88, "white")}`,
      `--ring:${mix(60, "var(--surface)")}`,
      `--link:${mix(text === "black" ? 100 : 62, text)}`,
      `--text-active:${mix(text === "black" ? 92 : 50, text)}`,
      `--text-avatar:${mix(text === "black" ? 90 : 45, text)}`,
      `--avatar-surface:${mix(text === "black" ? 14 : 28, "var(--surface)")}`,
      `--surface-hover-blue:${mix(text === "black" ? 7 : 20, "var(--surface)")}`,
      `--surface-active-gradient:${mix(text === "black" ? 5 : 20, "var(--surface)")}`,
      `--surface-selection:${mix(text === "black" ? 25 : 50, "var(--surface)")}`,
      `--text-selection:${text === "black" ? mix(60, "black") : "white"}`,
      `--border-focus-soft:${mix(text === "black" ? 18 : 35, "var(--surface)")}`,
      `--border-icon-hover:${mix(35, "var(--surface)")}`,
    ].join(";");
  return `html:root{${tokens(light, "black")}}html:root[data-theme="dark"]{${tokens(dark, "white")}}`;
}

function backgroundCss(a: Appearance, version: number | null): string {
  if (a.background === "titik")
    return `.ipos-main{background-image:radial-gradient(var(--border-control) 1px,transparent 1px);background-size:18px 18px}`;
  if (a.background === "kotak")
    return `.ipos-main{background-image:linear-gradient(var(--border) 1px,transparent 1px),linear-gradient(90deg,var(--border) 1px,transparent 1px);background-size:28px 28px}`;
  if (a.background === "gambar" && version !== null) {
    const veil = `color-mix(in srgb,var(--background) ${a.veil}%,transparent)`;
    return `.ipos-main{background:linear-gradient(${veil},${veil}),url("/api/tampilan/background?v=${version}") center/cover fixed no-repeat}`;
  }
  return "";
}

/** Isi <style>. Semua bagiannya berasal dari daftar di atas, tidak ada teks dari pengguna. */
export const appearanceCss = (a: Appearance, version: number | null) =>
  `${accentCss(a.accent)}${backgroundCss(a, version)}`;
