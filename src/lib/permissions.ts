export const MENUS = ["user", "role", "perusahaan", "nomor"];
export const ACTIONS = ["view", "create", "update", "delete"];
export const ALL = MENUS.flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));

// pelaku tidak boleh memberi atau mengubah hak di atas miliknya
export function within(mine: string[], target: string[]) {
  return mine.includes("*") || target.every((p) => mine.includes(p));
}