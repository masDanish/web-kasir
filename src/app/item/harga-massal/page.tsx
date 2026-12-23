import Link from "next/link";
import { Suspense } from "react";
import { FileDown, FileUp } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { EmptyRow, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Skeleton } from "@/components/skeleton";
import { MODE_LABEL, MODES } from "@/lib/catalog/item-price";
import { loadSheet, readSheetFilter, sheetParams, sheetRows, sheetWhere } from "@/lib/catalog/price-sheet";
import { can, requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { jumlah, rp } from "@/lib/core/format";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; jenis?: Raw; merek?: Raw; rak?: Raw; mode?: Raw }>;
const PATH = "/item/harga-massal";

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user } = await requirePermission("item.view");
  const hideCost = limitedBy(user.role, "pokokitem");
  const canUpdate = can(user.role.permissions, "item.update");
  const sp = await searchParams;
  const filter = readSheetFilter(sp);
  const params = sheetParams(filter);

  const total = await prisma.item.count({ where: sheetWhere(filter) });
  const info = await pageInfo(total, readParams(sp).page);
  const [items, categories, brands] = await Promise.all([
    loadSheet(prisma, filter, info.skip, info.take),
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const query = new URLSearchParams(params).toString();

  const table = (
    <div className="ipos-table-wrap ipos-table-scroll">
      <table className="ipos-table" aria-label="Harga jual item">
        <thead>
          <tr>
            <th>Item</th>
            <th>Satuan</th>
            <th>Berlaku untuk</th>
            {!hideCost && <th className="num">Harga pokok</th>}
            <th className="num">Harga jual (Rp)</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && (
            <EmptyRow span={5} filtered={query !== ""}>
              Tidak ada item yang cocok.
            </EmptyRow>
          )}
          {items.flatMap((item) =>
            sheetRows(item).map((r, i) => {
              const value = r.price?.toFixed(2) ?? "";
              return (
                <tr key={r.key}>
                  <td>
                    {i === 0 && (
                      <>
                        <Link href={`/item/${item.id}/harga`} className="ipos-link">
                          {item.name}
                        </Link>
                        <small className="ipos-muted block">{item.code}</small>
                      </>
                    )}
                  </td>
                  <td>
                    {r.unit}
                    {!r.conversion.eq(1) && <small className="ipos-muted block">isi {jumlah(r.conversion)}</small>}
                  </td>
                  <td>
                    {item.priceMode === "BY_LEVEL"
                      ? `Level ${r.level}`
                      : item.priceMode === "BY_QUANTITY"
                        ? `Mulai ${jumlah(r.minQty)}`
                        : "Semua"}
                  </td>
                  {!hideCost && <td className="num">{rp(r.cost)}</td>}
                  <td className="num">
                    {canUpdate ? (
                      <>
                        <input type="hidden" name={`o:${r.key}`} value={value} />
                        <input
                          key={value}
                          name={`p:${r.key}`}
                          type="number"
                          step="0.01"
                          min={0}
                          defaultValue={value}
                          placeholder="belum ada"
                          className="ipos-input w-36 text-right"
                          aria-label={`Harga ${item.code} ${r.unit} level ${r.level} mulai ${jumlah(r.minQty)}`}
                        />
                      </>
                    ) : r.price ? (
                      rp(r.price)
                    ) : (
                      "belum ada"
                    )}
                  </td>
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={filter.q}
          placeholder="Kode, nama, atau barcode"
          label="Cari item"
          action={PATH}
          resetHref={query ? PATH : undefined}
        >
          <select
            key={`j${filter.categoryId}`}
            name="jenis"
            defaultValue={filter.categoryId ?? ""}
            className="ipos-input"
            aria-label="Jenis"
          >
            <option value="">Semua jenis</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            key={`m${filter.brandId}`}
            name="merek"
            defaultValue={filter.brandId ?? ""}
            className="ipos-input"
            aria-label="Merek"
          >
            <option value="">Semua merek</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            key={`h${filter.mode}`}
            name="mode"
            defaultValue={filter.mode ?? ""}
            className="ipos-input"
            aria-label="Tipe harga jual"
          >
            <option value="">Semua tipe harga</option>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </select>
          <input
            key={`r${filter.rack}`}
            name="rak"
            defaultValue={filter.rack ?? ""}
            maxLength={30}
            placeholder="Rak"
            aria-label="Rak"
            className="w-24"
            style={{ minWidth: 0 }}
          />
        </SearchForm>
        <div className="ipos-table-toolbar-end">
          <a href={`/api/item/harga${query ? `?${query}` : ""}`} className="ipos-btn">
            <FileDown size={14} /> Ekspor Excel
          </a>
          {can(user.role.permissions, "import.view") && (
            <Link href="/import" className="ipos-btn">
              <FileUp size={14} /> Import Excel
            </Link>
          )}
        </div>
      </div>
      <p className="ipos-muted text-sm">
        Satuan yang harganya mengikuti satuan dasar tidak ditampilkan. Simpan dulu sebelum pindah halaman. Hasil ekspor
        bisa diubah lalu diimpor lagi dengan pilihan &quot;Perbarui yang kodenya sudah ada&quot;.
      </p>
      {canUpdate && items.length > 0 ? (
        <ActionForm key={`${query}-${info.current}`} action={submit} label="Simpan harga" sticky>
          {table}
        </ActionForm>
      ) : (
        table
      )}
      <Pager
        current={info.current}
        pages={info.pages}
        total={total}
        link={(p) => `${PATH}?${new URLSearchParams({ ...params, ...(p > 1 && { page: String(p) }) })}`}
      />
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active={PATH} title="Daftar Harga Jual" description="Lihat dan ubah harga jual banyak item sekaligus.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
