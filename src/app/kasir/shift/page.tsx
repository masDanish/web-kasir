import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { findOpenShift, shiftSummary } from "@/lib/pos/shift";
import { submit } from "./actions";
import { DrawerTable, rp, selisihText, ShiftTable, waktu } from "./summary";

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("kasir.view");
  const canSell = can(user.role.permissions, "kasir.create");
  const seeAll = can(user.role.permissions, "kasir.delete"); // supervisor melihat shift semua kasir cabang ini
  const { page } = readParams(await searchParams);

  const open = await findOpenShift(prisma, branch.id, user.id);
  const summary = open ? await shiftSummary(prisma, open.id) : null;
  const entries = open
    ? await prisma.cashDrawerEntry.findMany({ where: { shiftId: open.id }, orderBy: { id: "desc" } })
    : [];

  const where = { branchId: branch.id, ...(seeAll ? {} : { userId: user.id }) };
  const total = await prisma.cashierShift.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.cashierShift.findMany({
    where,
    include: { user: { select: { username: true } } },
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
  });

  return (
    <div className="flex flex-col gap-5">
      {!open && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Buka shift</div>
          <div className="ipos-card-body">
            {canSell ? (
              <ActionForm action={submit} label="Buka shift">
                <input type="hidden" name="intent" value="open" />
                <Field label="Modal awal di laci (Rp) *">
                  <input
                    name="openingCash"
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    autoFocus
                    className={inputClass}
                  />
                </Field>
              </ActionForm>
            ) : (
              <p>Anda tidak punya shift terbuka dan tidak punya hak membuka shift.</p>
            )}
          </div>
        </section>
      )}

      {open && summary && (
        <>
          <section className="ipos-card">
            <div className="ipos-card-title">Shift berjalan sejak {waktu(open.openedAt, branch.timezone)}</div>
            <div className="ipos-card-body">
              <ShiftTable s={summary} />
            </div>
          </section>

          <section className="ipos-card">
            <div className="ipos-card-title">Kas masuk dan keluar laci</div>
            <div className="ipos-card-body flex flex-col gap-4">
              {canSell && (
                <ActionForm action={submit} label="Catat kas">
                  <input type="hidden" name="intent" value="drawer" />
                  <div className="ipos-form-grid">
                    <Field label="Jenis *">
                      <select name="kind" defaultValue="OUT" className={inputClass}>
                        <option value="OUT">Kas keluar</option>
                        <option value="IN">Kas masuk</option>
                      </select>
                    </Field>
                    <Field label="Jumlah (Rp) *">
                      <input name="amount" type="number" min={0} step="0.01" required className={inputClass} />
                    </Field>
                    <Field label="Keterangan *">
                      <input name="note" maxLength={200} required className={inputClass} />
                    </Field>
                    <Field label="Diambil/diserahkan oleh">
                      <input name="takenBy" maxLength={60} className={inputClass} />
                    </Field>
                  </div>
                </ActionForm>
              )}
              <DrawerTable rows={entries} timezone={branch.timezone} />
            </div>
          </section>

          {canSell && (
            <section className="ipos-card max-w-3xl">
              <div className="ipos-card-title">Tutup shift</div>
              <div className="ipos-card-body">
                <ActionForm action={submit} label="Tutup shift">
                  <input type="hidden" name="intent" value="close" />
                  <div className="ipos-form-grid">
                    <Field label="Uang fisik di laci (Rp) *">
                      <input name="closingCash" type="number" min={0} step="0.01" required className={inputClass} />
                    </Field>
                    <Field label="Catatan">
                      <input name="note" maxLength={200} className={inputClass} />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" required /> Uang sudah dihitung. Shift yang ditutup tidak bisa dibuka lagi.
                  </label>
                </ActionForm>
              </div>
            </section>
          )}
        </>
      )}

      <section className="ipos-card">
        <div className="ipos-card-title">{seeAll ? "Riwayat shift cabang ini" : "Riwayat shift saya"}</div>
        <div className="ipos-card-body flex flex-col gap-3">
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Riwayat shift">
              <thead>
                <tr>
                  <th>Kasir</th>
                  <th>Buka</th>
                  <th>Tutup</th>
                  <th className="text-right">Kas seharusnya</th>
                  <th className="text-right">Uang fisik</th>
                  <th>Selisih</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-4 text-center">
                      Belum ada shift.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.user.username}</td>
                      <td>{waktu(r.openedAt, branch.timezone)}</td>
                      <td>
                        {r.closedAt ? waktu(r.closedAt, branch.timezone) : <StatusBadge active activeLabel="Terbuka" />}
                      </td>
                      <td className="text-right">{r.expectedCash ? rp(r.expectedCash) : "-"}</td>
                      <td className="text-right">{r.closingCash ? rp(r.closingCash) : "-"}</td>
                      <td>{r.closingCash && r.expectedCash ? selisihText(r.closingCash.sub(r.expectedCash)) : "-"}</td>
                      <td>
                        <Link href={`/kasir/shift/${r.id}`} className="ipos-link">
                          Rincian
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <span>
              Halaman {info.current} dari {info.pages} ({total} shift)
            </span>
            {info.current > 1 && (
              <Link className="ipos-link" href={`/kasir/shift?page=${info.current - 1}`}>
                Sebelumnya
              </Link>
            )}
            {info.current < info.pages && (
              <Link className="ipos-link" href={`/kasir/shift?page=${info.current + 1}`}>
                Berikutnya
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/kasir/shift"
      title="Shift Kasir"
      description="Buka dan tutup shift, serta kas masuk dan keluar laci. Penjualan hanya bisa dilakukan saat shift terbuka."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
