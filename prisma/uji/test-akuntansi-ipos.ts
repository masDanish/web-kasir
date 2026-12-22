// Uji paket akuntansi ikut iPOS (2026-12-22). Data uji berawalan "UJIAK"; bagian akun berjalan di transaksi yang dibatalkan.
//   npx tsx prisma/uji/test-akuntansi-ipos.ts
import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";
import { accountTree, AccountError, saveAccount } from "../../src/lib/accounting/account-form";

const P = "UJIAK";
let gagal = 0;
function cek(nama: string, dapat: unknown, harus: unknown) {
  const ok = String(dapat) === String(harus);
  if (!ok) gagal++;
  console.log(ok ? `OK    ${nama}: ${dapat}` : `GAGAL ${nama}: ${dapat} (seharusnya ${harus})`);
}
async function tolak(nama: string, fn: () => Promise<unknown>, pesan: string) {
  try {
    await fn();
    cek(nama, "berhasil", `ditolak: ${pesan}`);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    cek(nama, m.includes(pesan) ? `ditolak: ${pesan}` : m, `ditolak: ${pesan}`);
  }
}
class Batal extends Error {}

async function ujiDaftarPerkiraan() {
  console.log("== Daftar Rekening Perkiraan ==");
  await prisma
    .$transaction(async (t) => {
      const simpan = (x: Partial<Parameters<typeof saveAccount>[1]>) =>
        saveAccount(t, {
          id: null,
          header: false,
          type: "ASSET",
          parentId: null,
          codeRest: "",
          name: "Uji",
          isCashBank: false,
          ...x,
        });
      const induk = await simpan({ header: true, codeRest: `${P}0`, name: "KAS & BANK UJI" });
      cek("kode berawalan nomor kelompok", induk.code, `1-${P}0`);
      const kas = await simpan({ parentId: induk.id, codeRest: `${P}1`, name: "KAS UJI", isCashBank: true });
      cek("kode detail", kas.code, `1-${P}1`);
      const lain = await simpan({ type: "OTHER_INCOME", codeRest: `${P}7`, name: "PENDAPATAN LAIN UJI" });
      cek("kelompok Pendapatan Lain berawalan 7", lain.code, `7-${P}7`);
      await tolak("kode ganda", () => simpan({ codeRest: `${P}1` }), "sudah dipakai");
      await tolak("tanpa kode", () => simpan({ codeRest: " " }), "wajib diisi");
      await tolak("header kas/bank", () => simpan({ header: true, codeRest: `${P}2`, isCashBank: true }), "header");
      await tolak("di bawah detail", () => simpan({ parentId: kas.id, codeRest: `${P}3` }), "harus perkiraan header");
      await tolak(
        "di bawah header kelompok lain",
        () => simpan({ type: "EXPENSE", parentId: induk.id, codeRest: `${P}4` }),
        "kelompok Biaya",
      );
      await tolak(
        "header yang punya anak dijadikan detail",
        () => simpan({ id: induk.id, header: false, name: "KAS & BANK UJI" }),
        "harus tetap header",
      );
      await tolak(
        "kelompok header yang punya anak diganti",
        () => simpan({ id: induk.id, header: true, type: "LIABILITY", name: "KAS & BANK UJI" }),
        "tidak bisa diganti",
      );
      await tolak(
        "siklus",
        () => simpan({ id: induk.id, header: true, parentId: induk.id, name: "X" }),
        "dirinya sendiri",
      );
      const ubah = await simpan({
        id: kas.id,
        parentId: induk.id,
        name: "KAS KECIL UJI",
        isCashBank: true,
        codeRest: "abaikan",
      });
      cek("edit tidak mengubah kode", ubah.code, `1-${P}1`);
      const rows = await t.account.findMany({ where: { code: { contains: P } } });
      cek(
        "pohon: header lalu detail di bawahnya",
        accountTree(rows)
          .filter((r) => r.type === "ASSET")
          .map((r) => `${r.depth}:${r.code}`)
          .join(" "),
        `0:1-${P}0 1:1-${P}1`,
      );
      cek(
        "pesan galat bertipe AccountError",
        (await simpan({ codeRest: `${P}1` }).catch((e) => e)) instanceof AccountError,
        true,
      );
      throw new Batal();
    })
    .catch((e) => {
      if (!(e instanceof Batal)) throw e;
    });
  cek("tidak ada sisa data uji akun", await prisma.account.count({ where: { code: { contains: P } } }), 0);
}

async function main() {
  await ujiDaftarPerkiraan();
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
  });
