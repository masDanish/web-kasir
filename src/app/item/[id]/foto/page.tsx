import Link from "next/link";
import { Skeleton } from "@/components/skeleton";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { ItemImage } from "@/components/item-image";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

type P = Promise<{ id: string }>;

async function Isi({ params }: { params: P }) {
  const { user } = await requirePermission("item.view");
  const canUpdate = can(user.role.permissions, "item.update");
  const n = Number((await params).id);
  const item =
    Number.isInteger(n) && n > 0
      ? await prisma.item.findUnique({
          where: { id: n },
          include: { image: { select: { updatedAt: true, mime: true } } },
        })
      : null;
  if (!item) notFound();
  const version = item.image ? item.image.updatedAt.getTime() : null;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="ipos-card">
        <div className="ipos-card-title">
          Gambar saat ini · {item.code} {item.name}
        </div>
        <div className="ipos-card-body flex flex-col items-start gap-3">
          <ItemImage itemId={item.id} version={version} name={item.name} size={240} />
          <p className="ipos-muted text-xs">{item.image ? `Format ${item.image.mime}` : "Item ini belum bergambar."}</p>
          {canUpdate && item.image && (
            <ActionForm action={submit} label="Hapus gambar">
              <input type="hidden" name="intent" value="delete" />
              <input type="hidden" name="itemId" value={item.id} />
            </ActionForm>
          )}
        </div>
      </section>

      {canUpdate && (
        <section className="ipos-card">
          <div className="ipos-card-title">{item.image ? "Ganti gambar" : "Unggah gambar"}</div>
          <div className="ipos-card-body">
            <ActionForm action={submit} label="Unggah gambar">
              <input type="hidden" name="intent" value="upload" />
              <input type="hidden" name="itemId" value={item.id} />
              <label className="ipos-field">
                File gambar (JPEG, PNG, atau WebP, maksimal 300 KB)
                <input name="image" type="file" accept="image/jpeg,image/png,image/webp" />
              </label>
            </ActionForm>
            <p className="ipos-muted mt-3 text-xs">
              Gambar tampil di daftar item dan pada layar transaksi. Format dicek dari isi file; SVG ditolak karena bisa
              memuat skrip.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}

async function Heading({ params }: { params: P }) {
  await requirePermission("item.view");
  void (await params);
  return (
    <Link href="/item" className="ipos-btn">
      Kembali ke daftar
    </Link>
  );
}

export default function Page({ params }: { params: P }) {
  return (
    <AppShell
      active="/item"
      title="Gambar Item"
      description="Foto item yang tampil saat transaksi."
      actions={
        <Suspense fallback={null}>
          <Heading params={params} />
        </Suspense>
      }
    >
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
