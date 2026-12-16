// Data pajak pelanggan untuk faktur pajak keluaran. Murni, dipakai formulir pelanggan dan ekspor Coretax.
import type { TaxDocument } from "../../generated/prisma/client";

/** code = isi BuyerDocument di XML Coretax. Selain TIN belum dicocokkan dengan ekspor iPOS. */
export const TAX_DOCUMENTS: Record<TaxDocument, { label: string; code: string }> = {
  TIN: { label: "NPWP", code: "TIN" },
  NATIONAL_ID: { label: "NIK", code: "National ID" },
  PASSPORT: { label: "Paspor", code: "Passport" },
  OTHER_ID: { label: "Dokumen lain", code: "Other ID" },
};
export type TaxParty = {
  taxDocument: TaxDocument;
  passportNo: string | null;
  otherDocNo: string | null;
  nitku: string | null;
  taxName: string | null;
  taxAddress: string | null;
  taxCountry: string;
};
export const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** NPWP 16 angka. NPWP lama yang 15 angka diberi angka 0 di depan, sesuai aturan NPWP 16 digit. Selain itu null. */
export function npwp16(v: string | null | undefined): string | null {
  const d = digits(v);
  return d.length === 16 ? d : d.length === 15 ? `0${d}` : null;
}
/** Nomor tempat kegiatan usaha; kosong berarti kantor pusat (NPWP diikuti 000000). */
export const nitkuOf = (nitku: string | null | undefined, npwp: string) =>
  digits(nitku).length === 22 ? digits(nitku) : `${npwp}000000`;

/** Teks = pesan galat. Kelengkapannya baru diperiksa saat ekspor, karena tidak semua pelanggan meminta faktur pajak. */
export function readTaxParty(form: FormData): TaxParty | string {
  const get = (k: string, max: number) =>
    String(form.get(k) ?? "")
      .trim()
      .slice(0, max);
  const taxDocument = get("taxDocument", 20) || "TIN";
  if (!Object.hasOwn(TAX_DOCUMENTS, taxDocument)) return "Dokumen faktur pajak tidak dikenal.";
  const nitku = digits(get("nitku", 40));
  if (nitku && nitku.length !== 22) return "NITKU harus 22 angka.";
  const taxCountry = get("taxCountry", 5).toUpperCase() || "IDN";
  if (!/^[A-Z]{3}$/.test(taxCountry)) return "Kode negara harus 3 huruf, misalnya IDN.";
  return {
    taxDocument: taxDocument as TaxDocument,
    passportNo: get("passportNo", 30) || null,
    otherDocNo: get("otherDocNo", 50) || null,
    nitku: nitku || null,
    taxName: get("taxName", 150) || null,
    taxAddress: get("taxAddress", 300) || null,
    taxCountry,
  };
}
