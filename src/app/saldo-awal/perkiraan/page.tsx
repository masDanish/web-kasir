import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { ACCOUNT_TYPE_LABEL } from "@/lib/accounting/account-types";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { currentOpening, lockedOpeningAccounts } from "@/lib/accounting/opening-balance";
import { prisma } from "@/lib/core/prisma";
import { editable } from "../../pembelian/input";
import { tanggal } from "../../pembelian/pesanan/parts";
import { OpeningForm } from "./form";

async function Isi() {
  const { user, branch } = await requirePermission("saldoakun.view");
  const current = await currentOpening(prisma, branch.id);
  const locked = await lockedOpeningAccounts(prisma, branch.id);
  const lines = new Map(current?.lines.map((l) => [l.accountId, l]));
  // akun yang sudah dinonaktifkan tetap tampil bila punya saldo awal, supaya bisa dikosongkan
  const accounts = await prisma.account.findMany({
    where: { isGroup: false, OR: [{ active: true }, { id: { in: [...lines.keys()] } }] },
    orderBy: { code: "asc" },
  });
  const today = localDate(new Date(), branch.timezone);
  const text = (v: { isZero: () => boolean; toFixed: (n: number) => string } | undefined) =>
    !v || v.isZero() ? "" : editable(v.toFixed(2));
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card ipos-card-body">
        {current ? (
          <p>
            Saldo awal yang berlaku bertanggal <b>{tanggal(current.date, branch.timezone)}</b>
            {current.user && (
              <>
                , disimpan oleh <b>{current.user.username}</b>
              </>
            )}
            .{" "}
            {can(user.role.permissions, "jurnal.view") && (
              <Link href={`/jurnal/${current.id}`} className="ipos-link">
                Lihat jurnal
              </Link>
            )}
          </p>
        ) : (
          <p>
            Belum ada saldo awal perkiraan di cabang {branch.name}. Isi saldo tiap akun per tanggal mulai memakai
            aplikasi ini.
          </p>
        )}
      </section>
      {/* kunci berganti setelah disimpan, jadi formulir selalu mulai dari saldo yang benar-benar berlaku */}
      <OpeningForm
        key={current?.id ?? 0}
        seen={current?.id ?? null}
        date={current ? localDate(current.date, branch.timezone) : today}
        today={today}
        canSave={can(user.role.permissions, "saldoakun.create")}
        rows={accounts.map((a) => ({
          id: a.id,
          code: a.code,
          name: a.active ? a.name : `${a.name} (nonaktif)`,
          type: ACCOUNT_TYPE_LABEL[a.type],
          locked: locked.get(a.id) ?? null,
          debit: text(lines.get(a.id)?.debit),
          credit: text(lines.get(a.id)?.credit),
        }))}
      />
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/saldo-awal/perkiraan"
      title="Saldo Awal Perkiraan"
      description="Saldo tiap akun saat mulai memakai aplikasi. Selisihnya masuk ke akun penyeimbang."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
