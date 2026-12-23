import { FormTabs } from "@/components/form-tabs";
import { NAVIGATION } from "@/components/navigation";
import {
  dateLimit,
  DATE_MENUS,
  LIMIT_GROUPS,
  MENU_GROUPS,
  menuLimit,
  START_CASHIER,
  type RoleRights,
} from "@/lib/core/limits";
import { ACTIONS, MENUS } from "@/lib/core/permissions";

const ACTION_LABEL: Record<string, string> = { view: "Buka", create: "Baru", update: "Ubah", delete: "Hapus" };
/** Hak tanpa menu sendiri. */
const EXTRA_LABEL: Record<string, string> = {
  hargajual: "Ubah harga dan diskon saat menjual",
  limitkredit: "Izinkan melewati limit kredit",
  terimatransfer: "Terima kiriman antar cabang",
  tukarpoin: "Tukar poin dengan barang",
};
type Module = { title: string; rows: { key: string; label: string }[] };
/** Modul dikelompokkan seperti menu samping; namanya nama menunya. */
const MODULES: Module[] = (() => {
  const left = new Set(MENUS);
  const groups = NAVIGATION.map((g) => ({
    title: g.title,
    rows: g.links.flatMap((l) => {
      const key = l.permission?.split(".")[0];
      return key && left.delete(key) ? [{ key, label: l.label }] : [];
    }),
  })).filter((g) => g.rows.length > 0);
  return [...groups, { title: "Hak khusus", rows: [...left].map((key) => ({ key, label: EXTRA_LABEL[key] ?? key })) }];
})();
const OWN_TAB = ["Master Data", "Laporan", "Pengaturan", "Hak khusus"];

function Allow({ rights, limit, label }: { rights?: RoleRights; limit: string; label: string }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" name="allow" value={limit} defaultChecked={!rights?.limits.includes(limit)} />
      {label}
    </label>
  );
}

/** Tabel hak per menu. dates = tambah kolom "Ubah tanggal" (Kunci No & Tgl di iPOS). */
function Rights({ rights, modules, dates = false }: { rights?: RoleRights; modules: Module[]; dates?: boolean }) {
  return (
    <div className="ipos-table-wrap ipos-table-scroll">
      <table className="ipos-table" aria-label="Hak akses">
        <thead>
          <tr>
            <th>Modul</th>
            {ACTIONS.map((a) => (
              <th key={a} className="text-center">
                {ACTION_LABEL[a]}
              </th>
            ))}
            {dates && <th className="text-center">Ubah tanggal</th>}
          </tr>
        </thead>
        {modules.map((g) => (
          <tbody key={g.title}>
            <tr>
              <th colSpan={ACTIONS.length + (dates ? 2 : 1)}>{g.title}</th>
            </tr>
            {g.rows.map((m) => (
              <tr key={m.key}>
                <td className="font-semibold">{m.label}</td>
                {ACTIONS.map((a) => (
                  <td key={a} className="text-center">
                    <input
                      type="checkbox"
                      name="permission"
                      value={`${m.key}.${a}`}
                      aria-label={`${m.label}: ${ACTION_LABEL[a]}`}
                      defaultChecked={rights?.permissions.includes(`${m.key}.${a}`)}
                    />
                  </td>
                ))}
                {dates && (
                  <td className="text-center">
                    {DATE_MENUS.includes(m.key) ? (
                      <input
                        type="checkbox"
                        name="allow"
                        value={dateLimit(m.key)}
                        aria-label={`${m.label}: ubah tanggal`}
                        defaultChecked={!rights?.limits.includes(dateLimit(m.key))}
                      />
                    ) : (
                      "-"
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

const of = (...titles: string[]) => MODULES.filter((g) => titles.includes(g.title));

/** Isian Kelompok Akses User, tabnya seperti di iPOS. role kosong = role baru: tanpa hak, tanpa batasan. */
export function RoleFields({
  role,
  accounts,
}: {
  role?: RoleRights & { id: number; name: string; ledgerAccounts: number[] };
  accounts: { id: number; code: string; name: string }[]; // hanya akun yang boleh diberikan pelaku
}) {
  return (
    <div className="flex w-full flex-col gap-4">
      <input type="hidden" name="id" value={role?.id ?? 0} />
      <input type="hidden" name="limitsForm" value="1" />
      <label className="ipos-field">
        Nama kelompok *
        <input name="name" defaultValue={role?.name} placeholder="Contoh: Kasir" maxLength={60} required />
      </label>
      <FormTabs
        label="Bagian hak akses"
        tabs={[
          { title: "Master Data", content: <Rights rights={role} modules={of("Master Data")} /> },
          {
            title: "Transaksi",
            content: (
              <div className="flex flex-col gap-3">
                <p className="ipos-muted">
                  Tanpa centang Ubah tanggal, transaksi hanya bisa bertanggal hari ini. Nomornya selalu otomatis.
                </p>
                <Rights rights={role} modules={MODULES.filter((g) => !OWN_TAB.includes(g.title))} dates />
              </div>
            ),
          },
          { title: "Laporan", content: <Rights rights={role} modules={of("Laporan")} /> },
          {
            title: "Tampilan Menu",
            content: (
              <div className="flex flex-col gap-4">
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="startCashier" defaultChecked={role?.limits.includes(START_CASHIER)} />
                  Langsung tampil layar kasir sesudah login (perlu hak Kasir: Baru)
                </label>
                <fieldset className="flex flex-col gap-3">
                  <legend className="ipos-section-title">Tampilkan kelompok menu</legend>
                  <p className="ipos-muted">
                    Hanya menyembunyikan menunya. Yang menentukan boleh atau tidaknya sebuah halaman tetap hak di tab
                    lain.
                  </p>
                  <div className="grid gap-2 md:grid-cols-2">
                    {MENU_GROUPS.map((g) => (
                      <Allow key={g} rights={role} limit={menuLimit(g)} label={g} />
                    ))}
                  </div>
                </fieldset>
              </div>
            ),
          },
          {
            title: "Pengaturan dan Lainnya",
            content: (
              <div className="flex flex-col gap-5">
                {LIMIT_GROUPS.map((g) => (
                  <fieldset key={g.title} className="flex flex-col gap-3">
                    <legend className="ipos-section-title">{g.title}</legend>
                    {g.note && <p className="ipos-muted">{g.note}</p>}
                    <div className="grid gap-2 md:grid-cols-2">
                      {g.items.map((i) => (
                        <Allow key={i.key} rights={role} limit={i.key} label={i.label} />
                      ))}
                    </div>
                  </fieldset>
                ))}
                <Rights rights={role} modules={of("Pengaturan", "Hak khusus")} />
              </div>
            ),
          },
          {
            title: "Akses Akun Buku Besar",
            content: (
              <fieldset className="flex flex-col gap-3">
                <legend className="ipos-section-title">Akun yang boleh dibuka di Buku Besar</legend>
                <p className="ipos-muted">
                  Tanpa centang berarti semua akun. Hanya membatasi Laporan Buku Besar, bukan jurnal atau laporan lain.
                </p>
                <div className="grid max-h-96 gap-2 overflow-y-auto md:grid-cols-2">
                  {accounts.map((a) => (
                    <label key={a.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="ledgerAccount"
                        value={a.id}
                        defaultChecked={role?.ledgerAccounts.includes(a.id)}
                      />
                      {a.code} {a.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            ),
          },
        ]}
      />
    </div>
  );
}
