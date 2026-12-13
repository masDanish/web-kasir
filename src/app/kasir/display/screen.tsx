import { layout, type DisplayState, type DisplayType } from "@/lib/pos/display-layout";

/** Papan teks. Ukuran huruf mengikuti ruang yang tersedia, di jendela penuh maupun di pratinjau. */
export function DisplayScreen({ state, type }: { state: DisplayState; type: DisplayType }) {
  return (
    <div className="ipos-display" aria-live="polite">
      <pre style={{ fontSize: `min(${94 / (type.cols * 0.6)}cqw, ${92 / (type.rows * 1.3)}cqh)` }}>
        {layout(state, type).join("\n")}
      </pre>
    </div>
  );
}
