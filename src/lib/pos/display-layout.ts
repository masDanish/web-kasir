// Susunan teks customer display: baris x karakter. Murni, dipakai di server dan browser.

export type DisplayType = {
  id: string;
  name: string;
  rows: number;
  cols: number;
  welcome: string; // saat tidak ada transaksi
  thanks: string; // setelah pembayaran
};
export const ROWS = { min: 2, max: 10 };
export const COLS = { min: 16, max: 40 };
export const DEFAULT_DISPLAY: DisplayType = {
  id: "",
  name: "Bawaan 2 x 20",
  rows: 2,
  cols: 20,
  welcome: "Selamat datang",
  thanks: "Terima kasih",
};

export type DisplayLine = { name: string; qty: string; unit: string; price: string; net: string };
/** Keadaan yang dikirim layar kasir. Uang berupa teks desimal dari server. */
export type DisplayState =
  | { kind: "idle" }
  | { kind: "cart"; lines: DisplayLine[]; active: number; total: string }
  | { kind: "pay"; total: string }
  | { kind: "paid"; total: string; change: string };

const rp = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const l10n = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

/** Kiri dan kanan dalam satu baris. Bila tidak muat, teks kiri yang dipotong, bukan angkanya. */
export function pair(left: string, right: string, cols: number): string {
  const r = right.slice(0, cols);
  const room = Math.max(cols - r.length - (r ? 1 : 0), 0);
  return left.slice(0, room).padEnd(cols - r.length) + r;
}
export function center(text: string, cols: number): string {
  const t = text.slice(0, cols);
  return t.padStart(Math.floor((cols + t.length) / 2)).padEnd(cols);
}

/** Hasilnya selalu tepat `rows` baris, masing-masing `cols` karakter. */
export function layout(state: DisplayState, type: DisplayType): string[] {
  const { rows, cols } = type;
  const blank = " ".repeat(cols);
  const fill = (top: string[], bottom: string[] = []) => {
    const head = top.slice(0, Math.max(rows - bottom.length, 0));
    return [...head, ...Array<string>(Math.max(rows - head.length - bottom.length, 0)).fill(blank), ...bottom];
  };
  const middle = (lines: string[]) =>
    fill([...Array<string>(Math.max(Math.floor((rows - lines.length) / 2), 0)).fill(blank), ...lines]);

  if (state.kind === "cart" && state.lines.length > 0) {
    const now = state.lines[state.active] ?? state.lines[state.lines.length - 1];
    const total = pair("TOTAL", rp(state.total), cols);
    if (rows === 2) return [pair(now.name, rp(now.net), cols), total];
    // barang yang baru disentuh memakai dua baris tepat di atas total, sisanya satu baris per barang
    const others = state.lines.filter((l) => l !== now);
    const room = rows - 3;
    const before = room > 0 ? others.slice(-room).map((l) => pair(`${l10n(l.qty)} ${l.name}`, rp(l.net), cols)) : [];
    return fill(
      [...before, pair(now.name, "", cols), pair(`${l10n(now.qty)} ${now.unit} x ${rp(now.price)}`, rp(now.net), cols)],
      [total],
    );
  }
  if (state.kind === "pay") return middle([center("TOTAL BELANJA", cols), center(rp(state.total), cols)]);
  if (state.kind === "paid") {
    const money = [pair("TOTAL", rp(state.total), cols), pair("KEMBALI", rp(state.change), cols)];
    const thanks = type.thanks
      ? type.thanks
          .split("\n")
          .map((t) => center(t, cols))
          .slice(0, rows - 2)
      : [];
    return fill(money, thanks);
  }
  return middle(
    type.welcome
      .split("\n")
      .slice(0, rows)
      .map((t) => center(t, cols)),
  );
}
