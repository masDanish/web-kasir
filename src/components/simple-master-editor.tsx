import Link from "next/link";
import { ArrowLeft, Tag } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { requirePermission } from "@/lib/core/auth";
import { getSimple, SIMPLE, type SimpleModel } from "@/lib/core/simple-master";
import type { Result } from "@/components/action-form";

export async function SimpleMasterEditor({
  model,
  id,
  action,
}: {
  model: SimpleModel;
  id?: number;
  action: (prev: Result, data: FormData) => Promise<Result>;
}) {
  const cfg = SIMPLE[model];
  const mode = id ? "edit" : "create";
  await requirePermission(`${cfg.permission}.${mode === "edit" ? "update" : "create"}`);
  const row = id ? await getSimple(model, id) : null;

  if (id && !row) {
    return (
      <AppShell active={cfg.path} title="Data tidak ditemukan">
        <div className="ipos-card ipos-card-body">
          Data yang ingin diubah tidak ditemukan.{" "}
          <Link className="ipos-link" href={cfg.path}>
            Kembali ke daftar
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      active={cfg.path}
      title={`${id ? "Edit" : "Tambah"} ${cfg.label}`}
      description={`${id ? "Perbarui informasi" : "Lengkapi informasi"} ${cfg.label.toLowerCase()} pada formulir berikut.`}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <Link href={cfg.path} className="ipos-back-link">
          <ArrowLeft size={15} /> Kembali ke daftar {cfg.label}
        </Link>
        <section className="ipos-card">
          <div className="ipos-form-head">
            <div className="ipos-form-head-icon">
              <Tag size={18} />
            </div>
            <div>
              <h2>Informasi {cfg.label}</h2>
              <p>Kolom bertanda * wajib diisi.</p>
            </div>
          </div>
          <div className="ipos-card-body">
            <ActionForm action={action} successHref={cfg.path} label={id ? "Simpan perubahan" : "Simpan data"}>
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={row?.id ?? ""} />
              <div className="ipos-form-grid">
                <Field label="Nama *">
                  <input
                    name="name"
                    defaultValue={row?.name ?? ""}
                    placeholder={`Masukkan nama ${cfg.label.toLowerCase()}`}
                    maxLength={60}
                    required
                    className={inputClass}
                  />
                </Field>
                <Field label="Keterangan">
                  <input
                    name="description"
                    defaultValue={row?.description ?? ""}
                    placeholder="Tambahkan keterangan (opsional)"
                    maxLength={200}
                    className={inputClass}
                  />
                </Field>
              </div>
            </ActionForm>
          </div>
        </section>
        <p className="ipos-muted text-xs">Data akan tersimpan pada cabang yang sedang aktif.</p>
      </div>
    </AppShell>
  );
}
