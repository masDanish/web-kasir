"use client";

import { useState } from "react";
import {
  ACCENTS,
  type Appearance,
  BACKGROUNDS,
  MAX_BACKGROUND_BYTES,
  THEMES,
  VEILS,
  type Background,
} from "@/lib/core/appearance";

/** Foto kamera biasanya beberapa MB. Diperkecil di browser sampai muat, hasilnya WebP paling lebar 1920 titik. */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1920 / bitmap.width, 1920 / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.7, 0.5, 0.3]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", quality));
    if (blob && blob.size <= MAX_BACKGROUND_BYTES) return new File([blob], "background.webp", { type: blob.type });
  }
  throw new Error("terlalu besar");
}

export function AppearanceFields({ value, hasImage }: { value: Appearance; hasImage: boolean }) {
  const [background, setBackground] = useState<Background>(value.background);
  const [note, setNote] = useState("");

  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return setNote("");
    setNote("Menyiapkan gambar...");
    try {
      const small = await shrink(file);
      const list = new DataTransfer();
      list.items.add(small);
      input.files = list.files;
      setNote(`Siap disimpan (${Math.ceil(small.size / 1024)} KB).`);
    } catch {
      input.value = "";
      setNote("Gambar tidak bisa dibaca. Pilih berkas JPEG, PNG, atau WebP lain.");
    }
  };

  return (
    <>
      <fieldset className="ipos-field">
        <legend className="mb-2">Warna tema</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(ACCENTS).map(([key, a]) => (
            <label key={key} className="ipos-swatch">
              <input type="radio" name="accent" value={key} defaultChecked={key === value.accent} />
              <span style={{ background: a.light }} aria-hidden />
              {a.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="ipos-form-grid">
        <label className="ipos-field">
          Mode bawaan
          <select name="theme" defaultValue={value.theme}>
            {Object.entries(THEMES).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <small className="ipos-muted font-normal">Dipakai sampai pengguna memilih sendiri di menu namanya.</small>
        </label>
        <label className="ipos-field">
          Background
          {/* defaultValue, bukan value: React mengosongkan formulir setelah disimpan dan select terkendali ikut kembali ke pilihan pertama */}
          <select
            name="background"
            defaultValue={value.background}
            onChange={(e) => setBackground(e.target.value as Background)}
          >
            {Object.entries(BACKGROUNDS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="ipos-field" hidden={background !== "gambar"}>
          {hasImage ? "Ganti gambar" : "Gambar"}
          <input
            type="file"
            name="image"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void pick(e.currentTarget)}
          />
          <small className="ipos-muted font-normal" role="status">
            {note || (hasImage ? "Kosongkan untuk memakai gambar yang sekarang." : "Gambar besar diperkecil otomatis.")}
          </small>
        </label>
        <label className="ipos-field" hidden={background !== "gambar"}>
          Lapisan di atas gambar
          <select name="veil" defaultValue={value.veil}>
            {Object.entries(VEILS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <small className="ipos-muted font-normal">Semakin tebal, semakin mudah tulisan dibaca.</small>
        </label>
      </div>
    </>
  );
}
