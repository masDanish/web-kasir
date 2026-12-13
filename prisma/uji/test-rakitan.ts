// Jalankan: npx tsx prisma/uji/test-rakitan.ts   (tidak butuh database)
import { explodeAssembly, wouldCreateCycle, type Edges, type Parts } from "../../src/lib/catalog/assembly";

let gagal = 0;
function cek(nama: string, hasil: string, harapan: string) {
  const ok = hasil === harapan;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}

// A -> B -> C
const edges: Edges = new Map([
  [1, [2]],
  [2, [3]],
]);
cek("pakai diri sendiri", String(wouldCreateCycle(edges, 1, 1)), "true");
cek("C memakai A (melingkar langsung dua tingkat)", String(wouldCreateCycle(edges, 3, 1)), "true");
cek("B memakai A (melingkar)", String(wouldCreateCycle(edges, 2, 1)), "true");
cek("A memakai C (berlian, boleh)", String(wouldCreateCycle(edges, 1, 3)), "false");
cek("item lain (boleh)", String(wouldCreateCycle(edges, 9, 1)), "false");
cek("graf kosong", String(wouldCreateCycle(new Map(), 1, 2)), "false");

// A = 2 x B + 1 x C ; B = 3 x D  => 1 A = D 6, C 1
const parts: Parts = new Map([
  [
    1,
    [
      { componentId: 2, qty: "2" },
      { componentId: 3, qty: "1" },
    ],
  ],
  [2, [{ componentId: 4, qty: "3" }]],
]);
const r = explodeAssembly(parts, 1, "1");
cek("1 rakitan: D", String(r.get(4)?.toFixed(4)), "6.0000");
cek("1 rakitan: C", String(r.get(3)?.toFixed(4)), "1.0000");
cek("tanpa B di hasil", String(r.has(2)), "false");
const r5 = explodeAssembly(parts, 1, "2.5");
cek("2,5 rakitan: D", String(r5.get(4)?.toFixed(4)), "15.0000");
// komponen yang sama lewat dua jalur dijumlahkan
const diamond: Parts = new Map([
  [
    1,
    [
      { componentId: 2, qty: "1" },
      { componentId: 3, qty: "1" },
    ],
  ],
  [2, [{ componentId: 4, qty: "2" }]],
  [3, [{ componentId: 4, qty: "5" }]],
]);
cek("dua jalur dijumlahkan", String(explodeAssembly(diamond, 1, "1").get(4)?.toFixed(4)), "7.0000");
// data melingkar yang lolos tetap tidak membuat program menggantung
try {
  explodeAssembly(new Map([[1, [{ componentId: 1, qty: "1" }]]]), 1, "1");
  gagal++;
  console.log("GAGAL melingkar tidak error");
} catch (e) {
  console.log(`OK    melingkar dihentikan: ${(e as Error).message}`);
}

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
