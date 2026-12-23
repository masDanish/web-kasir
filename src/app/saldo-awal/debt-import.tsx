"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { AlertCircle, Download, FileSpreadsheet, LoaderCircle } from "lucide-react";
import type { DebtSheetError } from "@/lib/accounting/opening-debt-batch";
import type { Side } from "@/lib/accounting/settlement";

/** Import Excel di Saldo Awal Hutang / Piutang: unduh templat, isi, lalu unggah. Satu baris salah = tidak ada yang disimpan. */
export function DebtImport({ side }: { side: Side }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy: boolean; message: string | null; errors: DebtSheetError[] }>({
    busy: false,
    message: null,
    errors: [],
  });
  const url = `/api/saldo-awal/lembar?jenis=${side}`;
  const send = async (file: File) => {
    setState({ busy: true, message: null, errors: [] });
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch(url, { method: "POST", body });
      const r = (await res.json()) as { message: string; errors?: DebtSheetError[] };
      setState({ busy: false, message: res.ok ? null : r.message, errors: r.errors ?? [] });
      if (!res.ok) return;
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.refresh();
    } catch {
      setState({ busy: false, message: "Koneksi terputus. Muat ulang halaman, lalu periksa isinya.", errors: [] });
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <a href={url} className="ipos-btn" download>
          <Download size={14} /> Unduh templat Excel
        </a>
        <button type="button" className="ipos-btn" disabled={state.busy} onClick={() => input.current?.click()}>
          {state.busy ? <LoaderCircle size={14} className="ipos-spin" /> : <FileSpreadsheet size={14} />} Import Excel
        </button>
        <input
          ref={input}
          type="file"
          accept=".xlsx"
          hidden
          aria-label="Berkas Excel"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void send(file);
          }}
        />
      </div>
      {state.message && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <div>
            {state.message}
            {state.errors.length > 0 && (
              <ul className="ipos-list">
                {state.errors.map((e, i) => (
                  <li key={i}>
                    Baris {e.row}, {e.column}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
