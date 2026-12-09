import Link from "next/link";
import { ActionForm, type Result } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { can, requirePermission } from "@/lib/auth";
import { pageInfo, readParams, type SP } from "@/lib/paging";
import { countSimple, getSimple, listSimple, SIMPLE, type SimpleModel } from "@/lib/simple-master";

export async function SimpleMaster({
  model, action, searchParams,
}: {
  model: SimpleModel;
  action: (prev: Result, data: FormData) => Promise<Result>;
  searchParams: SP;
}) {
  const cfg = SIMPLE[model];
  const { user } = await requirePermission(`${cfg.permission}.view`);
  const perms = user.role.permissions;
  const canCreate = can(perms, `${cfg.permission}.create`);
  const canUpdate = can(perms, `${cfg.permission}.update`);
  const canDelete = can(perms, `${cfg.permission}.delete`);

  const { q, page, edit } = readParams(await searchParams);
  const total = await countSimple(model, q);
  const info = pageInfo(total, page);
  const rows = await listSimple(model, q, info.skip, info.take);
  const editing = edit && canUpdate ? await getSimple(model, edit) : null;

  return (
    <div className="flex flex-col gap-4">
      {(canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="mb-2 font-bold">{editing ? `Ubah ${cfg.label}` : `Tambah ${cfg.label}`}</h2>
          <ActionForm action={action} label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="flex flex-wrap gap-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <input name="name" defaultValue={editing?.name ?? ""} placeholder="Nama"
                aria-label="Nama" maxLength={60} className="rounded border p-2" />
              <input name="description" defaultValue={editing?.description ?? ""} placeholder="Keterangan"
                aria-label="Keterangan" maxLength={200} className="w-80 rounded border p-2" />
            </div>
          </ActionForm>
          {editing && <Link href={cfg.path} className="mt-2 inline-block underline">Batal ubah</Link>}
        </section>
      )}

      <DataTable
        basePath={cfg.path}
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        columns={[
          { header: "Nama", cell: (r) => (r.active ? r.name : `${r.name} (nonaktif)`) },
          { header: "Keterangan", cell: (r) => r.description ?? "-" },
          {
            header: "Aksi",
            cell: (r) => (
              <div className="flex flex-wrap items-center gap-3">
                {canUpdate && <Link href={`${cfg.path}?edit=${r.id}`} className="underline">Ubah</Link>}
                {canUpdate && (
                  <ActionForm action={action} label={r.active ? "Nonaktifkan" : "Aktifkan"}>
                    <input type="hidden" name="intent" value="toggle" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
                {canDelete && (
                  <ActionForm action={action} label="Hapus">
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}