import Link from "next/link";
import { readGeneral } from "@/lib/core/app-settings";
import { EmptyRow, Fact, Info, Serials } from "@/components/list-parts";
import { rp, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { ArrowLeft, NotebookPen, Printer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { ItemImage } from "@/components/item-image";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { counterAccounts } from "@/lib/stock/stock-doc";
import { opnameDiff, serialDiff } from "@/lib/stock/stock-opname";
import { editorWarehouses, pageId } from "../../pembelian/editor-data";
import { OPNAME } from "../kinds";
import { angka, StockBadge, type Params } from "../pages";
import { SheetImport } from "../sheet-import";
import { batalOpname, hapusOpname, muatBarang } from "./actions";
import { NewOpname } from "./new-form";
import { CountSheet, SerialNotes } from "./sheet";

const D = Prisma.Decimal;
/** Selisih selalu bertanda, supaya lebih dan kurang tidak tertukar. */
const signed = (v: Prisma.Decimal, text: string) =>
  v.isZero() ? text : v.isNegative() ? <span className="ipos-danger-text">{text}</span> : `+${text}`;
const readCategories = () => prisma.category.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });

export async function OpnameNew() {
  const { branch } = await requirePermission("opname.create");
  const warehouses = await editorWarehouses(branch.id);
  if (warehouses.length === 0)
    return (
      <section className="ipos-card ipos-card-body">
        Cabang ini belum punya gudang aktif.{" "}
        <Link href="/gudang" className="ipos-link">
          Atur gudang
        </Link>
      </section>
    );
  return (
    <NewOpname
      warehouses={warehouses}
      categories={await readCategories()}
      fill={(await readGeneral()).opnameModel === "ALL" ? "semua" : "kosong"}
    />
  );
}

export async function OpnameDetail({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("opname.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const who = { select: { username: true } };
  const d = await prisma.stockDocument.findFirst({
    where: { id, type: "OPNAME", branchId: branch.id },
    include: {
      user: who,
      voidedBy: who,
      toWarehouse: { select: { name: true } },
      counterAccount: { select: { code: true, name: true } },
      lines: {
        include: {
          item: {
            select: {
              code: true,
              name: true,
              useSerial: true,
              image: { select: { updatedAt: true } },
              units: { include: { unit: true }, orderBy: [{ conversion: "asc" }, { id: "asc" }] },
            },
          },
          itemUnit: { include: { unit: true } },
        },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!d) notFound();
  const allow = (p: string) => can(user.role.permissions, p);
  const draft = d.status === "DRAFT";
  const counting = draft && allow("opname.create");
  const categories = counting ? await readCategories() : [];
  const moves = draft
    ? []
    : await prisma.stockMovement.findMany({
        where: { refType: "OPNAME", refNo: d.number },
        select: { stockLineId: true, value: true },
      });
  // barang berseri bisa punya dua mutasi: yang hilang dan yang lebih
  const values = new Map<number | null, Prisma.Decimal>();
  for (const m of moves) values.set(m.stockLineId, (values.get(m.stockLineId) ?? new D(0)).add(m.value));
  const total = moves.reduce((s, m) => s.add(m.value), new D(0));
  const journal =
    !draft && allow("jurnal.view")
      ? await prisma.journal.findFirst({
          where: { branchId: branch.id, refType: "OPNAME", refNo: d.number },
          select: { id: true },
        })
      : null;
  const lines = d.lines.map((l) => ({
    ...l,
    diff: opnameDiff(l),
    ...serialDiff(l),
    base: l.item.units.find((u) => u.conversion.eq(1))?.unit.name ?? "",
    value: values.get(l.id) ?? new D(0),
  }));
  const hidden = <input type="hidden" name="id" value={d.id} />;
  return (
    <div className="flex flex-col gap-5">
      <Link href={OPNAME.path} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar opname
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          {OPNAME.title} {d.number} <StockBadge doc={d} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            <Fact label="Gudang">{d.toWarehouse?.name}</Fact>
            <Fact label={draft ? "Dibuka" : "Waktu posting"}>{waktu(d.date, branch.timezone)}</Fact>
            <Fact label="Dibuat oleh">{d.user?.username ?? "-"}</Fact>
            {d.counterAccount && (
              <Fact label="Akun lawan">
                {d.counterAccount.code} {d.counterAccount.name}
              </Fact>
            )}
            {d.note && <Fact label="Keterangan">{d.note}</Fact>}
          </Info>
          {!counting && (
            <div className="ipos-table-wrap ipos-table-scroll">
              <table className="ipos-table" aria-label="Hasil opname">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="text-right">Jumlah fisik</th>
                    <th className="text-right">Stok sistem</th>
                    <th className="text-right">Selisih</th>
                    {!draft && <th className="text-right">Nilai selisih (Rp)</th>}
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 && <EmptyRow span={5}>Belum ada barang.</EmptyRow>}
                  {lines.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <div className="ipos-sales-item">
                          <ItemImage
                            itemId={l.itemId}
                            version={l.item.image?.updatedAt.getTime() ?? null}
                            name={l.item.name}
                            size={44}
                          />
                          <div>
                            {l.item.name}
                            <small className="ipos-muted block">{l.item.code}</small>
                            <Serials list={l.serialNos} />
                            <SerialNotes missing={l.missing} extra={l.extra} />
                          </div>
                        </div>
                      </td>
                      <td className="num">
                        {l.diff === null ? (
                          "-"
                        ) : (
                          <>
                            {angka(l.qty)} {l.itemUnit.unit.name}
                            {!l.conversion.eq(1) && (
                              <small className="ipos-muted block">
                                isi {angka(l.conversion)} {l.base}
                              </small>
                            )}
                          </>
                        )}
                      </td>
                      <td className="num">{l.systemQty === null ? "-" : `${angka(l.systemQty)} ${l.base}`}</td>
                      <td className="num">
                        {l.diff === null
                          ? "belum dihitung"
                          : l.diff.isZero()
                            ? "cocok"
                            : signed(l.diff, `${angka(l.diff)} ${l.base}`)}
                      </td>
                      {!draft && <td className="num">{signed(l.value, rp(l.value))}</td>}
                    </tr>
                  ))}
                </tbody>
                {!draft && (
                  <tfoot>
                    <tr>
                      <td colSpan={4}>
                        <b>Total nilai selisih</b>
                      </td>
                      <td className="num">
                        <b>{signed(total, rp(total))}</b>
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          {counting && (
            <ActionForm action={muatBarang} label="Muat barang">
              {hidden}
              <Field label="Tambahkan barang yang punya stok di gudang ini">
                <select name="fill" className={inputClass} defaultValue="semua">
                  <option value="semua">Semua jenis</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </ActionForm>
          )}
          {counting && <SheetImport kind="opname" id={d.id} />}
          <div className="ipos-doc-actions">
            {lines.length > 0 && (
              <Link href={`${OPNAME.path}/${d.id}/cetak`} className="ipos-btn">
                <Printer size={14} /> {draft ? "Cetak lembar hitung" : "Cetak hasil"}
              </Link>
            )}
            {draft && allow("opname.delete") && (
              <>
                <div className="ipos-doc-delete">
                  <ActionForm
                    action={hapusOpname}
                    label="Hapus"
                    itemKind="Lembar opname"
                    itemName={d.number}
                    successHref={OPNAME.path}
                  >
                    {hidden}
                  </ActionForm>
                </div>
              </>
            )}
            {journal && (
              <Link href={`/jurnal/${journal.id}`} className="ipos-btn">
                <NotebookPen size={14} /> Lihat jurnal
              </Link>
            )}
          </div>
        </div>
      </section>
      {counting && (
        <CountSheet
          id={d.id}
          warehouseId={d.toWarehouseId!}
          accounts={await counterAccounts(prisma, branch.id)}
          lines={lines.map((l) => ({
            id: l.id,
            itemId: l.itemId,
            code: l.item.code,
            name: l.item.name,
            imageVersion: l.item.image?.updatedAt.getTime() ?? null,
            units: l.item.units.map((u) => ({ id: u.id, name: u.unit.name, conversion: u.conversion.toString() })),
            baseUnit: l.base,
            itemUnitId: l.itemUnitId,
            qty: l.qty.toString(),
            systemQty: l.systemQty?.toString() ?? null,
            diff: l.diff?.toString() ?? null,
            countedAt: l.countedAt?.toISOString() ?? null,
            useSerial: l.item.useSerial,
            serials: l.serialNos,
            missing: l.missing,
            extra: l.extra,
          }))}
        />
      )}
      {d.status === "POSTED" && allow("opname.delete") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan opname</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>Semua koreksi stok dan jurnalnya dibalik. Ditolak bila barang dari selisih lebih sudah terpakai.</p>
            <ActionForm action={batalOpname} label="Batalkan opname">
              {hidden}
              <Field label="Alasan pembatalan *">
                <input name="reason" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
            </ActionForm>
          </div>
        </section>
      )}
    </div>
  );
}
