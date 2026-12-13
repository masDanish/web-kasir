import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Copy } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { AddLink } from "@/components/page-intro";
import { EditLink, IconLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { PRESETS, type LabelSize } from "@/lib/label/label";
import { toSize } from "@/lib/label/label-items";
import { hapusUkuran } from "../actions";

const mm = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: 2 });

async function Isi() {
  const { user } = await requirePermission("label.view");
  const allow = (p: string) => can(user.role.permissions, `label.${p}`);
  const own = await prisma.labelTemplate.findMany({ orderBy: { name: "asc" } });
  const rows: { id: number | null; copy: string; size: LabelSize }[] = [
    ...own.map((t) => ({ id: t.id, copy: `u${t.id}`, size: toSize(t) })),
    ...PRESETS.map((size, i) => ({ id: null, copy: `c${i}`, size })),
  ];
  return (
    <div className="flex flex-col gap-5">
      <Link href="/label" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke cetak barcode
      </Link>
      <section className="ipos-card ipos-card-body flex flex-col gap-4">
        {allow("create") && (
          <div className="ipos-table-toolbar">
            <div className="ipos-table-toolbar-end">
              <AddLink href="/label/ukuran/baru" label="Tambah Ukuran" />
            </div>
          </div>
        )}
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Ukuran label">
            <thead>
              <tr>
                <th>Nama</th>
                <th>Kertas</th>
                <th>Label (mm)</th>
                <th>Susunan</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id, copy, size: t }) => (
                <tr key={copy}>
                  <td>
                    {t.name}
                    {id === null && <small className="ipos-muted block">contoh bawaan</small>}
                  </td>
                  <td>
                    {t.paper === "ROLL" ? "Rol" : "Lembar"} {mm(t.pageWidth)} x {mm(t.pageHeight)} mm
                  </td>
                  <td>
                    {mm(t.width)} x {mm(t.height)}
                  </td>
                  <td>
                    {t.paper === "ROLL"
                      ? `${t.columns} kolom`
                      : `${t.columns} x ${t.rows} = ${t.columns * t.rows} label per lembar`}
                  </td>
                  <td>
                    <RowActions>
                      {allow("create") && (
                        <IconLink href={`/label/ukuran/baru?dari=${copy}`} label={`Salin ${t.name}`}>
                          <Copy size={14} />
                        </IconLink>
                      )}
                      {id !== null && allow("update") && (
                        <EditLink href={`/label/ukuran/${id}/ubah`} label={`Ubah ${t.name}`} />
                      )}
                      {id !== null && allow("delete") && (
                        <ActionForm
                          action={hapusUkuran}
                          label="Hapus"
                          iconOnly
                          itemKind="Ukuran label"
                          itemName={t.name}
                        >
                          <input type="hidden" name="id" value={id} />
                        </ActionForm>
                      )}
                    </RowActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ipos-muted">Contoh bawaan tidak bisa diubah. Salin dulu, lalu sesuaikan dengan kertas Anda.</p>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell active="/label" title="Ukuran Label" description="Rancang ukuran kertas dan isi label barcode.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
