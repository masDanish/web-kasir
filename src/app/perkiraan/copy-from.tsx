import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { copyFrom } from "./actions";

/** Salin Setting Perkiraan dari cabang lain yang boleh dibuka pengguna ini. */
export async function CopyFrom() {
  const { user, branch } = await requirePermission("perkiraan.update");
  const links = await prisma.userBranch.findMany({
    where: { userId: user.id, branchId: { not: branch.id } },
    include: { branch: { select: { id: true, name: true } } },
    orderBy: { branch: { name: "asc" } },
  });
  if (links.length === 0) return null;
  return (
    <section className="ipos-card ipos-card-body mb-5">
      <ActionForm action={copyFrom} label="Salin pengaturan">
        <h2 className="ipos-section-title">Salin dari cabang lain</h2>
        <div className="ipos-form-grid w-full">
          <label className="ipos-field">
            Cabang asal
            <select name="from" defaultValue="">
              <option value="">Pilih cabang</option>
              {links.map((l) => (
                <option key={l.branch.id} value={l.branch.id}>
                  {l.branch.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field">
            Yang disalin
            <select name="mode" defaultValue="kosong">
              <option value="kosong">Hanya yang masih kosong di cabang ini</option>
              <option value="semua">Semua, akun yang sudah terpilih diganti</option>
            </select>
          </label>
        </div>
      </ActionForm>
    </section>
  );
}
