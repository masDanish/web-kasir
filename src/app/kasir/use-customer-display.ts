"use client";

import { useEffect, useRef } from "react";
import type { DisplayState } from "@/lib/pos/display-layout";

const IDLE = JSON.stringify({ kind: "idle" } satisfies DisplayState);

/** Kirim keadaan kasir ke jendela layar pelanggan. null = belum ada angka pasti, tampilan lama dipertahankan. */
export function useCustomerDisplay(channel: string, state: DisplayState | null) {
  const last = useRef(IDLE);
  const ref = useRef<BroadcastChannel | null>(null);
  const text = state && JSON.stringify(state);

  useEffect(() => {
    const ch = new BroadcastChannel(channel);
    ref.current = ch;
    const send = (t: string) => ch.postMessage(JSON.parse(t));
    ch.onmessage = (e) => {
      if (e.data === "hello") send(last.current);
    };
    const leave = () => send(IDLE); // tab kasir ditutup atau dimuat ulang
    window.addEventListener("pagehide", leave);
    send(last.current);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
      ch.close();
      ref.current = null;
    };
  }, [channel]);

  useEffect(() => {
    if (!text) return;
    last.current = text;
    ref.current?.postMessage(JSON.parse(text));
  }, [text]);
}

/** Buka jendela layar pelanggan, atau tampilkan lagi bila sudah terbuka. false = diblokir browser. */
export function openCustomerDisplay(): boolean {
  const w = window.open("/kasir/display", "layar-pelanggan", "popup,width=900,height=420");
  w?.focus();
  return !!w;
}
