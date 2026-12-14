import { EmptyRow } from "@/components/list-parts";
import { can, requirePermission } from "@/lib/core/auth";
import { waktu } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { KINDS, type Kind, type Source } from "@/lib/import/fields";
import { ImportForm } from "./import-form";

/** Isi halaman import, dipakai Import Excel dan Import iPos 3.x. Riwayatnya menurut sumbernya masing-masing. */
export async function ImportContent({ source }: { source: Source }) {
  const { user, branch } = await requirePermission("import.view");
  const permissions = user.role.permissions;
  const kinds = (Object.keys(KINDS) as Kind[])
    .filter((kind) => can(permissions, `${kind}.create`))
    .map((kind) => ({ kind, canUpdate: can(permissions, `${kind}.update`) }));
  const history = await prisma.importBatch.findMany({
    where: { source },
    include: { user: { select: { username: true } } },
    orderBy: { id: "desc" },
    take: 20,
  });
  return (
    <div className="flex flex-col gap-5">
      {can(permissions, "import.create") && kinds.length > 0 ? (
        <ImportForm kinds={kinds} source={source} />
      ) : (
        <section className="ipos-card ipos-card-body">Anda hanya punya hak melihat riwayat import.</section>
      )}
      <section className="ipos-card">
        <div className="ipos-card-title">20 import terakhir</div>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Riwayat import">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Data</th>
                <th>Berkas</th>
                <th className="num">Baru</th>
                <th className="num">Diperbarui</th>
                <th className="num">Dilewati</th>
                <th>Oleh</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <EmptyRow span={7}>Belum ada import yang tersimpan.</EmptyRow>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td>{waktu(h.createdAt, branch.timezone)}</td>
                    <td>{KINDS[h.kind as Kind] ?? h.kind}</td>
                    <td style={{ overflowWrap: "anywhere" }}>{h.fileName}</td>
                    <td className="num">{h.created.toLocaleString("id-ID")}</td>
                    <td className="num">{h.updated.toLocaleString("id-ID")}</td>
                    <td className="num">{h.skipped.toLocaleString("id-ID")}</td>
                    <td>{h.user.username}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
