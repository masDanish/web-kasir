"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, LoaderCircle, Upload } from "lucide-react";

/** Unggah berkas .wkb yang pernah diunduh, misalnya setelah pindah server. */
export function UploadForm() {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message ?? "Server menolak berkas ini.");
      setMessage({ ok: true, text: "Berkas diterima dan isinya utuh. Pilih Restore di daftar untuk memakainya." });
      router.refresh();
    } catch (e) {
      const putus = e instanceof TypeError;
      setMessage({ ok: false, text: putus ? "Koneksi terputus saat mengunggah. Coba lagi." : (e as Error).message });
    } finally {
      setBusy(false);
      input.value = "";
    }
  };

  return (
    <div className="ipos-form">
      <label className="ipos-field" htmlFor={id}>
        Unggah berkas backup (.wkb)
        <input id={id} type="file" accept=".wkb" disabled={busy} onChange={(e) => void send(e.currentTarget)} />
        <small className="ipos-muted font-normal">
          Hanya berkas buatan aplikasi ini dengan BACKUP_SECRET yang sama yang diterima.
        </small>
      </label>
      {busy && (
        <p className="ipos-muted flex items-center gap-2" role="status">
          <LoaderCircle size={16} className="ipos-spin" /> Mengunggah dan memeriksa isinya...
        </p>
      )}
      {message && (
        <div className={message.ok ? "ipos-success" : "ipos-banner"} role={message.ok ? "status" : "alert"}>
          {message.ok ? <Upload size={17} /> : <AlertCircle size={17} />}
          <span>{message.text}</span>
        </div>
      )}
    </div>
  );
}
