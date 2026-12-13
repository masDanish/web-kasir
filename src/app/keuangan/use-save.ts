"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SaveResult } from "../pembelian/editor";

/** Simpan dokumen keuangan: kunci klien tetap sama bila tombol ditekan lagi setelah koneksi putus, jadi tidak pernah dobel. */
export function useSave(save: (payload: unknown) => Promise<SaveResult>, next: (id: number) => string) {
  const router = useRouter();
  const clientKey = useRef<string | null>(null);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const fail = (error: string) => setState({ busy: false, error });
  const submit = async (payload: object) => {
    if (state.busy) return;
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID();
    try {
      const r = await save({ ...payload, clientKey: clientKey.current });
      if (!r.ok) return fail(r.message);
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push(next(r.id));
    } catch {
      fail("Koneksi terputus, hasilnya belum pasti. Tekan tombolnya lagi: transaksi tidak akan dobel.");
    }
  };
  return { ...state, fail, submit, clear: () => setState((s) => (s.error ? { ...s, error: null } : s)) };
}
