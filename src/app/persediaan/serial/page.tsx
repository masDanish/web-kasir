import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Skeleton } from "@/components/skeleton";
import type { Prisma, SerialStatus } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { SERIAL_STATUS } from "@/lib/stock/serial";
import { seenHere, SerialBadge } from "./status";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; status?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("serial.view");
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const picked = first(sp.status);
  const status = Object.hasOwn(SERIAL_STATUS, picked) ? (picked as SerialStatus) : null;
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.ItemSerialWhereInput = {
    AND: [
      seenHere(branch.id),
      ...(status ? [{ status }] : []),
      ...(q ? [{ OR: [{ serialNo: like }, { item: { OR: [{ code: like }, { name: like }] } }] }] : []),
    ],
  };
  const total = await prisma.itemSerial.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.itemSerial.findMany({
    where,
    orderBy: [{ serialNo: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
    include: {
      item: { select: { code: true, name: true } },
      warehouse: { select: { name: true, isTransit: true, branchId: true } },
    },
  });
  const link = (p: number) =>
    `/persediaan/serial?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <SearchForm
        q={q}
        placeholder="Pindai nomor seri, atau ketik kode / nama item"
        label="Cari nomor seri"
        resetHref={q || status ? "/persediaan/serial" : undefined}
        autoFocus
      >
        <select name="status" key={status} defaultValue={status ?? ""} aria-label="Keadaan" className="ipos-input">
          <option value="">Semua keadaan</option>
          {Object.entries(SERIAL_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </SearchForm>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Nomor seri">
          <thead>
            <tr>
              <th>Nomor seri</th>
              <th>Item</th>
              <th>Keadaan</th>
              <th>Gudang</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={5} filtered={Boolean(q || status)}>
                {q || status ? "Tidak ada nomor seri yang cocok." : "Belum ada nomor seri yang tercatat di cabang ini."}
              </EmptyRow>
            ) : (
              rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <b>{s.serialNo}</b>
                  </td>
                  <td>
                    {s.item.name} <small className="ipos-muted block">{s.item.code}</small>
                  </td>
                  <td>
                    <SerialBadge status={s.status} transit={s.warehouse?.isTransit} />
                  </td>
                  <td>{s.warehouse ? (s.warehouse.branchId === branch.id ? s.warehouse.name : "Cabang lain") : "-"}</td>
                  <td>
                    <DetailLink href={`/persediaan/serial/${s.id}`} name={s.serialNo} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pager current={info.current} pages={info.pages} total={total} link={link} />
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/persediaan/serial"
      title="Nomor Seri"
      description="Keberadaan tiap nomor seri dan riwayatnya sejak masuk sampai terjual."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
