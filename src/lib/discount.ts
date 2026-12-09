// diskon bertingkat, contoh "10+5+2": tiap bagian persen 0 sampai 100, maksimal 2 desimal
export function checkDiscount(value: string): string | null {
  if (!value) return null;
  if (value.length > 40) return "Diskon maksimal 40 karakter.";
  for (const part of value.split("+")) {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(part)) {
      return `Bagian diskon "${part}" tidak valid. Contoh yang benar: 10+5+2`;
    }
    if (Number(part) > 100) return "Diskon tiap tingkat maksimal 100.";
  }
  return null;
}