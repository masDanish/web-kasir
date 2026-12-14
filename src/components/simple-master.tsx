import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { countSimple, listSimple, SIMPLE, type SimpleModel } from "@/lib/core/simple-master";

type Action = (
  prev: import("@/components/action-form").Result,
  data: FormData,
) => Promise<import("@/components/action-form").Result>;

export async function SimpleMaster({
  model,
  action,
  searchParams,
}: {
  model: SimpleModel;
  action: Action;
  searchParams: SP;
}) {
  const cfg = SIMPLE[model];
  const { user } = await requirePermission(`${cfg.permission}.view`);
  const perms = user.role.permissions;
  const canCreate = can(perms, `${cfg.permission}.create`);
  const canUpdate = can(perms, `${cfg.permission}.update`);
  const canDelete = can(perms, `${cfg.permission}.delete`);
  const { q, page } = readParams(await searchParams);
  const total = await countSimple(model, q);
  const info = await pageInfo(total, page);
  const rows = await listSimple(model, q, info.skip, info.take);

  return (
    <DataTable
      basePath={cfg.path}
      q={q}
      total={total}
      current={info.current}
      pages={info.pages}
      rows={rows}
      action={canCreate ? <AddLink href={`${cfg.path}/tambah`} label={`Tambah ${cfg.label}`} /> : null}
      columns={[
        { header: "Nama", cell: (r) => r.name },
        { header: "Keterangan", cell: (r) => <span className="ipos-muted">{r.description || "—"}</span> },
        {
          header: "Status",
          className: "ipos-status-column",
          cell: (r) => (
            <div className="ipos-status-cell">
              <StatusBadge active={r.active} />
              {canUpdate && (
                <ActionForm
                  action={action}
                  label={r.active ? "Nonaktifkan" : "Aktifkan"}
                  switchToggle
                  active={r.active}
                >
                  <input type="hidden" name="intent" value="toggle" />
                  <input type="hidden" name="id" value={r.id} />
                </ActionForm>
              )}
            </div>
          ),
        },
        {
          header: "Aksi",
          className: "text-right",
          cell: (r) => (
            <RowActions>
              {canUpdate && <EditLink href={`${cfg.path}/${r.id}/edit`} label={`Ubah ${r.name}`} />}
              {canDelete && (
                <ActionForm action={action} label="Hapus" iconOnly itemKind={cfg.label} itemName={r.name}>
                  <input type="hidden" name="intent" value="delete" />
                  <input type="hidden" name="id" value={r.id} />
                </ActionForm>
              )}
            </RowActions>
          ),
        },
      ]}
    />
  );
}
