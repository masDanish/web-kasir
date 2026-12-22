import Link from "next/link";
import { tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { first } from "@/lib/core/paging";
import {
  currentOpening,
  linkedOpeningBalances,
  lockedOpeningAccounts,
  previousOpenings,
} from "@/lib/accounting/opening-balance";
import { prisma } from "@/lib/core/prisma";
import { editable } from "../../pembelian/input";
import { pageId } from "../../pembelian/editor-data";
import { OpeningForm } from "./form";

type SP = Promise<{ lihat?: string | string[] }>;
const PATH = "/saldo-awal/perkiraan";
const sen = (v: { mul: (n: number) => { toNumber: () => number } }) => Math.round(v.mul(100).toNumber());

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("saldoakun.view");
  const allow = (x: string) => can(user.role.permissions, x);
  const current = await currentOpening(prisma, branch.id);
  // Cek Saldo Awal Sebelumnya: ?lihat=<id jurnal saldo awal lama>, hanya dilihat
  const lookId = pageId(first((await searchParams).lihat) || undefined);
  const previous = await previousOpenings(prisma, branch.id);
  const looked = lookId === null ? null : previous.find((p) => p.id === lookId);
  const shown = looked
    ? await prisma.journal.findUniqueOrThrow({ where: { id: looked.id }, include: { lines: true } })
    : current;
  const locked = await lockedOpeningAccounts(prisma, branch.id);
  const balancing = await prisma.accountMapping.findUnique({
    where: { branchId_key: { branchId: branch.id, key: "HISTORICAL" } },
  });
  const lines = new Map(shown?.lines.filter((l) => l.accountId !== balancing?.accountId).map((l) => [l.accountId, l]));
  // seperti iPOS hanya perkiraan detail neraca; yang nonaktif tetap tampil bila punya saldo awal, supaya bisa dikosongkan
  const accounts = await prisma.account.findMany({
    where: {
      isGroup: false,
      type: { in: ["ASSET", "LIABILITY", "EQUITY"] },
      id: { not: balancing?.accountId ?? 0 },
      OR: [{ active: true }, { id: { in: [...lines.keys()] } }],
    },
    orderBy: { code: "asc" },
  });
  const listed = new Set(accounts.map((a) => a.id));
  const others = shown?.lines.filter((l) => !listed.has(l.accountId) && l.accountId !== balancing?.accountId) ?? [];
  const otherNames = await prisma.account.findMany({
    where: { id: { in: others.map((l) => l.accountId) } },
    select: { id: true, code: true, name: true },
  });
  const linked = await linkedOpeningBalances(
    prisma,
    branch.id,
    accounts.filter((a) => locked.has(a.id)).map((a) => a.id),
  );
  const today = localDate(new Date(), branch.timezone);
  const signed = (accountId: number, asset: boolean) => {
    const l = lines.get(accountId);
    if (!l) return "";
    const v = asset ? l.debit.sub(l.credit) : l.credit.sub(l.debit);
    return v.isZero() ? "" : `${v.isNegative() ? "-" : ""}${editable(v.abs().toFixed(2))}`;
  };
  const date = shown ? localDate(shown.date, branch.timezone) : today;
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card ipos-card-body flex flex-col gap-3">
        {looked ? (
          <p>
            Melihat saldo awal sebelumnya <b>{looked.number}</b> per tanggal{" "}
            <b>{tanggal(looked.date, branch.timezone)}</b>
            {looked.user && <> oleh {looked.user.username}</>}. Saldo awal ini sudah diganti.{" "}
            <Link href={PATH} className="ipos-link">
              Kembali ke saldo awal yang berlaku
            </Link>
          </p>
        ) : current ? (
          <p>
            Saldo awal yang berlaku per tanggal <b>{tanggal(current.date, branch.timezone)}</b>
            {current.user && (
              <>
                , disimpan oleh <b>{current.user.username}</b>
              </>
            )}
            . Menyimpan lagi berarti mengganti saldo awal ini.
          </p>
        ) : (
          <p>
            Belum ada saldo awal perkiraan di cabang {branch.name}. Isi saldo tiap perkiraan per tanggal mulai memakai
            aplikasi ini.
          </p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          {allow("lapakuntansi.view") && (
            <Link
              href={`/laporan/akuntansi/neraca?${new URLSearchParams({ sampai: date })}`}
              className="ipos-btn"
              target="_blank"
            >
              Cek Saldo Awal
            </Link>
          )}
          {shown && allow("jurnal.view") && (
            <Link href={`/jurnal/${shown.id}`} className="ipos-btn">
              Lihat jurnal
            </Link>
          )}
          {previous.length > 0 && (
            <form method="get" action={PATH} className="flex flex-wrap items-end gap-2">
              <label className="ipos-field">
                Pilih Tanggal Saldo Awal
                <select name="lihat" defaultValue={looked?.id ?? ""} aria-label="Pilih saldo awal sebelumnya">
                  {previous.map((p) => (
                    <option key={p.id} value={p.id}>
                      {tanggal(p.date, branch.timezone)} ({p.number}
                      {p.user ? `, ${p.user.username}` : ""})
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="ipos-btn">
                Cek Saldo Awal Sebelumnya
              </button>
            </form>
          )}
        </div>
      </section>
      {/* kunci berganti setelah disimpan, jadi formulir selalu mulai dari saldo yang benar-benar berlaku */}
      <OpeningForm
        key={`${shown?.id ?? 0}`}
        seen={current?.id ?? null}
        date={date}
        today={today}
        canSave={allow("saldoakun.create")}
        readOnly={!!looked}
        kept={others.map((l) => {
          const a = otherNames.find((x) => x.id === l.accountId);
          return {
            accountId: l.accountId,
            label: a ? `${a.code} ${a.name}` : String(l.accountId),
            debit: l.debit.toFixed(2),
            credit: l.credit.toFixed(2),
          };
        })}
        rows={accounts.map((a) => {
          const asset = a.type === "ASSET";
          const auto = linked.get(a.id);
          return {
            id: a.id,
            code: a.code,
            name: a.active ? a.name : `${a.name} (nonaktif)`,
            side: asset ? "A" : "P",
            locked: locked.get(a.id) ?? null,
            auto: auto ? sen(asset ? auto : auto.neg()) : 0,
            value: signed(a.id, asset),
          };
        })}
      />
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active={PATH}
      title="Saldo Awal Perkiraan"
      description="Saldo tiap perkiraan neraca saat mulai memakai aplikasi. Selisihnya masuk ke Penyeimbang / Historical Balancing."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
