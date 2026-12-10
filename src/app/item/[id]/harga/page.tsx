import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/auth";
import { baseUnitOf } from "@/lib/item";
import { loadItemPrices, MODE_LABEL, MODES } from "@/lib/item-price";
import { scalePrices } from "@/lib/pricing";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type P = Promise<{ id: string }>;

async function Isi({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  const { user } = await requirePermission("item.view");
  const canUpdate = can(user.role.permissions, "item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadItemPrices(n) : null;
  if (!item) notFound();
  const saved = (await searchParams).saved === "1";
  const mode = item.priceMode;
  const base = baseUnitOf(item.units);
  const baseRows = base?.prices ?? [];
  const fmt = (v: { toString(): string }) => String(Number(v.toString()));

  return (
    <div className="flex flex-col gap-4">
      {saved && <p role="status" className="ipos-success">Harga tersimpan.</p>}

      <section className="ipos-card">
        <div className="ipos-card-title">Mode harga jual · {item.code} {item.name}</div>
        <div className="ipos-card-body">
          {canUpdate ? (
            <ActionForm action={submit} label="Simpan mode">
              <div key={mode} className="ipos-form-grid max-w-3xl">
                <input type="hidden" name="intent" value="mode" />
                <input type="hidden" name="itemId" value={item.id} />
                <label className="ipos-field">Mode
                  <select name="priceMode" defaultValue={mode}>
                    {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                  </select>
                </label>
              </div>
            </ActionForm>
          ) : (
            <p>{MODE_LABEL[mode]}</p>
          )}
          <p className="ipos-muted mt-3 text-xs">
            {mode === "SINGLE" && "Satu harga untuk satuan dasar. Satuan lain otomatis = harga dasar × konversi."}
            {mode === "BY_QUANTITY" && "Harga berubah menurut jumlah beli: dipakai tingkat dengan 'mulai dari jumlah' terbesar yang tidak melebihi jumlah beli. Buat satu tingkat mulai 1."}
            {mode === "BY_LEVEL" && "Harga berbeda per level pelanggan (level diatur di Grup Pelanggan). Level yang kosong memakai level 1."}
            {mode === "BY_UNIT" && "Setiap satuan punya harga sendiri."}
          </p>
        </div>
      </section>

      {item.units.map((u) => {
        const isBase = base?.id === u.id;
        const derived = mode === "SINGLE" && !isBase;
        const rows = derived ? scalePrices(baseRows.map((p) => ({ level: p.level, minQty: p.minQty, price: p.price })), u.conversion) : u.prices;
        const warn =
          !derived && u.prices.length === 0
            ? "Belum ada harga."
            : !derived && mode === "BY_QUANTITY" && !u.prices.some((p) => p.level === 1 && Number(p.minQty.toString()) === 1)
              ? "Belum ada tingkat mulai jumlah 1."
              : !derived && mode === "BY_LEVEL" && !u.prices.some((p) => p.level === 1)
                ? "Belum ada harga level 1 (dipakai bila level pelanggan kosong)."
                : null;
        return (
          <section className="ipos-card" key={u.id}>
            <div className="ipos-card-title">
              {u.unit.name}{isBase ? " (dasar)" : ` · 1 = ${fmt(u.conversion)} ${base?.unit.name ?? ""}`}
            </div>
            {warn && <p className="ipos-error m-3">{warn}</p>}
            <div className="ipos-table-wrap">
              <table className="ipos-table">
                <thead>
                  <tr>
                    {mode === "BY_LEVEL" && <th>LEVEL</th>}
                    {mode === "BY_QUANTITY" && <th>MULAI JUMLAH</th>}
                    <th className="num">HARGA JUAL</th>
                    {!derived && <th className="num">MARKUP %</th>}
                    <th>AKSI</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={5} className="ipos-muted">{derived ? "Isi harga satuan dasar dulu." : "Belum ada harga."}</td></tr>
                  ) : rows.map((p, i) => {
                    const real = !derived ? u.prices[i] : null;
                    return (
                      <tr key={real?.id ?? i}>
                        {mode === "BY_LEVEL" && <td>{p.level}</td>}
                        {mode === "BY_QUANTITY" && <td>{fmt(p.minQty)}</td>}
                        <td className="num">{Number(p.price.toString()).toFixed(2)}{derived && <span className="ipos-muted"> (otomatis)</span>}</td>
                        {!derived && <td className="num">{real?.markupPercent ? real.markupPercent.toString() : "-"}</td>}
                        <td>
                          {real && canUpdate && (
                            <div className="flex flex-wrap items-center gap-3">
                              <Link href={`/item/${item.id}/harga/${real.id}/ubah`} className="underline">Ubah</Link>
                              <ActionForm action={submit} label="Hapus">
                                <input type="hidden" name="intent" value="delete" />
                                <input type="hidden" name="id" value={real.id} />
                                <input type="hidden" name="itemId" value={item.id} />
                              </ActionForm>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

async function Heading({ params }: { params: P }) {
  const { user } = await requirePermission("item.view");
  const id = (await params).id;
  return (
    <div className="flex gap-2">
      <Link href="/item" className="ipos-btn">Kembali ke daftar</Link>
      {can(user.role.permissions, "item.update") && <Link href={`/item/${id}/harga/baru`} className="ipos-btn ipos-btn-primary">Tambah harga</Link>}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/item"
      title="Harga Jual Item"
      description="Satu harga, berdasarkan jumlah, level pelanggan, atau satuan."
      actions={<Suspense fallback={null}><Heading params={params} /></Suspense>}
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}