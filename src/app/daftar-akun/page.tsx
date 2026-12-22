import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Suspense } from "react";
import { Printer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { EmptyRow, SearchForm } from "@/components/list-parts";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { accountTree } from "@/lib/accounting/account-form";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABEL, type AccountTypeValue } from "@/lib/accounting/account-types";
import { can, requirePermission } from "@/lib/core/auth";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { AccountForm } from "./account-form";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
export type AkunSP = Promise<{ q?: Raw; kelompok?: Raw; edit?: Raw }>;
const PATH = "/daftar-akun";
const MAX_ROWS = 3000;
const readType = (v: Raw): AccountTypeValue | null => ACCOUNT_TYPES.find((t) => t === first(v)) ?? null;

/** Formulir Tambah / Edit. */
export async function AccountEditor({ searchParams }: { searchParams: AkunSP }) {
  const sp = await searchParams;
  const editId = Number(first(sp.edit)) || 0;
  await requirePermission(editId ? "akun.update" : "akun.create");
  const editing = editId ? await prisma.account.findUnique({ where: { id: editId } }) : null;
  if (editId && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan.{" "}
        <Link href={PATH} className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );
  const headers = await prisma.account.findMany({
    where: { isGroup: true, active: true },
    select: { id: true, code: true, name: true, type: true },
    orderBy: { code: "asc" },
    take: 2000,
  });
  return (
    <section className="ipos-card ipos-card-body">
      <AccountForm
        editing={
          editing && {
            id: editing.id,
            code: editing.code,
            header: editing.isGroup,
            type: editing.type,
            parentId: editing.parentId,
            name: editing.name,
            isCashBank: editing.isCashBank,
          }
        }
        headers={headers}
        initialType={readType(sp.kelompok) ?? "ASSET"}
      />
    </section>
  );
}

async function Isi({ searchParams }: { searchParams: AkunSP }) {
  const { user } = await requirePermission("akun.view");
  const perms = user.role.permissions;
  const [canCreate, canUpdate, canDelete] = (["create", "update", "delete"] as const).map((a) =>
    can(perms, `akun.${a}`),
  );
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().slice(0, 100);
  // seperti iPOS: tab Aktiva terbuka lebih dulu, "Semua Akun" menampilkan semua kelompok
  const all = first(sp.kelompok) === "semua";
  const type = all ? null : (readType(sp.kelompok) ?? "ASSET");
  const accounts = await prisma.account.findMany({
    where: type ? { type } : {},
    select: {
      id: true,
      code: true,
      name: true,
      type: true,
      parentId: true,
      isGroup: true,
      isCashBank: true,
      active: true,
    },
    orderBy: { code: "asc" },
    take: MAX_ROWS,
  });
  const like = q.toLowerCase();
  const rows = accountTree(accounts).filter(
    (r) => !like || r.code.toLowerCase().includes(like) || r.name.toLowerCase().includes(like),
  );
  const tab = (key: string, label: string) => {
    const on = all ? key === "semua" : key === type;
    return (
      <Link
        key={key}
        href={`${PATH}?${new URLSearchParams({ kelompok: key, ...(q && { q }) })}`}
        className={on ? "ipos-btn ipos-btn-primary" : "ipos-btn"}
        aria-current={on ? "page" : undefined}
      >
        {label}
      </Link>
    );
  };
  return (
    <section className="ipos-card">
      <div className="ipos-card-body flex flex-col gap-4">
        <nav className="flex flex-wrap gap-2" aria-label="Kelompok perkiraan">
          {ACCOUNT_TYPES.map((t) => tab(t, ACCOUNT_TYPE_LABEL[t]))}
          {tab("semua", "Semua Akun")}
        </nav>
        <div className="ipos-table-toolbar">
          <SearchForm
            q={q}
            action={PATH}
            placeholder="Kode atau nama perkiraan"
            label="Cari perkiraan"
            resetHref={q ? `${PATH}?kelompok=${all ? "semua" : type}` : undefined}
          >
            <input type="hidden" name="kelompok" value={all ? "semua" : (type ?? "")} />
          </SearchForm>
          <div className="ipos-table-toolbar-end">
            <span className="ipos-table-count">{rows.length.toLocaleString("id-ID")} perkiraan</span>
            <Link href={`/cetak${PATH}${q ? `?q=${encodeURIComponent(q)}` : ""}`} target="_blank" className="ipos-btn">
              <Printer size={14} /> Cetak daftar
            </Link>
            {canCreate && <AddLink href={`${PATH}/tambah${type ? `?kelompok=${type}` : ""}`} label="Kode Baru" />}
          </div>
        </div>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Daftar rekening perkiraan">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Nama</th>
                <th>Tipe</th>
                {all && <th>Kelompok</th>}
                <th>Kas / Bank</th>
                <th className="ipos-status-column">Status</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyRow span={all ? 7 : 6} filtered={!!q}>
                  Belum ada perkiraan di kelompok ini.
                </EmptyRow>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ paddingLeft: `${0.75 + r.depth * 1.25}rem` }}>
                      {r.isGroup ? <b>{r.code}</b> : r.code}
                    </td>
                    <td>{r.isGroup ? <b>{r.name}</b> : r.name}</td>
                    <td title={r.isGroup ? "Header: tidak dapat diposting" : "Detail: dapat diposting"}>
                      {r.isGroup ? "H" : "D"}
                    </td>
                    {all && <td>{ACCOUNT_TYPE_LABEL[r.type]}</td>}
                    <td>{r.isCashBank ? "Ya" : "-"}</td>
                    <td className="ipos-status-column">
                      <div className="ipos-status-cell">
                        <StatusBadge active={r.active} />
                        {canUpdate && (
                          <ActionForm
                            action={submit}
                            label={r.active ? "Nonaktifkan" : "Aktifkan"}
                            switchToggle
                            active={r.active}
                          >
                            <input type="hidden" name="intent" value="toggle" />
                            <input type="hidden" name="id" value={r.id} />
                          </ActionForm>
                        )}
                      </div>
                    </td>
                    <td className="text-right">
                      <RowActions>
                        {canUpdate && <EditLink href={`${PATH}/${r.id}/edit`} label="Edit Item" />}
                        {canDelete && (
                          <ActionForm action={submit} label="Hapus" iconOnly itemKind="Perkiraan" itemName={r.name}>
                            <input type="hidden" name="intent" value="delete" />
                            <input type="hidden" name="id" value={r.id} />
                          </ActionForm>
                        )}
                      </RowActions>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {accounts.length >= MAX_ROWS && (
          <p className="ipos-muted">Hanya {MAX_ROWS.toLocaleString("id-ID")} perkiraan pertama yang tampil.</p>
        )}
      </div>
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: AkunSP }) {
  return (
    <AppShell
      active={PATH}
      title="Daftar Rekening Perkiraan"
      description="Perkiraan per kelompok seperti iPOS. Header tidak dapat diposting, Detail dapat diposting."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
