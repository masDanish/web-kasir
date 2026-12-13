export const PAGE_SIZE = 20;

type Raw = string | string[] | undefined;
export type SP = Promise<{ q?: Raw; page?: Raw; edit?: Raw }>;

export function first(v: Raw) {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

export function readParams(sp: { q?: Raw; page?: Raw; edit?: Raw }) {
  const q = first(sp.q).trim().slice(0, 100);
  const rawPage = Number(first(sp.page));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const rawEdit = Number(first(sp.edit));
  const edit = Number.isInteger(rawEdit) && rawEdit > 0 ? rawEdit : 0;
  return { q, page, edit };
}

// total dihitung dulu di database, lalu halaman dijepit agar tidak melewati batas
export function pageInfo(total: number, page: number) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, pages);
  return { pages, current, skip: (current - 1) * PAGE_SIZE, take: PAGE_SIZE };
}
