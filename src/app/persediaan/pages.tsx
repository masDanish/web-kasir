// Isi halaman daftar, rincian, dan formulir yang sama untuk item masuk, item keluar, dan transfer.
import { readGeneral } from "@/lib/core/app-settings";
import Link from "next/link";
import { DetailLink, EmptyRow, Fact, Info, SearchForm, Serials } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { DocFilters } from "@/components/doc-filters";
import { readDocList, STOCK_SORTS, stockDocOrder, type DocListSP } from "@/lib/core/doc-list";
import { rp, tanggal, waktu } from "@/lib/core/format";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, NotebookPen, Pencil, Printer, ScanBarcode } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { ItemImage } from "@/components/item-image";
import { AddLink } from "@/components/page-intro";
import { StatusBadge } from "@/components/status-badge";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { limitedBy } from "@/lib/core/limits";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { draftStamp, stockItems } from "@/lib/stock/stock-catalog";
import { counterAccounts, type FormType, type StockDocType } from "@/lib/stock/stock-doc";
import { editorWarehouses, pageId } from "../pembelian/editor-data";
import { editable } from "../pembelian/input";
import { batalDokumen, hapusDokumen, postingDokumen, ubahDokumen } from "./actions";
import { StockEditor, type Target } from "./editor";
import { KINDS, OPNAME } from "./kinds";

const D = Prisma.Decimal;
export type Params = Promise<{ id: string }>;
export const angka = (v: Prisma.Decimal) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

/** Status yang dilihat pengguna. Transfer antar cabang punya satu keadaan tambahan: dalam perjalanan. */
export function StockBadge({ doc }: { doc: { type: string; status: string; receivedAt: Date | null } }) {
  if (doc.status === "DRAFT") return <StatusBadge active tone="inactive" activeLabel="Draf" />;
  if (doc.status === "VOID") return <StatusBadge active tone="inactive" activeLabel="Dibatalkan" />;
  if (doc.type === "TRANSFER")
    return doc.receivedAt ? (
      <StatusBadge active activeLabel="Diterima" />
    ) : (
      <StatusBadge active tone="pending" activeLabel="Dalam perjalanan" />
    );
  return <StatusBadge active activeLabel="Terposting" />;
}

/** Dokumen yang boleh dilihat cabang ini: miliknya, dan transfer terposting yang menuju gudangnya. */
export const visibleTo = (branchId: number, type: StockDocType): Prisma.StockDocumentWhereInput =>
  type === "TRANSFER"
    ? { type, OR: [{ branchId }, { status: { not: "DRAFT" }, toWarehouse: { branchId } }] }
    : { type, branchId };

export async function DocList({
  type,
  searchParams,
}: {
  type: FormType | "OPNAME";
  searchParams: Promise<Awaited<SP> & DocListSP & { menunggu?: string | string[] }>;
}) {
  const kind = type === "OPNAME" ? OPNAME : KINDS[type];
  const { user, branch } = await requirePermission(`${kind.menu}.view`);
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const transfer = type === "TRANSFER";
  const waiting: Prisma.StockDocumentWhereInput = {
    type,
    status: "POSTED",
    receivedAt: null,
    branchId: { not: branch.id },
    toWarehouse: { branchId: branch.id },
  };
  const onlyWaiting = transfer && sp.menunggu === "1";
  // seperti Daftar Item Masuk iPOS: bawaannya 7 hari terakhir; kiriman yang menunggu selalu tampil semua
  const list = readDocList(sp, branch.timezone, new Date(), onlyWaiting ? null : 7);
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.StockDocumentWhereInput = {
    AND: [
      visibleTo(branch.id, type),
      onlyWaiting ? waiting : {},
      list.since ? { date: { gte: list.since } } : {},
      list.warehouseId ? { OR: [{ fromWarehouseId: list.warehouseId }, { toWarehouseId: list.warehouseId }] } : {},
      q
        ? {
            OR: [
              { number: like },
              { note: like },
              { fromWarehouse: { name: like } },
              { toWarehouse: { name: like } },
              { lines: { some: { item: { OR: [{ code: like }, { name: like }] } } } },
            ],
          }
        : {},
    ],
  };
  const total = await prisma.stockDocument.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.stockDocument.findMany({
    where,
    orderBy: stockDocOrder(list.sort),
    skip: info.skip,
    take: info.take,
    include: {
      fromWarehouse: { select: { name: true, branch: { select: { name: true } } } },
      toWarehouse: { select: { name: true, branchId: true, branch: { select: { name: true } } } },
      user: { select: { username: true } },
      updatedBy: { select: { username: true } },
      _count: { select: { lines: true } },
    },
  });
  // model stok opname "Pindai dan langsung simpan": tombol utamanya opname pindai
  const scanFirst = type === "OPNAME" && (await readGeneral()).opnameModel === "SCAN_SAVE";
  const incoming = transfer ? await prisma.stockDocument.count({ where: waiting }) : 0;
  const link = (p: number) =>
    `${kind.path}?${new URLSearchParams({ ...(q && { q }), ...list.params, ...(onlyWaiting && { menunggu: "1" }), page: String(p) })}`;
  const place = (w: { name: string; branch: { name: string } } | null, show: boolean) =>
    w ? (
      <>
        {w.name}
        {show && <small className="ipos-muted block">{w.branch.name}</small>}
      </>
    ) : (
      "-"
    );
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      {incoming > 0 && (
        <p>
          <b>{incoming} kiriman</b> dari cabang lain menunggu diterima di cabang ini.
          {!onlyWaiting && (
            <>
              {" "}
              <Link href={`${kind.path}?menunggu=1`} className="ipos-link">
                Lihat kiriman
              </Link>
            </>
          )}
        </p>
      )}
      {onlyWaiting && (
        <p>
          Hanya menampilkan kiriman yang menunggu diterima.{" "}
          <Link href={kind.path} className="ipos-link">
            Tampilkan semua transfer
          </Link>
        </p>
      )}
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder="Nomor, gudang, keterangan, atau barang"
          label={`Cari ${kind.noun}`}
          resetHref={q || list.active ? kind.path : undefined}
        >
          <DocFilters value={list} warehouses={warehouses} sorts={STOCK_SORTS} />
          {onlyWaiting && <input type="hidden" name="menunggu" value="1" />}
        </SearchForm>
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} dokumen</span>
          {type === "OPNAME" && (
            <Link href={`${kind.path}/data`} className="ipos-btn">
              Data opname
            </Link>
          )}
          {type === "OPNAME" && can(user.role.permissions, "opname.create") && (
            <Link href={`${kind.path}/pindai`} className={scanFirst ? "ipos-btn ipos-btn-primary" : "ipos-btn"}>
              <ScanBarcode size={14} /> Opname pindai
            </Link>
          )}
          {scanFirst && can(user.role.permissions, "opname.create") && (
            <Link href={`${kind.path}/baru`} className="ipos-btn">
              Buat lembar opname
            </Link>
          )}
          {!scanFirst && can(user.role.permissions, `${kind.menu}.create`) && (
            <AddLink
              href={`${kind.path}/baru`}
              label={type === "OPNAME" ? "Buat lembar opname" : `Buat ${kind.noun}`}
            />
          )}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label={kind.title}>
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              {transfer ? (
                <>
                  <th>Dari</th>
                  <th>Ke</th>
                </>
              ) : (
                <th>Gudang</th>
              )}
              <th className="text-right">Barang</th>
              <th>Keterangan</th>
              <th>Oleh</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={9} filtered={!!q}>
                {q ? "Tidak ada dokumen yang cocok." : onlyWaiting ? "Tidak ada kiriman yang menunggu." : kind.empty}
              </EmptyRow>
            ) : (
              rows.map((d) => {
                const cross = transfer && d.toWarehouse?.branchId !== d.branchId;
                return (
                  <tr key={d.id}>
                    <td>{d.number}</td>
                    <td>{tanggal(d.date, branch.timezone)}</td>
                    {transfer ? (
                      <>
                        <td>{place(d.fromWarehouse, cross)}</td>
                        <td>{place(d.toWarehouse, cross)}</td>
                      </>
                    ) : (
                      <td>{place(d.toWarehouse ?? d.fromWarehouse, false)}</td>
                    )}
                    <td className="num">{d._count.lines}</td>
                    <td>{d.note ?? "-"}</td>
                    <td>
                      {d.user?.username ?? "-"}
                      {d.updatedBy && <small className="ipos-muted block">diubah {d.updatedBy.username}</small>}
                    </td>
                    <td>
                      <StockBadge doc={d} />
                    </td>
                    <td>
                      <DetailLink href={`${kind.path}/${d.id}`} name={d.number} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <Pager current={info.current} pages={info.pages} total={total} link={link} />
    </section>
  );
}

const VOID_HINT: Record<FormType, string> = {
  ITEM_IN: "Barang keluar lagi dari gudang dan jurnal dibalik. Ditolak bila barangnya sudah terpakai.",
  ITEM_OUT: "Barang kembali ke gudang dengan biaya semula dan jurnal dibalik.",
  TRANSFER:
    "Barang kembali ke gudang asal dengan biaya semula. Ditolak bila barangnya sudah terpakai di gudang tujuan.",
};

export async function DocDetail({
  type,
  params,
  extra,
}: {
  type: FormType;
  params: Params;
  extra?: (doc: { id: number; number: string; incoming: boolean; allow: (p: string) => boolean }) => React.ReactNode;
}) {
  const kind = KINDS[type];
  const { user, branch } = await requirePermission(`${kind.menu}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const who = { select: { username: true } };
  const d = await prisma.stockDocument.findFirst({
    where: { AND: [{ id }, visibleTo(branch.id, type)] },
    include: {
      user: who,
      updatedBy: who,
      voidedBy: who,
      receivedBy: who,
      counterAccount: { select: { code: true, name: true } },
      fromWarehouse: { include: { branch: true } },
      toWarehouse: { include: { branch: true } },
      lines: {
        include: {
          item: { select: { code: true, name: true, image: { select: { updatedAt: true } } } },
          itemUnit: { include: { unit: true } },
        },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!d) notFound();
  const allow = (p: string) => can(user.role.permissions, p);
  const mine = d.branchId === branch.id;
  const draft = d.status === "DRAFT";
  const cross = type === "TRANSFER" && d.toWarehouse?.branchId !== d.branchId;
  // nilai yang benar-benar diposting; draf item keluar dan transfer belum punya nilai karena biayanya baru ditentukan FIFO
  const moves = draft
    ? []
    : await prisma.stockMovement.findMany({
        where: { refType: type, refNo: d.number, qty: type === "ITEM_IN" ? { gt: 0 } : { lt: 0 } },
        select: {
          stockLineId: true,
          value: true,
          itemId: true,
          qty: true,
          item: { select: { code: true, name: true } },
        },
      });
  const valueOf = (lineId: number, i: number) =>
    draft
      ? type === "ITEM_IN"
        ? d.lines[i].qty.mul(d.lines[i].cost)
        : null
      : moves.filter((m) => m.stockLineId === lineId).reduce((s, m) => s.add(m.value.abs()), new D(0));
  const values = d.lines.map((l, i) => valueOf(l.id, i));
  const hideCost = limitedBy(user.role, type === "TRANSFER" ? "hargatransfer" : "pokokmasuk");
  const journal =
    !draft && allow("jurnal.view")
      ? await prisma.journal.findFirst({
          where: { branchId: branch.id, refType: mine ? type : "TRANSFER_TERIMA", refNo: d.number },
          select: { id: true },
        })
      : null;
  const canVoid = mine && d.status === "POSTED" && allow(`${kind.menu}.delete`) && !(cross && d.receivedAt);
  const hidden = (
    <>
      <input type="hidden" name="id" value={d.id} />
      <input type="hidden" name="type" value={type} />
    </>
  );
  return (
    <div className="flex flex-col gap-5">
      <Link href={kind.path} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar {kind.noun}
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          {kind.title} {d.number} <StockBadge doc={d} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            {type === "TRANSFER" ? (
              <>
                <Fact label="Dari">
                  {d.fromWarehouse?.name}
                  {cross && ` (${d.fromWarehouse?.branch.name})`}
                </Fact>
                <Fact label="Ke">
                  {d.toWarehouse?.name}
                  {cross && ` (${d.toWarehouse?.branch.name})`}
                </Fact>
              </>
            ) : (
              <Fact label="Gudang">{(d.toWarehouse ?? d.fromWarehouse)?.name}</Fact>
            )}
            <Fact label={draft ? "Tanggal" : "Waktu"}>
              {draft ? tanggal(d.date, branch.timezone) : waktu(d.date, branch.timezone)}
            </Fact>
            <Fact label="Dibuat oleh">{d.user?.username ?? "-"}</Fact>
            {d.updatedBy && <Fact label="Diubah oleh">{d.updatedBy.username}</Fact>}
            {cross && d.receivedAt && (
              <Fact label="Diterima">
                {waktu(d.receivedAt, branch.timezone)} oleh {d.receivedBy?.username ?? "-"}
              </Fact>
            )}
            {d.counterAccount && (
              <Fact label="Akun lawan">
                {d.counterAccount.code} {d.counterAccount.name}
              </Fact>
            )}
            {d.note && <Fact label="Keterangan">{d.note}</Fact>}
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Jumlah</th>
                  {!hideCost && (
                    <>
                      <th className="text-right">Harga pokok per satuan (Rp)</th>
                      <th className="text-right">Nilai (Rp)</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l, i) => (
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
                          {/* rakitan di item keluar: komponen yang benar-benar keluar (Data Rakitan di iPOS) */}
                          {moves
                            .filter((m) => m.stockLineId === l.id && m.itemId !== l.itemId)
                            .map((m) => (
                              <small key={`${m.itemId}`} className="ipos-muted block">
                                komponen {m.item.code} {m.item.name}: {angka(m.qty.abs())}
                              </small>
                            ))}
                        </div>
                      </div>
                    </td>
                    <td className="num">
                      {angka(l.qty)} {l.itemUnit.unit.name}
                      {!l.conversion.eq(1) && <small className="ipos-muted block">isi {angka(l.conversion)}</small>}
                    </td>
                    {!hideCost && (
                      <>
                        <td className="num">{values[i] ? rp(values[i].div(l.qty)) : "saat posting"}</td>
                        <td className="num">{values[i] ? rp(values[i]) : "-"}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>
                    <b>Jumlah barang</b> {d.lines.length} baris
                  </td>
                  <td className="num">
                    <b>{angka(d.lines.reduce<Prisma.Decimal>((s, l) => s.add(l.qty), new D(0)))}</b>
                  </td>
                  {!hideCost && (
                    <>
                      <td className="text-right">{values.every((v) => v !== null) && <b>Total nilai</b>}</td>
                      <td className="num">
                        {values.every((v) => v !== null) && (
                          <b>{rp(values.reduce<Prisma.Decimal>((s, v) => s.add(v!), new D(0)))}</b>
                        )}
                      </td>
                    </>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="ipos-doc-actions">
            {draft && (
              <>
                {allow(`${kind.menu}.update`) && (
                  <Link href={`${kind.path}/${d.id}/ubah`} className="ipos-btn">
                    <Pencil size={14} /> Ubah
                  </Link>
                )}
                {allow(`${kind.menu}.delete`) && (
                  <div className="ipos-doc-delete">
                    <ActionForm
                      action={hapusDokumen}
                      label="Hapus"
                      itemKind={`Draf ${kind.noun}`}
                      itemName={d.number}
                      successHref={kind.path}
                    >
                      {hidden}
                    </ActionForm>
                  </div>
                )}
              </>
            )}
            <Link href={`${kind.path}/${d.id}/cetak`} className="ipos-btn">
              <Printer size={14} /> Cetak
            </Link>
            {journal && (
              <Link href={`/jurnal/${journal.id}`} className="ipos-btn">
                <NotebookPen size={14} /> Lihat jurnal
              </Link>
            )}
          </div>
        </div>
      </section>
      {draft && allow(`${kind.menu}.create`) && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">{cross ? "Kirim barang" : `Posting ${kind.noun}`}</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>
              {cross
                ? `Barang keluar dari gudang asal dan menunggu diterima ${d.toWarehouse?.branch.name}.`
                : "Stok berubah saat diposting. Setelah itu isinya tidak bisa diubah, hanya dibatalkan."}
            </p>
            <ActionForm action={postingDokumen} label={cross ? "Kirim barang" : `Posting ${kind.noun}`}>
              {hidden}
              <input type="hidden" name="seen" value={draftStamp(d)} />
            </ActionForm>
          </div>
        </section>
      )}
      {extra?.({ id: d.id, number: d.number, incoming: !mine && d.status === "POSTED" && !d.receivedAt, allow })}
      {canVoid && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan {kind.noun}</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>
              {cross ? "Kiriman belum diterima. Barang kembali ke gudang asal dengan biaya semula." : VOID_HINT[type]}
            </p>
            <ActionForm action={batalDokumen} label={`Batalkan ${kind.noun}`}>
              {hidden}
              <Field label="Alasan pembatalan *">
                <input name="reason" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
            </ActionForm>
            {allow(`${kind.menu}.create`) && (
              <ActionForm action={ubahDokumen} label="Batalkan dan ubah">
                {hidden}
                <p>
                  <b>Ubah {kind.noun}:</b> dokumen ini dibatalkan seperti di atas, lalu draf baru bernomor baru berisi
                  data yang sama dibuka untuk diubah dan diposting lagi.
                </p>
                <Field label="Alasan perubahan *">
                  <input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={170}
                    autoComplete="off"
                    className={inputClass}
                  />
                </Field>
              </ActionForm>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/** Gudang tujuan transfer: semua gudang aktif di cabang aktif, cabang sendiri lebih dulu. */
async function transferTargets(branchId: number): Promise<Target[]> {
  const rows = await prisma.warehouse.findMany({
    where: { active: true, isTransit: false, branch: { active: true } },
    select: { id: true, name: true, branchId: true, branch: { select: { name: true } } },
    orderBy: [{ branch: { name: "asc" } }, { name: "asc" }],
  });
  return rows
    .map((w) => ({ id: w.id, name: w.name, branch: w.branch.name, own: w.branchId === branchId }))
    .sort((a, b) => Number(b.own) - Number(a.own));
}

export async function DocNew({ type }: { type: FormType }) {
  const { branch } = await requirePermission(`${KINDS[type].menu}.create`);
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
  const today = localDate(new Date(), branch.timezone);
  return (
    <StockEditor
      id={null}
      type={type}
      warehouses={warehouses}
      targets={type === "TRANSFER" ? await transferTargets(branch.id) : []}
      accounts={type === "TRANSFER" ? [] : await counterAccounts(prisma, branch.id)}
      today={today}
      initial={{
        warehouseId: warehouses[0].id,
        toWarehouseId: 0,
        counterAccountId: 0,
        date: today,
        note: "",
        lines: [],
      }}
    />
  );
}

export async function DocEdit({ type, params }: { type: FormType; params: Params }) {
  const { user, branch } = await requirePermission(`${KINDS[type].menu}.update`);
  const hide = { cost: limitedBy(user.role, type === "TRANSFER" ? "hargatransfer" : "pokokmasuk") };
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.stockDocument.findFirst({
    where: { id, type, branchId: branch.id },
    include: { lines: { orderBy: { id: "asc" } } },
  });
  if (!d) notFound();
  if (d.status !== "DRAFT") redirect(`${KINDS[type].path}/${id}`);
  const warehouseId = (type === "ITEM_IN" ? d.toWarehouseId : d.fromWarehouseId) ?? 0;
  const items = new Map(
    (await stockItems(prisma, [...new Set(d.lines.map((l) => l.itemId))], null, type === "ITEM_OUT", hide)).map((i) => [
      i.itemId,
      i,
    ]),
  );
  return (
    <StockEditor
      id={id}
      type={type}
      warehouses={await editorWarehouses(branch.id, warehouseId)}
      targets={type === "TRANSFER" ? await transferTargets(branch.id) : []}
      accounts={type === "TRANSFER" ? [] : await counterAccounts(prisma, branch.id)}
      today={localDate(new Date(), branch.timezone)}
      initial={{
        warehouseId,
        toWarehouseId: type === "TRANSFER" ? (d.toWarehouseId ?? 0) : 0,
        counterAccountId: d.counterAccountId ?? 0,
        date: localDate(d.date, branch.timezone),
        note: d.note ?? "",
        lines: d.lines.map((l) => {
          const { code, name, imageVersion, units, baseUnit, useSerial } = items.get(l.itemId)!;
          return {
            itemId: l.itemId,
            code,
            name,
            imageVersion,
            units,
            baseUnit,
            itemUnitId: l.itemUnitId,
            qty: l.qty.toString().replace(".", ","),
            cost: hide.cost ? "" : editable(l.cost.toFixed(2)),
            useSerial,
            serials: l.serialNos,
          };
        }),
      }}
    />
  );
}
