// Audit hak akses lewat HTTP sungguhan (Modul 13): semua halaman, API, dan aksi server, terhadap hasil build.
// Memakai database sementara berisi alur dua cabang. Jalankan `npm run build` lebih dulu.
//   npm run uji:akses               semua, sekitar 10 menit
//   npm run uji:akses -- aksi       hanya aksi server dan header
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { NAVIGATION } from "../../src/components/navigation";
import { ACTIONS, MENUS } from "../../src/lib/core/permissions";
import { buang, pasang } from "./db-sementara";

const DB = "web_kasir_uji_akses";
const PORT = 3199;
const HANYA_AKSI = process.argv[2] === "aksi";
const URL_DASAR = `http://127.0.0.1:${PORT}`;
let gagal = 0;
function cek(nama: string, salah: string[]) {
  if (salah.length) gagal++;
  console.log(salah.length ? `GAGAL ${nama}:\n  ${salah.join("\n  ")}` : `OK    ${nama}`);
}
/** Jalankan banyak permintaan, paling banyak 8 bersamaan. */
async function semua<T, R>(daftar: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const hasil: R[] = [];
  let n = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (n < daftar.length) {
        const i = n++;
        hasil[i] = await fn(daftar[i]);
      }
    }),
  );
  return hasil;
}

type Jawab = { status: number; isi: string; tujuan: string };
/** tujuan: alamat pengalihan, "hilang" bila data tidak ditemukan, atau "buka". Pengalihan bisa dikirim di dalam isi halaman. */
async function minta(alamat: string, cookie: string | null, init: RequestInit = {}): Promise<Jawab> {
  const r = await fetch(URL_DASAR + alamat, {
    redirect: "manual",
    ...init,
    headers: { ...(init.headers as Record<string, string>), ...(cookie && { cookie: `session=${cookie}` }) },
  });
  const isi = await r.text();
  const pindah =
    r.headers.get("location") ??
    r.headers.get("x-action-redirect")?.split(";")[0] ??
    isi.match(/NEXT_REDIRECT;\w+;([^;"\\]+);/)?.[1];
  const hilang = r.status === 404 || /NEXT_HTTP_ERROR_FALLBACK;404|tidak ditemukan/i.test(isi);
  return {
    status: r.status,
    isi,
    tujuan: pindah ? pindah.replace(URL_DASAR, "").split("?")[0] : hilang ? "hilang" : "buka",
  };
}

async function main() {
  if (!existsSync(".next/BUILD_ID")) throw new Error("Jalankan npm run build lebih dulu.");
  const url = await pasang(DB, ["prisma/seed.ts", "prisma/data-contoh.ts"]);
  process.env.DATABASE_URL = url;
  const { prisma } = await import("../../src/lib/core/prisma");
  const { isiAlur } = await import("./alur-data");
  const { PRESETS } = await import("../../src/lib/label/label");
  const { toRow } = await import("../../src/lib/label/label-items");
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-p", String(PORT), "-H", "127.0.0.1"],
    { env: { ...process.env, DATABASE_URL: url, NODE_ENV: "production" }, stdio: ["ignore", "ignore", "pipe"] },
  );
  let galat = "";
  server.stderr.on("data", (b: Buffer) => (galat += b.toString()));
  try {
    const a = await isiAlur();
    const [cabA, cabB] = [a.A.branch.id, a.B.branch.id];

    // pengguna uji: tanpa hak, satu menu saja, dan hak penuh di cabang kedua; sesinya dibuat langsung
    const masuk = async (nama: string, permissions: string[], branchId: number) => {
      const role = await prisma.role.create({ data: { name: `uji ${nama}`, permissions } });
      const user = await prisma.user.create({
        data: { username: `uji-${nama}`, passwordHash: "-", roleId: role.id, branches: { create: { branchId } } },
      });
      const token = randomBytes(32).toString("base64url");
      await prisma.session.create({
        data: {
          id: createHash("sha256").update(token).digest("hex"),
          userId: user.id,
          branchId,
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      return token;
    };
    const tanpaHak = await masuk("tanpa-hak", [], cabA);
    const adminB = await masuk("admin-b", ["*"], cabB);
    const adminA = await masuk("admin-a", ["*"], cabA);
    const perMenu = new Map<string, string>();
    for (const m of MENUS)
      perMenu.set(
        m,
        await masuk(
          m,
          ACTIONS.map((x) => `${m}.${x}`),
          cabA,
        ),
      );

    // data yang belum dibuat alur, supaya semua halaman rincian punya isi
    const contoh = await prisma.item.findUniqueOrThrow({
      where: { code: "CTH012" },
      include: { units: { include: { prices: true } }, components: true },
    });
    const grup = await prisma.customerGroup.findFirstOrThrow();
    const diskon = await prisma.groupDiscount.create({
      data: { groupId: grup.id, itemId: contoh.id, discount: "5" },
    });
    const wilayah = await prisma.region.create({ data: { name: "Wilayah Uji" } });
    const merek = await prisma.brand.create({ data: { name: "Merek Uji" } });
    const label = await prisma.labelTemplate.create({ data: toRow(PRESETS[0]) });
    const pertama = async (t: { findFirstOrThrow(): Promise<{ id: number }> }) => (await t.findFirstOrThrow()).id;
    const ID: Record<string, number | string> = {
      ...a.dokumen,
      bank: await pertama(prisma.bank as never),
      cabang: cabA,
      "daftar-akun": await pertama(prisma.account as never),
      emoney: await pertama(prisma.eMoneyProduct as never),
      grup: grup.id,
      gudang: a.gudang.A,
      item: contoh.id,
      jenis: await pertama(prisma.category as never),
      merek: merek.id,
      pelanggan: await pertama(prisma.customer as never),
      pengguna: await pertama(prisma.user as never),
      poin: await pertama(prisma.customer as never),
      promo: await pertama(prisma.promo as never),
      role: (await prisma.role.findFirstOrThrow({ where: { name: "uji item" } })).id,
      sales: await pertama(prisma.salesperson as never),
      satuan: await pertama(prisma.unit as never),
      supplier: await pertama(prisma.supplier as never),
      wilayah: wilayah.id,
      "label/ukuran": label.id,
      "kasir/pengaturan/display": 1,
      "persediaan/serial": 1,
    };
    const PARAM: Record<string, number | string> = {
      "[discountId]": diskon.id,
      "[priceId]": contoh.units[0].prices[0].id,
      "[componentId]": contoh.components[0].componentId,
      "[unitRowId]": contoh.units[0].id,
      "[kelompok]": "akuntansi",
      "[laporan]": "jurnal",
      "[master]": "supplier",
      "[jenis]": "supplier",
    };
    const isiAlamat = (pola: string) => {
      const induk = pola.split("/[id]")[0].slice(1);
      return pola.replace(/\[\w+\]/g, (p) => String(p === "[id]" ? (ID[induk] ?? 1) : (PARAM[p] ?? 1)));
    };
    const berkas = (readdirSync("src/app", { recursive: true }) as string[]).map((f) => f.replaceAll("\\", "/"));
    const alamatDari = (akhir: string) =>
      berkas
        .filter((f) => f === akhir || f.endsWith(`/${akhir}`))
        .map((f) => `/${f.slice(0, -akhir.length - 1)}`)
        .sort();
    const halaman = alamatDari("page.tsx");
    const api = alamatDari("route.ts");

    for (let n = 0; ; n++) {
      if (
        await fetch(`${URL_DASAR}/login`).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      if (n > 60) throw new Error(`Server tidak menyala: ${galat}`);
      await new Promise((r) => setTimeout(r, 500));
    }

    if (!HANYA_AKSI) {
      console.log(`-- ${halaman.length} halaman`);
      const RAHASIA = /Payung Lipat|ALUR1|Grosir Sembako|Toko Berkah/;
      const TERBUKA = ["/login", "/ditolak"];
      cek(
        "tanpa login: semua halaman mengalihkan ke /login dan tidak membocorkan data",
        (
          await semua(
            halaman.filter((h) => !TERBUKA.includes(h)),
            async (h) => {
              const r = await minta(isiAlamat(h), null);
              return r.tujuan !== "/login" || RAHASIA.test(r.isi) ? `${h}: ${r.status} ${r.tujuan}` : "";
            },
          )
        ).filter(Boolean),
      );
      const SENDIRI = ["/", "/akun", "/pilih-cabang", "/informasi"];
      cek(
        "tanpa hak: semua halaman menu ditolak",
        (
          await semua(
            halaman.filter((h) => ![...TERBUKA, ...SENDIRI].includes(h)),
            async (h) => {
              const r = await minta(isiAlamat(h), tanpaHak);
              return r.tujuan !== "/ditolak" || RAHASIA.test(r.isi) ? `${h}: ${r.status} ${r.tujuan}` : "";
            },
          )
        ).filter(Boolean),
      );

      // setiap halaman harus bisa dibuka pemegang hak menunya, dan hanya olehnya
      const menuDari = (h: string): string[] => {
        const KHUSUS: [RegExp, string[]][] = [
          [/^\/cetak\//, ["supplier"]],
          [/^\/kasir\/(nota|struk|shift|display)/, ["kasir"]],
          [/^\/poin\/tukar\/baru/, ["tukarpoin"]],
        ];
        const khusus = KHUSUS.find(([pola]) => pola.test(h))?.[1];
        if (khusus) return khusus;
        const cocok = NAVIGATION.flatMap((g) => g.links)
          .filter((l) => l.permission && (h === l.href || h.startsWith(`${l.href}/`)))
          .sort((x, y) => y.href.length - x.href.length)[0];
        return cocok ? [cocok.permission!.split(".")[0]] : [];
      };
      const pasangan = halaman
        .filter((h) => ![...TERBUKA, ...SENDIRI].includes(h))
        .flatMap((h) => {
          // laporan punya enam kelompok, masing-masing dengan haknya
          const alamat = h.startsWith("/laporan/[kelompok]")
            ? NAVIGATION.find((g) => g.title === "Laporan")!.links.map((l) => ({
                h: h
                  .replace("[kelompok]", l.href.split("/")[2])
                  .replace("[laporan]", laporanDari(l.href.split("/")[2])),
                punya: [l.permission!.split(".")[0]],
              }))
            : [{ h, punya: menuDari(h) }];
          return alamat.flatMap((x) => MENUS.map((menu) => ({ ...x, menu })));
        });
      const salah = await semua(pasangan, async ({ h, punya, menu }) => {
        const { tujuan } = await minta(isiAlamat(h), perMenu.get(menu)!);
        const harus = punya.includes(menu);
        if (harus) return tujuan === "/ditolak" || tujuan === "/login" ? `${h}: pemegang hak ${menu} ditolak` : "";
        return tujuan === "/ditolak" ? "" : `${h}: terbuka untuk hak ${menu} (${tujuan})`;
      });
      cek(`satu menu satu hak (${pasangan.length} permintaan)`, salah.filter(Boolean));

      const admin = await semua(
        halaman.filter((h) => h !== "/login"),
        async (h) => {
          const r = await minta(isiAlamat(h), adminA);
          return r.status >= 500 || /NEXT_HTTP_ERROR_FALLBACK;5|Application error/.test(r.isi)
            ? `${h}: ${r.status}`
            : "";
        },
      );
      cek("hak penuh: tidak ada halaman yang galat", admin.filter(Boolean));

      console.log("-- dokumen cabang lain");
      const nomor = [
        ...(await prisma.document.findMany({ where: { branchId: cabA }, select: { number: true } })),
        ...(await prisma.stockDocument.findMany({
          where: { branchId: cabA, type: { not: "TRANSFER" } },
          select: { number: true },
        })),
        ...(await prisma.journal.findMany({ where: { branchId: cabA }, select: { number: true } })),
        ...(await prisma.cashTransaction.findMany({ where: { branchId: cabA }, select: { number: true } })),
        ...(await prisma.payment.findMany({ where: { branchId: cabA }, select: { number: true } })),
      ].map((d) => d.number);
      const milikA = halaman.filter(
        (h) =>
          h.includes("[id]") && h.split("/[id]")[0].slice(1) in a.dokumen && !h.startsWith("/persediaan/transfer/[id]"),
      );
      cek(
        `admin cabang kedua membuka dokumen cabang utama (${milikA.length} halaman)`,
        (
          await semua(milikA, async (h) => {
            const [luar, dalam] = [await minta(isiAlamat(h), adminB), await minta(isiAlamat(h), adminA)];
            const [bocor, terlihat] = [luar, dalam].map((r) => nomor.find((n) => r.isi.includes(n)));
            if (luar.tujuan === "buka" || bocor) return `${h}: ${luar.tujuan} ${bocor ?? ""}`;
            // pembanding: dokumen yang sama harus terlihat oleh cabangnya sendiri (yang terposting tidak bisa diubah)
            return terlihat || h.endsWith("/ubah") ? "" : `${h}: cabang sendiri mendapat ${dalam.tujuan}`;
          })
        ).filter(Boolean),
      );
      const daftar = halaman.filter((h) => !h.includes("[") && !TERBUKA.includes(h));
      cek(
        "daftar di cabang kedua tidak memuat nomor dokumen cabang utama",
        (
          await semua(daftar, async (h) => {
            const r = await minta(h, adminB);
            const bocor = nomor.find((n) => r.isi.includes(n));
            return bocor ? `${h}: ${bocor}` : "";
          })
        ).filter(Boolean),
      );

      console.log(`-- ${api.length} route API`);
      const metode = (h: string) =>
        [
          ...readFileSync(`src/app${h}/route.ts`, "utf8").matchAll(
            /export async function (GET|POST|PUT|DELETE|PATCH)/g,
          ),
        ].map((m) => m[1]);
      const panggil = api.flatMap((h) => metode(h).map((m) => ({ h, m })));
      const GAMBAR = ["/api/tampilan/background", "/api/perusahaan/logo", "/item/[id]/foto/file"];
      for (const [nama, cookie] of [
        ["tanpa login", null],
        ["tanpa hak", tanpaHak],
      ] as const)
        cek(
          `${nama}: semua API menolak`,
          (
            await semua(
              panggil.filter(({ h }) => cookie === null || !GAMBAR.includes(h)),
              async ({ h, m }) => {
                const body = m === "GET" ? undefined : "{}";
                const r = await minta(`${isiAlamat(h)}?q=a`, cookie, {
                  method: m,
                  body,
                  headers: body ? { "content-type": "application/json" } : {},
                });
                return [401, 403].includes(r.status) ? "" : `${m} ${h}: ${r.status} ${r.isi.slice(0, 80)}`;
              },
            )
          ).filter(Boolean),
        );
    }

    // aksi server dipanggil langsung, seperti penyerang yang tidak memakai layarnya; database tidak boleh berubah
    type Manifest = {
      node: Record<string, { workers: Record<string, unknown>; exportedName?: string; filename?: string }>;
    };
    const manifest = JSON.parse(
      readFileSync(path.join(".next", "server", "server-reference-manifest.json"), "utf8"),
    ) as Manifest;
    const aksi = Object.entries(manifest.node).map(([id, v]) => ({
      id,
      nama: v.exportedName ?? id.slice(0, 8),
      alamat: isiAlamat(
        Object.keys(v.workers)[0]
          .replace(/^app/, "")
          .replace(/\/page$/, "") || "/",
      ),
    }));
    const sidik = async () => {
      const c = new Client({ connectionString: url });
      await c.connect();
      const tabel = await c.query<{ t: string }>(
        `SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'Session' ORDER BY 1`,
      );
      const isi: Record<string, string> = {};
      for (const { t } of tabel.rows)
        isi[t] = (
          await c.query<{ h: string }>(
            `SELECT md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) h FROM "${t}" x`,
          )
        ).rows[0].h;
      await c.end();
      return isi;
    };
    const beda = (x: Record<string, string>, y: Record<string, string>) => Object.keys(x).filter((t) => x[t] !== y[t]);
    const tembak = async (x: (typeof aksi)[number], cookie: string | null, intent: string) => {
      const isian: Record<string, string> = {
        id: "1",
        intent,
        name: "Diretas",
        username: "diretas",
        code: "RETAS",
        reason: "uji akses",
        confirm: "on",
        remove: intent === "delete" ? "on" : "",
        password: "salah-semua",
        note: "uji akses",
        type: "ITEM_IN",
        side: "hutang",
        appName: "Diretas",
        amount: "1",
        points: "1",
        customerId: "1",
      };
      const f = new FormData(); // susunan kiriman aksi server milik React: argumen di "0", isi formulir berawalan "_1_"
      for (const [k, v] of Object.entries(isian)) if (v) f.append(`_1_${k}`, v);
      f.append("0", JSON.stringify([{ ...isian, id: 1 }, "$K1"]));
      return minta(x.alamat, cookie, {
        method: "POST",
        body: f,
        headers: { "next-action": x.id, origin: URL_DASAR, accept: "text/x-component" },
      });
    };
    console.log(`-- ${aksi.length} aksi server`);
    const diuji = aksi.filter((x) => x.nama !== "logout");
    for (const [nama, cookie] of [
      ["tanpa login", null],
      ["tanpa hak", tanpaHak],
    ] as const) {
      const sebelum = await sidik();
      const aneh: string[] = [];
      for (const intent of ["save", "toggle", "delete"])
        for (const x of diuji) {
          const r = await tembak(x, cookie, intent);
          // selectBranch hanya menerima formulir, bukan dua argumen seperti yang dikirim di sini
          if (r.status >= 500 && x.nama !== "selectBranch") aneh.push(`${x.nama} (${x.alamat}): ${r.status}`);
          if (r.status === 404) aneh.push(`${x.nama}: aksi tidak sampai (404)`);
        }
      cek(`${nama}: aksi server tidak mengubah apa pun`, beda(sebelum, await sidik()));
      cek(`${nama}: aksi server tidak galat`, [...new Set(aneh)]);
    }
    console.log("-- item baru dan duplikasi lewat aksi server");
    {
      const id = Object.entries(manifest.node).find(
        ([, v]) => v.exportedName === "submit" && Object.keys(v.workers).some((w) => w === "app/item/baru/page"),
      )![0];
      const asal = await prisma.item.findUniqueOrThrow({
        where: { code: "CTH012" },
        include: { units: true, components: true },
      });
      const simpan = async (isian: Record<string, string>, cookie = adminA) => {
        const f = new FormData();
        for (const [k, v] of Object.entries({ intent: "save", name: "Uji HTTP", type: "GOODS", ...isian }))
          f.append(`_1_${k}`, v);
        f.append("0", JSON.stringify([{ ok: true, message: "" }, "$K1"]));
        return minta("/item/baru", cookie, {
          method: "POST",
          body: f,
          headers: { "next-action": id, origin: URL_DASAR, accept: "text/x-component" },
        });
      };
      const salah: string[] = [];
      const unitId = String(asal.units[0].unitId);
      await simpan({ code: "UJIH1", unitId, barcode: "UJIHB1", price: "7500", taxKind: "B", taxCode: "010000" });
      const baru = await prisma.item.findUnique({
        where: { code: "UJIH1" },
        include: { units: { include: { prices: true } } },
      });
      if (baru?.units[0].barcode !== "UJIHB1" || Number(baru.units[0].prices[0]?.price) !== 7500)
        salah.push("item baru: barcode atau harga tidak tersimpan");
      if (baru?.taxKind !== "B" || baru.taxCode !== "010000") salah.push("item baru: data pajak tidak tersimpan");
      await simpan({ code: "UJIH2", copyFrom: String(asal.id), type: asal.type });
      const salinan = await prisma.item.findUnique({
        where: { code: "UJIH2" },
        include: { units: true, components: true },
      });
      if (salinan?.units.length !== asal.units.length || salinan.components.length !== asal.components.length)
        salah.push("salinan: satuan atau komponen tidak ikut");
      for (const [isian, pesan] of [
        [{ code: "UJIH3", unitId, barcode: "UJIHB1" }, "sudah dipakai item UJIH1"],
        [{ code: "UJIH3", unitId, taxKind: "C" }, "Opsi barang/jasa tidak valid"],
        [{ code: "UJIH3", copyFrom: "99999999" }, "tidak ditemukan"],
      ] as const) {
        const r = await simpan(isian);
        if (!r.isi.includes(pesan)) salah.push(`penolakan tidak muncul: ${pesan}`);
      }
      await simpan({ code: "UJIH3", unitId }, perMenu.get("supplier")!);
      if (await prisma.item.count({ where: { code: "UJIH3" } })) salah.push("UJIH3 seharusnya tidak tersimpan");
      cek("simpan item baru dan salinan", salah);

      const tampil: [string, RegExp, RegExp | null][] = [
        [`/item/baru?dari=${asal.id}`, /Menyalin item/, null],
        ["/item/baru?dari=99999999", /NEXT_HTTP_ERROR_FALLBACK;404|tidak ditemukan/i, /Menyalin item/],
        ["/item?q=UJIH&urut=kode&arah=turun", /UJIH2[\s\S]*UJIH1/, null],
        [`/item?q=UJIH&tipe=${asal.type}`, /UJIH2/, asal.type === "GOODS" ? null : /UJIH1/],
        [`/item?gudang=${a.gudang.A}&tipe=GOODS&urut=merek`, /Stok/, null],
        ["/item?tipe=ngawur&urut=constructor&gudang=x&arah=y", /Urut (<!-- -->)?nama/, null],
      ];
      const aneh: string[] = [];
      for (const [alamat, ada, tidak] of tampil) {
        const r = await minta(alamat, adminA);
        if (r.status >= 500 || !ada.test(r.isi) || tidak?.test(r.isi)) aneh.push(`${alamat}: ${r.status}`);
      }
      cek("halaman duplikasi dan saringan daftar item", aneh);
    }
    console.log("-- harga massal dan saldo awal dari daftar");
    {
      const id = Object.entries(manifest.node).find(
        ([, v]) =>
          v.exportedName === "submit" && Object.keys(v.workers).some((w) => w === "app/item/harga-massal/page"),
      )![0];
      const unit = await prisma.itemUnit.findFirstOrThrow({
        where: { item: { code: "UJIH1" } },
        include: { prices: true },
      });
      const kunci = `${unit.id}:1:1`;
      const simpan = (lama: string, harga: string, cookie = adminA) => {
        const f = new FormData();
        f.append(`_1_o:${kunci}`, lama);
        f.append(`_1_p:${kunci}`, harga);
        f.append("0", JSON.stringify([{ ok: true, message: "" }, "$K1"]));
        return minta("/item/harga-massal", cookie, {
          method: "POST",
          body: f,
          headers: { "next-action": id, origin: URL_DASAR, accept: "text/x-component" },
        });
      };
      const harga = async () =>
        Number((await prisma.itemPrice.findFirstOrThrow({ where: { itemUnitId: unit.id } })).price);
      const salah: string[] = [];
      await simpan("7500.00", "8000", perMenu.get("supplier")!);
      if ((await harga()) !== 7500) salah.push("pengguna tanpa hak item bisa mengubah harga");
      if (!(await simpan("7500.00", "8000")).isi.includes("1 harga disimpan")) salah.push("pesan simpan tidak muncul");
      if ((await harga()) !== 8000) salah.push("harga tidak tersimpan");
      if (!(await simpan("7500.00", "9000")).isi.includes("sudah diubah orang lain"))
        salah.push("harga lama tidak ditolak");
      if ((await harga()) !== 8000) salah.push("harga lama menimpa");
      cek("simpan harga massal", salah);

      const pelanggan = await prisma.customer.findFirstOrThrow({ where: { active: true } });
      const supplier = await prisma.supplier.findFirstOrThrow({ where: { active: true } });
      const aneh: string[] = [];
      for (const [alamat, ada] of [
        ["/item/harga-massal?q=UJIH1", `p:${kunci}`],
        [`/saldo-awal/piutang/baru?pihak=${pelanggan.id}`, pelanggan.name],
        [`/saldo-awal/hutang/baru?pihak=${supplier.id}`, supplier.name],
        ["/saldo-awal/hutang/baru?pihak=99999999999", "Pilih supplier"],
        ["/pelanggan", "Isi saldo awal piutang"],
        ["/supplier", "Isi saldo awal hutang"],
      ]) {
        const r = await minta(alamat, adminA);
        if (r.status >= 500 || !r.isi.includes(ada)) aneh.push(`${alamat}: ${r.status}, tanpa "${ada}"`);
      }
      const ekspor = await fetch(`${URL_DASAR}/api/item/harga?q=UJIH1`, { headers: { cookie: `session=${adminA}` } });
      if (
        !ekspor.ok ||
        !Buffer.from(await ekspor.arrayBuffer())
          .subarray(0, 2)
          .equals(Buffer.from("PK"))
      )
        aneh.push(`ekspor Excel: ${ekspor.status}`);
      cek("halaman harga massal, ekspor, dan saldo awal", aneh);
    }
    console.log("-- isian baru pelanggan, gudang, pengaturan umum, dan cabang");
    {
      const kirim = (halaman: string, isian: Record<string, string>, nama = "submit") => {
        const id = Object.entries(manifest.node).find(
          ([, v]) => v.exportedName === nama && Object.keys(v.workers).some((w) => w === `app${halaman}/page`),
        )![0];
        const f = new FormData();
        for (const [k, v] of Object.entries({ intent: "save", ...isian })) f.append(`_1_${k}`, v);
        f.append("0", JSON.stringify([{ ok: true, message: "" }, "$K1"]));
        return minta(halaman, adminA, {
          method: "POST",
          body: f,
          headers: { "next-action": id, origin: URL_DASAR, accept: "text/x-component" },
        });
      };
      const salah: string[] = [];
      const sales = await prisma.salesperson.findFirstOrThrow({ where: { active: true } });
      const plg = { code: "UJIHP", name: "Pelanggan HTTP" };
      const r1 = await kirim("/pelanggan/tambah", { ...plg, maxDebtDays: "-1" });
      if (!r1.isi.includes("Limit hari piutang 0 sampai")) salah.push("limit hari minus tidak ditolak");
      await kirim("/pelanggan/tambah", { ...plg, maxDebtDays: "30", coordinatorId: String(sales.id) });
      const p = await prisma.customer.findUnique({ where: { code: "UJIHP" } });
      if (p?.maxDebtDays !== 30 || p.coordinatorId !== sales.id) salah.push("pelanggan: isian baru tidak tersimpan");
      await kirim("/gudang/tambah", { code: "UJIHG", name: "Gudang HTTP", fax: "021-1" });
      if ((await prisma.warehouse.findUnique({ where: { code: "UJIHG" } }))?.fax !== "021-1")
        salah.push("gudang: fax tidak tersimpan");
      // isian lengkap seperti formulir sungguhan, termasuk pajak bawaan pembelian dan penjualan
      const umum = {
        appName: "Uji",
        pageSize: "20",
        dueDaysPurchase: "45",
        stockCheck: "BLOCK",
        remindDays: "3",
        purchaseTaxMode: "NONE",
        purchaseTaxRate: "11",
        salesTaxMode: "POS",
        salesTaxRate: "11",
      };
      const r2 = await kirim("/pengaturan/umum", { ...umum, dueDaysSale: "9999" }, "saveGeneral");
      if (!r2.isi.includes("Jatuh tempo bawaan 0 sampai")) salah.push("jatuh tempo 9999 tidak ditolak");
      await kirim("/pengaturan/umum", { ...umum, dueDaysSale: "21" }, "saveGeneral");
      const isi = (await prisma.setting.findUnique({ where: { key: "umum" } }))?.value as Record<string, unknown>;
      if (isi?.dueDaysPurchase !== 45 || isi.dueDaysSale !== 21) salah.push("jatuh tempo bawaan tidak tersimpan");
      if (isi?.stockCheck !== "BLOCK" || isi.remindDays !== 3) salah.push("cek stok dan pengingat tidak tersimpan");
      await kirim("/pengaturan/umum", { ...umum, dueDaysSale: "0", stockCheck: "NGAWUR" }, "saveGeneral");
      const tetap = (await prisma.setting.findUnique({ where: { key: "umum" } }))?.value as Record<string, unknown>;
      if (tetap?.stockCheck !== "BLOCK" || tetap.dueDaysSale !== 21) salah.push("cek stok yang tidak dikenal diterima");
      const tampil = {
        tampilan: "1",
        itemRows: "UNIT",
        customerBy: "CODE",
        opnameModel: "SCAN",
        returnPaper: "RECEIPT",
      };
      const lihat = { ...umum, ...tampil, companySource: "COMPANY", searchLimit: "50", roundMode: "0" };
      await kirim("/pengaturan/umum", { ...lihat, dueDaysSale: "21", itemRows: "NGAWUR" }, "saveGeneral");
      await kirim("/pengaturan/umum", { ...lihat, dueDaysSale: "21" }, "saveGeneral");
      await kirim("/pengaturan/umum", { ...umum, dueDaysSale: "21" }, "saveGeneral"); // formulir lama tidak menghapusnya
      const setelan = (await prisma.setting.findUnique({ where: { key: "umum" } }))?.value as Record<string, unknown>;
      if (setelan?.itemRows !== "UNIT" || setelan.searchLimit !== 50 || setelan.showImage !== false)
        salah.push("tampilan transaksi tidak tersimpan");
      const cabang = { name: "Cabang HTTP", timezone: "Asia/Jakarta", warehouseName: "Gudang" };
      await kirim("/cabang/tambah", {
        ...cabang,
        code: "UJIHC",
        warehouseCode: "UJIHCG",
        copyFrom: "99999999",
      });
      if (await prisma.branch.findUnique({ where: { code: "UJIHC" } })) salah.push("cabang asal ngawur diterima");
      await prisma.userBranch.create({
        data: {
          userId: (await prisma.user.findUniqueOrThrow({ where: { username: "uji-admin-a" } })).id,
          branchId: cabB,
        },
      });
      await kirim("/cabang/tambah", { ...cabang, code: "UJIHC", warehouseCode: "UJIHCG", copyFrom: String(cabB) });
      const peta = async (branchId: number) =>
        JSON.stringify(
          await prisma.accountMapping.findMany({
            where: { branchId },
            orderBy: { key: "asc" },
            select: { key: true, accountId: true },
          }),
        );
      const baru = await prisma.branch.findUnique({ where: { code: "UJIHC" } });
      if (!baru || (await peta(baru.id)) !== (await peta(cabB)))
        salah.push("cabang: setting akuntansi asal tidak tersalin");
      // tipe potongan, item tanpa poin, aturan poin, sandi, dan tautan kartu stok
      const r3 = await kirim("/pelanggan/tambah", { code: "UJIHQ", name: "Tipe", discountType: "constructor" });
      if (!r3.isi.includes("Tipe potongan tidak dikenal")) salah.push("tipe potongan ngawur tidak ditolak");
      await kirim("/pelanggan/tambah", { code: "UJIHQ", name: "Tipe", discountType: "GROUP_INVOICE" });
      if ((await prisma.customer.findUnique({ where: { code: "UJIHQ" } }))?.discountType !== "GROUP_INVOICE")
        salah.push("tipe potongan tidak tersimpan");
      const satuan = await prisma.unit.findFirstOrThrow({ where: { active: true } });
      await kirim("/item/baru", {
        code: "UJIHN",
        name: "Tanpa poin",
        type: "GOODS",
        unitId: String(satuan.id),
        noPoints: "on",
      });
      if (!(await prisma.item.findUnique({ where: { code: "UJIHN" } }))?.noPoints) salah.push("item tanpa poin");
      const poin = { active: "on", earnPer: "10000", payValue: "100" };
      await kirim("/poin/aturan", { ...poin, validDays: "15", redeemTo: "2030-01-31" }, "simpanAturan");
      const aturan = (await prisma.setting.findUnique({ where: { key: "poin" } }))?.value as Record<string, unknown>;
      if (aturan?.validDays !== 15 || aturan.redeemTo !== "2030-01-31") salah.push("aturan poin tidak tersimpan");
      await kirim("/poin/aturan", poin, "simpanAturan");
      const huruf = (teks: string) => Object.fromEntries([...teks].map((h, i) => [`angka${i}`, h]));
      if (!(await kirim("/sandi", huruf("KMNPQRSTUK"), "simpanSandi")).isi.includes("dipakai dua kali"))
        salah.push("sandi kembar tidak ditolak");
      await kirim("/sandi", huruf("kmnpqrstuv"), "simpanSandi");
      if (!(await minta("/sandi", adminA)).isi.includes("MNRKK")) salah.push("contoh sandi tidak tampil");
      const gerak = await prisma.stockMovement.findFirstOrThrow({
        where: { refType: "PURCHASE", warehouse: { branchId: cabA } },
        include: { item: true },
      });
      const dokumen = await prisma.document.findUniqueOrThrow({ where: { number: gerak.refNo! } });
      const kartu = (cookie: string) =>
        minta(`/kartu-stok?item=${gerak.item.code}&from=2020-01-01&to=2030-01-01`, cookie);
      const tautan = `/pembelian/faktur/${dokumen.id}`;
      if (!(await kartu(adminA)).isi.includes(tautan)) salah.push("kartu stok tidak menautkan transaksinya");
      if ((await kartu(perMenu.get("item")!)).isi.includes(tautan)) salah.push("tautan tampil tanpa hak pembelian");
      const komisi = async (isian: Record<string, string>) => {
        const r = await kirim("/sales/tambah", { code: "UJIHS", name: "Sales HTTP", ...isian });
        const s = await prisma.salesperson.findUnique({ where: { code: "UJIHS" } });
        if (s) await prisma.salesperson.delete({ where: { id: s.id } });
        return s
          ? `${s.commissionSystem} ${s.commissionByAmount} ${s.commissionRate} ${s.commissionAmount}`
          : (r.isi.match(/Sistem komisi tidak dikenal|Isi komisi \w+/)?.[0] ?? "ditolak");
      };
      for (const [isian, harus] of [
        [
          { commissionSystem: "SALE_PRICE", commissionKind: "nominal", commissionAmount: "500", commissionRate: "9" },
          "SALE_PRICE true 0 500",
        ],
        [
          { commissionSystem: "INVOICE_TOTAL", commissionKind: "persen", commissionRate: "2.5" },
          "INVOICE_TOTAL false 2.5 0",
        ],
        [{ commissionSystem: "ITEM", commissionKind: "persen", commissionRate: "5" }, "ITEM false 0 0"],
        [{ commissionSystem: "INVOICE_TOTAL", commissionKind: "nominal", commissionRate: "5" }, "Isi komisi nominal"],
        [{ commissionSystem: "constructor" }, "Sistem komisi tidak dikenal"],
      ] as [Record<string, string>, string][]) {
        const ada = await komisi(isian);
        if (ada !== harus) salah.push(`sales: ${ada}, seharusnya ${harus}`);
      }
      cek("isian baru tersimpan dan yang salah ditolak", salah);
    }
    console.log("-- isi promo lewat aksi server");
    {
      const id = Object.entries(manifest.node).find(
        ([, v]) =>
          v.exportedName === "submit" && Object.keys(v.workers).some((w) => w.includes("promo/[id]/item/baru")),
      )![0];
      const promo = await prisma.promo.create({
        data: { name: "Uji isi", startDate: new Date("2026-01-01"), endDate: new Date("2026-12-31") },
      });
      const jenis = await prisma.category.create({ data: { name: "Uji jenis promo" } });
      const merek = await prisma.brand.create({ data: { name: "Uji merek promo" } });
      const item = await prisma.item.findFirstOrThrow({
        where: { active: true, units: { some: { prices: { some: {} } } } },
      });
      await prisma.item.update({ where: { id: item.id }, data: { categoryId: jenis.id } });
      const daftar = `/promo/${promo.id}/item`;
      const simpan = async (isian: Record<string, string>, cookie = adminA) => {
        const f = new FormData();
        for (const [k, v] of Object.entries({ intent: "save", promoId: String(promo.id), ...isian }))
          f.append(`_1_${k}`, v);
        f.append("0", JSON.stringify([{ ok: true, message: "" }, "$K1"]));
        return minta(`${daftar}/baru`, cookie, {
          method: "POST",
          body: f,
          headers: { "next-action": id, origin: URL_DASAR, accept: "text/x-component" },
        });
      };
      const baris = () => prisma.promoItem.findMany({ where: { promoId: promo.id }, orderBy: { id: "asc" } });
      const persen = { kind: "persen", discount: "10+5" };
      const coba: [string, Record<string, string>, string | null][] = [
        ["item, persen", { target: "item", itemCode: item.code, ...persen }, null],
        [
          "jenis, nominal",
          { target: "jenis", categoryId: String(jenis.id), kind: "nominal", amount: "999999999" },
          null,
        ],
        ["merek, nominal", { target: "merek", brandId: String(merek.id), kind: "nominal", amount: "1500.50" }, null],
        ["jenis yang sama lagi", { target: "jenis", categoryId: String(jenis.id), ...persen }, "sudah ada"],
        ["jenis tidak ada", { target: "jenis", categoryId: "99999999", ...persen }, "Pilih jenis"],
        ["merek kosong", { target: "merek", ...persen }, "Pilih merek"],
        ["sasaran palsu", { target: "semua", ...persen }, "Sasaran promo tidak dikenal"],
        ["nominal nol", { target: "item", itemCode: item.code, kind: "nominal", amount: "0" }, "lebih dari 0"],
        ["nominal minus", { target: "item", itemCode: item.code, kind: "nominal", amount: "-5" }, "lebih dari 0"],
        [
          "nominal bertitik ribuan",
          { target: "item", itemCode: item.code, kind: "nominal", amount: "1.500" },
          "titik ribuan",
        ],
        ["persen salah", { target: "item", itemCode: item.code, kind: "persen", discount: "abc" }, ""],
      ];
      const salah: string[] = [];
      for (const [nama, isian, pesan] of coba) {
        const awal = (await baris()).length;
        const r = await simpan(isian);
        const tambah = (await baris()).length - awal;
        if (
          pesan === null
            ? tambah !== 1 || r.tujuan !== daftar
            : tambah !== 0 || r.status >= 500 || !r.isi.includes(pesan)
        )
          salah.push(`${nama}: ${r.status} ${r.tujuan} +${tambah} ${r.isi.slice(0, 200)}`);
      }
      const isi = (await baris()).map(
        (b) =>
          `${b.itemId ? "item" : b.categoryId ? "jenis" : b.brandId ? "merek" : "?"} ${b.discount} ${b.discountAmount}`,
      );
      if (isi.join() !== "item 10+5 null,jenis null 999999999,merek null 1500.5")
        salah.push(`tersimpan: ${isi.join()}`);
      const layar = (await minta(daftar, adminA)).isi.replace(/<!-- -->/g, "");
      for (const teks of ["Uji jenis promo", "Uji merek promo", "1.500,5", "harga barisnya menjadi 0"])
        if (!layar.includes(teks)) salah.push(`layar tidak memuat "${teks}"`);
      cek("baris promo per item, jenis, dan merek tersimpan; isian salah ditolak", salah);
    }
    // pembanding: cara memanggil yang sama dengan hak penuh memang mengubah data, jadi penolakan di atas bukan kebetulan
    const sebelum = await sidik();
    for (const x of diuji.filter((y) => !/Database|Restore|Backup|changePassword|selectBranch/.test(y.nama)))
      await tembak(x, adminA, "toggle");
    const berubah = beda(sebelum, await sidik());
    cek(
      `hak penuh: panggilan yang sama mengubah data (${berubah.join(", ")})`,
      berubah.length >= 5 ? [] : ["terlalu sedikit"],
    );

    console.log("-- header");
    const kepala = async (alamat: string, cookie: string) =>
      (await fetch(URL_DASAR + alamat, { headers: { cookie: `session=${cookie}` }, redirect: "manual" })).headers;
    const h = await kepala("/login", adminA);
    cek(
      "header keamanan ada",
      ["x-frame-options", "x-content-type-options", "referrer-policy", "strict-transport-security"].filter(
        (k) => !h.get(k),
      ),
    );
    cek(
      "struk masih bisa dicetak lewat iframe sendiri",
      h.get("x-frame-options") === "SAMEORIGIN" ? [] : ["bukan SAMEORIGIN"],
    );
    cek("versi server tidak disebutkan", h.get("x-powered-by") ? [h.get("x-powered-by")!] : []);
    const g = await kepala(`/item/${(await prisma.itemImage.findFirstOrThrow()).itemId}/foto/file`, adminA);
    cek("gambar tetap terkurung", g.get("content-security-policy")?.includes("sandbox") ? [] : ["tanpa CSP"]);
  } finally {
    server.kill();
    await prisma.$disconnect();
    await buang(DB);
    if (galat.trim()) console.log(`Catatan server:\n${galat.trim().split("\n").slice(0, 20).join("\n")}`);
  }
}
/** Satu laporan dari tiap kelompok. */
const laporanDari = (kelompok: string) =>
  ({
    master: "barang",
    pembelian: "pembelian",
    penjualan: "penjualan",
    "hutang-piutang": "hutang-beredar",
    persediaan: "mutasi-stok",
    akuntansi: "jurnal",
  })[kelompok]!;

main()
  .catch((e) => {
    console.error(e);
    gagal++;
  })
  .finally(() => {
    console.log(gagal ? `GAGAL: ${gagal} pemeriksaan` : "Semua lulus.");
    process.exitCode = gagal ? 1 : 0;
  });
