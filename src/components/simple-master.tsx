import Link from "next/link";
import { Plus, Pencil } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { can, requirePermission } from "@/lib/auth";
import { pageInfo, readParams, type SP } from "@/lib/paging";
import { countSimple, listSimple, SIMPLE, type SimpleModel } from "@/lib/simple-master";

export async function SimpleMaster({ model, action, searchParams }: { model: SimpleModel; action: (prev: import("@/components/action-form").Result, data: FormData) => Promise<import("@/components/action-form").Result>; searchParams: SP }) {
 const cfg=SIMPLE[model]; const {user}=await requirePermission(`${cfg.permission}.view`); const perms=user.role.permissions;
 const canCreate=can(perms,`${cfg.permission}.create`), canUpdate=can(perms,`${cfg.permission}.update`), canDelete=can(perms,`${cfg.permission}.delete`);
 const {q,page}=readParams(await searchParams); const total=await countSimple(model,q); const info=pageInfo(total,page); const rows=await listSimple(model,q,info.skip,info.take);
 return <div className="flex flex-col gap-5">
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
   <div><p className="text-sm font-semibold text-slate-800">Kelola {cfg.label}</p><p className="mt-1 text-xs text-slate-500">Atur data {cfg.label.toLowerCase()} untuk menjaga konsistensi transaksi.</p></div>
   {canCreate&&<Link href={`${cfg.path}/tambah`} className="ipos-btn ipos-btn-primary"><Plus size={16}/> Tambah {cfg.label}</Link>}
  </div>
  <DataTable basePath={cfg.path} q={q} total={total} current={info.current} pages={info.pages} rows={rows} toolbar={<span className="text-xs font-medium text-slate-500">{total.toLocaleString("id-ID")} data</span>} columns={[
   {header:"Nama",cell:r=><div className="font-semibold text-slate-800">{r.name}</div>},
   {header:"Keterangan",cell:r=><span className="text-slate-500">{r.description||"—"}</span>},
   {header:"Status",className:"ipos-status-column",cell:r=><div className="ipos-status-cell ipos-status-inline"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${r.active?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-500"}`}><i className={`h-1.5 w-1.5 rounded-full ${r.active?"bg-emerald-500":"bg-slate-400"}`}/>{r.active?"Aktif":"Nonaktif"}</span>{canUpdate&&<ActionForm action={action} label={r.active?"Nonaktifkan":"Aktifkan"} switchToggle active={r.active}><input type="hidden" name="intent" value="toggle"/><input type="hidden" name="id" value={r.id}/></ActionForm>}</div>},
   {header:"Aksi",className:"text-right",cell:r=><div className="flex items-center justify-end gap-1.5">
    {canUpdate&&<Link aria-label={`Edit ${r.name}`} title="Edit" href={`${cfg.path}/${r.id}/edit`} className="ipos-icon-btn ipos-table-action-button"><Pencil size={14}/></Link>}
    {canDelete&&<ActionForm action={action} label="Hapus" iconOnly><input type="hidden" name="intent" value="delete"/><input type="hidden" name="id" value={r.id}/></ActionForm>}
   </div>}
  ]}/>
 </div>;
}
