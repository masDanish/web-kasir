import { fitBarcode, LINE, PARTS, textOf, type LabelItem, type LabelSize } from "@/lib/label/label";

const mm = (v: number) => `${v}mm`;

/** Satu label dengan ukuran sebenarnya. Dipakai pratinjau dan cetakan. */
export function LabelView({ size: t, item }: { size: LabelSize; item: LabelItem }) {
  return (
    <div className="ipos-label" style={{ width: mm(t.width), height: mm(t.height) }}>
      {PARTS.map((part) => {
        const b = t.elements[part];
        if (!b) return null;
        const place = { left: mm(b.x), top: mm(b.y), width: mm(b.w), height: mm(b.h) };
        if (part === "barcode") {
          const fit = item.barcode === null ? null : fitBarcode(item.barcode, b.w, t.paper);
          if (!fit) return null;
          return (
            <svg
              key={part}
              style={place}
              viewBox={`0 0 ${b.w} ${b.h}`}
              shapeRendering="crispEdges"
              role="img"
              aria-label={`Barcode ${item.barcode}`}
              data-barcode={item.barcode}
            >
              <path fill="#000" d={fit.bars.map((r) => `M${fit.x + r.x} 0h${r.w}v${b.h}h${-r.w}z`).join("")} />
            </svg>
          );
        }
        return (
          <div
            key={part}
            style={{
              ...place,
              fontSize: `${b.size}pt`,
              lineHeight: LINE,
              textAlign: b.align,
              fontWeight: b.bold ? 700 : 400,
              // nama boleh beberapa baris selama muat; isi lain selalu satu baris
              whiteSpace: part === "name" ? "normal" : "nowrap",
            }}
          >
            {textOf(part, item)}
          </div>
        );
      })}
    </div>
  );
}
