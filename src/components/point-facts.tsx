import { Fact } from "@/components/list-parts";

type Row = { type: string; points: number; reversesId: number | null };

/** Poin yang digerakkan satu dokumen penjualan atau retur. Tidak tampil bila dokumennya tidak menyentuh poin. */
export function PointFacts({ rows, side }: { rows: Row[]; side: "sale" | "return" }) {
  const of = (type: string) =>
    Math.abs(rows.filter((r) => r.reversesId === null && r.type === type).reduce((s, r) => s + r.points, 0));
  const [earned, spent] = [of("EARN"), of("PAY")];
  return (
    <>
      {earned > 0 && (
        <Fact label={side === "sale" ? "Poin didapat" : "Poin dicabut"}>{earned.toLocaleString("id-ID")}</Fact>
      )}
      {spent > 0 && (
        <Fact label={side === "sale" ? "Poin dipakai" : "Poin dikembalikan"}>{spent.toLocaleString("id-ID")}</Fact>
      )}
    </>
  );
}
