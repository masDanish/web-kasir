import Link from "next/link";
import { Pencil, RefreshCw } from "lucide-react";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { Skeleton } from "@/components/skeleton";
import { ACCOUNT_KEYS, ACCOUNT_TABS, type AccountTab } from "@/lib/accounting/account-keys";
import { can, requirePermission } from "@/lib/core/auth";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { CopyFrom } from "./copy-from";
import { save } from "./actions";

type Raw = string | string[] | undefined;
export type SettingSP = Promise<{ tab?: Raw; cabang?: Raw }>;

/** Cabang yang diatur: pilihan di layar bila pengguna boleh membukanya, selain itu cabang aktif. */
async function pick(searchParams: SettingSP, permission: "perkiraan.view" | "perkiraan.update") {
  const { user, branch } = await requirePermission(permission);
  const sp = await searchParams;
  const links = await prisma.userBranch.findMany({
    where: { userId: user.id, branch: { active: true } },
    include: { branch: { select: { id: true, name: true } } },
    orderBy: { branch: { name: "asc" } },
  });
  const wanted = Number(first(sp.cabang)) || branch.id;
  const target = links.find((l) => l.branch.id === wanted)?.branch ?? { id: branch.id, name: branch.name };
  const tabNo = Number(first(sp.tab));
  const tab: AccountTab =
    ACCOUNT_TABS[Number.isInteger(tabNo) && tabNo >= 0 && tabNo < ACCOUNT_TABS.length ? tabNo : 0];
  return { user, target, links, tab, canUpdate: can(user.role.permissions, "perkiraan.update") };
}

const query = (tab: AccountTab, branchId: number) =>
  `?${new URLSearchParams({ tab: String(ACCOUNT_TABS.indexOf(tab)), cabang: String(branchId) })}`;

function Tabs({ base, tab, branchId }: { base: string; tab: AccountTab; branchId: number }) {
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Tab Setting Perkiraan">
      {ACCOUNT_TABS.map((t) => (
        <Link
          key={t}
          href={`${base}${query(t, branchId)}`}
          className={t === tab ? "ipos-btn ipos-btn-primary" : "ipos-btn"}
          aria-current={t === tab ? "page" : undefined}
        >
          {t}
        </Link>
      ))}
    </nav>
  );
}

function BranchPicker({
  base,
  tab,
  target,
  links,
}: {
  base: string;
  tab: AccountTab;
  target: { id: number; name: string };
  links: { branch: { id: number; name: string } }[];
}) {
  return (
    <form method="get" action={base} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tab" value={ACCOUNT_TABS.indexOf(tab)} />
      <label className="ipos-field">
        Cabang
        <select name="cabang" defaultValue={target.id} aria-label="Cabang yang diatur">
          {links.map((l) => (
            <option key={l.branch.id} value={l.branch.id}>
              {l.branch.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="ipos-btn">
        Tampilkan
      </button>
      {/* iPOS: Refresh Akun membaca ulang daftar perkiraan */}
      <Link href={`${base}${query(tab, target.id)}`} className="ipos-btn" prefetch={false}>
        <RefreshCw size={14} /> Refresh Akun
      </Link>
    </form>
  );
}

async function current(branchId: number) {
  const mappings = await prisma.accountMapping.findMany({ where: { branchId }, include: { account: true } });
  return new Map(mappings.map((m) => [m.key, m.account]));
}

async function Isi({ searchParams }: { searchParams: SettingSP }) {
  const { target, links, tab, canUpdate } = await pick(searchParams, "perkiraan.view");
  const mapped = await current(target.id);
  const filled = ACCOUNT_KEYS.filter((k) => mapped.has(k.key)).length;
  const rows = ACCOUNT_KEYS.filter((k) => k.tab === tab);
  const groups = [...new Set(rows.map((k) => k.group))];
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card ipos-card-body flex flex-wrap items-end justify-between gap-3">
        <BranchPicker base="/perkiraan" tab={tab} target={target} links={links} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="ipos-muted">
            Terisi {filled} dari {ACCOUNT_KEYS.length} pengaturan
          </span>
          {canUpdate && (
            <Link href={`/perkiraan/edit${query(tab, target.id)}`} className="ipos-btn ipos-btn-primary">
              <Pencil size={14} /> Ubah
            </Link>
          )}
        </div>
      </section>
      <Tabs base="/perkiraan" tab={tab} branchId={target.id} />
      {groups.map((g) => (
        <TableCard
          key={g}
          title={g}
          rows={rows.filter((k) => k.group === g).map((k, i) => ({ ...k, id: i + 1 }))}
          columns={[
            { header: "Akun untuk", cell: (k) => k.label },
            {
              header: "Perkiraan",
              cell: (k) => {
                const acc = mapped.get(k.key);
                return acc ? (
                  <span>
                    <strong>{acc.code}</strong> {acc.name}
                  </span>
                ) : (
                  <span className="ipos-muted">Belum diatur</span>
                );
              },
            },
            { header: "Kunci", cell: (k) => <span className="font-mono text-xs">{k.key}</span> },
          ]}
        />
      ))}
    </div>
  );
}

/** Formulir ubah satu tab; tab lain tidak ikut tersimpan. */
export async function SettingEditor({ searchParams }: { searchParams: SettingSP }) {
  const { target, links, tab } = await pick(searchParams, "perkiraan.update");
  const [mapped, accounts] = await Promise.all([
    current(target.id),
    prisma.account.findMany({
      where: { isGroup: false, active: true },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
      take: 2000,
    }),
  ]);
  const rows = ACCOUNT_KEYS.filter((k) => k.tab === tab);
  const groups = [...new Set(rows.map((k) => k.group))];
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card ipos-card-body">
        <BranchPicker base="/perkiraan/edit" tab={tab} target={target} links={links} />
      </section>
      <CopyFrom branchId={target.id} />
      <Tabs base="/perkiraan/edit" tab={tab} branchId={target.id} />
      <ActionForm
        action={save}
        successHref={`/perkiraan${query(tab, target.id)}`}
        label="Simpan"
        cancelHref={`/perkiraan${query(tab, target.id)}`}
        cancelLabel="Tutup"
      >
        <input type="hidden" name="branchId" value={target.id} />
        <datalist id="daftar-akun-detail">
          {accounts.map((a) => (
            <option key={a.id} value={a.code} label={a.name} />
          ))}
        </datalist>
        <div
          className="flex w-full flex-col gap-5"
          key={`${target.id}:${rows.map((k) => mapped.get(k.key)?.id ?? "").join("|")}`}
        >
          {groups.map((g) => (
            <TableCard
              key={g}
              title={g}
              rows={rows.filter((k) => k.group === g).map((k, i) => ({ ...k, id: i + 1 }))}
              columns={[
                { header: "Akun untuk", cell: (k) => k.label },
                {
                  header: "Kode perkiraan",
                  cell: (k) => (
                    <input
                      name={`k_${k.key}`}
                      list="daftar-akun-detail"
                      defaultValue={mapped.get(k.key)?.code ?? ""}
                      aria-label={`${g}, ${k.label}`}
                      placeholder="Cari kode akun"
                      className="ipos-input max-w-xs"
                    />
                  ),
                },
                {
                  header: "Nama",
                  cell: (k) => <span className="ipos-muted">{mapped.get(k.key)?.name ?? "-"}</span>,
                },
                { header: "Kunci", cell: (k) => <span className="font-mono text-xs">{k.key}</span> },
              ]}
            />
          ))}
        </div>
      </ActionForm>
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SettingSP }) {
  return (
    <AppShell
      active="/perkiraan"
      title="Setting Perkiraan"
      description="Akun yang dipakai tiap jenis transaksi, diatur per cabang. Susunan tab seperti Setting Akun iPOS."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
