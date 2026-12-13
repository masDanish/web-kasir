"use client";

import { useEffect, useState } from "react";
import { Maximize } from "lucide-react";
import type { DisplayState, DisplayType } from "@/lib/pos/display-layout";
import { DisplayScreen } from "./screen";

/** Jendela layar pelanggan. Isinya datang dari layar kasir di browser yang sama, tanpa lewat server. */
export function LiveDisplay({ channel, type }: { channel: string; type: DisplayType }) {
  const [state, setState] = useState<DisplayState>({ kind: "idle" });

  useEffect(() => {
    const ch = new BroadcastChannel(channel);
    ch.onmessage = (e: MessageEvent<DisplayState | "hello">) => {
      if (e.data !== "hello") setState(e.data);
    };
    ch.postMessage("hello"); // minta keadaan terakhir dari layar kasir yang sudah terbuka
    return () => ch.close();
  }, [channel]);

  return (
    <main className="ipos-display-page">
      <DisplayScreen state={state} type={type} />
      <button
        type="button"
        className="ipos-display-full"
        onClick={() => document.documentElement.requestFullscreen().catch(() => {})}
      >
        <Maximize size={16} /> Layar penuh
      </button>
    </main>
  );
}
