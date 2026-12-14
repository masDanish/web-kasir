export type Party = {
  name: string;
  phone: string | null;
  address: string | null;
  email: string | null;
  fax: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  country: string | null;
  contactPerson: string | null;
  note: string | null;
  bankName: string | null;
  bankAccountNo: string | null;
  bankAccountName: string | null;
};

export const PARTY_LIMITS: Record<keyof Party, [string, number]> = {
  name: ["Nama", 100],
  phone: ["Telepon", 30],
  address: ["Alamat", 300],
  email: ["Email", 100],
  fax: ["Fax", 30],
  city: ["Kota", 60],
  province: ["Provinsi", 60],
  postalCode: ["Kode pos", 10],
  country: ["Negara", 60],
  contactPerson: ["Kontak", 100],
  note: ["Keterangan", 300],
  bankName: ["Nama bank", 60],
  bankAccountNo: ["No. rekening", 40],
  bankAccountName: ["Atas nama", 100],
};

export function readParty(form: FormData): { ok: true; data: Party } | { ok: false; message: string } {
  const get = (k: string) => String(form.get(k) ?? "").trim();

  if (!get("name")) return { ok: false, message: "Nama wajib diisi." };
  for (const [key, [label, max]] of Object.entries(PARTY_LIMITS)) {
    if (get(key).length > max) return { ok: false, message: `${label} maksimal ${max} karakter.` };
  }
  const email = get("email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, message: "Format email tidak valid." };
  }

  const opt = (k: string) => get(k) || null;
  return {
    ok: true,
    data: {
      name: get("name"),
      phone: opt("phone"),
      address: opt("address"),
      email: opt("email"),
      fax: opt("fax"),
      city: opt("city"),
      province: opt("province"),
      postalCode: opt("postalCode"),
      country: opt("country"),
      contactPerson: opt("contactPerson"),
      note: opt("note"),
      bankName: opt("bankName"),
      bankAccountNo: opt("bankAccountNo"),
      bankAccountName: opt("bankAccountName"),
    },
  };
}

// kembalikan pesan kesalahan, atau null bila kode sah
export function checkCode(code: string): string | null {
  if (!code) return "Kode wajib diisi.";
  if (!/^[A-Za-z0-9._/-]{1,20}$/.test(code)) {
    return "Kode 1 sampai 20 karakter: huruf, angka, titik, garis bawah, garis miring, atau minus.";
  }
  return null;
}
