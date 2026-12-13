import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { EditLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { DEFAULT_DISPLAY, type DisplayState } from "@/lib/pos/display-layout";
import { listDisplayTypes } from "@/lib/pos/display-types";
import { readPosSettings } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";
import { DisplayScreen } from "../../display/screen";
import { submitDisplay } from "./actions";

const SAMPLE: DisplayState = {
  kind: "cart",
  active: 1,
  total: "23000",
  lines: [
    { name: "Contoh barang satu", qty: "2", unit: "pcs", price: "4000", net: "8000" },
    { name: "Contoh barang dua", qty: "3", unit: "pcs", price: "5000", net: "15000" },
  ],
};

async function Isi() {
  const { user, branch } = await requirePermission("kasirset.view");
  const perms = user.role.permissions;
  const { displayType } = await readPosSettings(prisma, branch.id);
  const custom = await listDisplayTypes(prisma);
  const current = custom.some((t) => t.id === displayType) ? displayType : DEFAULT_DISPLAY.id;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <Link href="/kasir/pengaturan" className="ipos-back-link">
          <ArrowLeft size={15} /> Kembali ke Pengaturan Kasir
        </Link>
        {can(perms, "kasirset.create") && (
          <Link href="/kasir/pengaturan/display/baru" className="ipos-btn ipos-btn-primary">
            <Plus size={15} /> Tambah tipe
          </Link>
        )}
      </div>
      <div className="ipos-display-list">
        {[DEFAULT_DISPLAY, ...custom].map((t) => (
          <section key={t.id} className="ipos-card">
            <div className="ipos-card-body flex flex-col gap-3">
              <div className="ipos-display-preview">
                <DisplayScreen state={SAMPLE} type={t} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <b>{t.name}</b>
                  <p className="ipos-muted">
                    {t.rows} baris x {t.cols} karakter{t.id === current ? ` · dipakai ${branch.name}` : ""}
                  </p>
                </div>
                {t.id !== "" && (
                  <RowActions>
                    {can(perms, "kasirset.update") && <EditLink href={`/kasir/pengaturan/display/${t.id}/ubah`} />}
                    {can(perms, "kasirset.delete") && (
                      <ActionForm action={submitDisplay} label="Hapus" iconOnly itemKind="Tipe layar" itemName={t.name}>
                        <input type="hidden" name="intent" value="delete" />
                        <input type="hidden" name="id" value={t.id} />
                      </ActionForm>
                    )}
                  </RowActions>
                )}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/kasir/pengaturan"
      title="Tipe Layar Pelanggan"
      description="Ukuran dan teks customer display. Daftar ini berlaku untuk semua cabang; tipe yang dipakai dipilih di Pengaturan Kasir."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
