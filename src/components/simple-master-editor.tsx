import Link from "next/link";
import { ArrowLeft, Tag } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { requirePermission } from "@/lib/auth";
import { getSimple, SIMPLE, type SimpleModel } from "@/lib/simple-master";
import type { Result } from "@/components/action-form";

export async function SimpleMasterEditor({model, id, action}:{model:SimpleModel;id?:number;action:(prev:Result,data:FormData)=>Promise<Result>}) {
 const cfg=SIMPLE[model]; const mode=id?"edit":"create"; await requirePermission(`${cfg.permission}.${mode==="edit"?"update":"create"}`);
 const row=id?await getSimple(model,id):null; if(id&&!row) return <AppShell active={cfg.path} title="Data tidak ditemukan"><div className="ipos-card ipos-card-body">Data yang ingin diubah tidak ditemukan. <Link className="text-blue-700 underline" href={cfg.path}>Kembali ke daftar</Link></div></AppShell>;
 return <AppShell active={cfg.path} title={`${id?"Edit":"Tambah"} ${cfg.label}`} description={`${id?"Perbarui informasi":"Lengkapi informasi"} ${cfg.label.toLowerCase()} pada formulir berikut.`}>
  <div className="mx-auto max-w-3xl">
   <Link href={cfg.path} className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={15}/> Kembali ke daftar {cfg.label}</Link>
   <section className="ipos-card overflow-hidden">
    <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-5"><div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-100 text-blue-700"><Tag size={18}/></div><div><h2 className="text-sm font-bold text-slate-800">Informasi {cfg.label}</h2><p className="mt-1 text-xs text-slate-500">Kolom bertanda * wajib diisi.</p></div></div>
    <div className="p-6"><ActionForm action={action} successHref={cfg.path} label={id?"Simpan perubahan":"Simpan data"}>
     <input type="hidden" name="intent" value="save"/><input type="hidden" name="id" value={row?.id??""}/>
     <div className="grid gap-5 md:grid-cols-2">
      <Field label="Nama *"><input name="name" defaultValue={row?.name??""} placeholder={`Masukkan nama ${cfg.label.toLowerCase()}`} maxLength={60} required className={inputClass}/></Field>
      <Field label="Keterangan"><input name="description" defaultValue={row?.description??""} placeholder="Tambahkan keterangan (opsional)" maxLength={200} className={inputClass}/></Field>
     </div>
    </ActionForm></div>
   </section>
   <p className="mt-3 text-xs text-slate-500">Data akan tersimpan pada cabang yang sedang aktif.</p>
  </div>
 </AppShell>;
}
