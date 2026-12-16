import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { EmptyRow } from "@/components/list-parts";
import { RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { MAX_VALID_DAYS, readPointRule } from "@/lib/points/points";
import { simpanAturan, simpanHadiah, ubahHadiah } from "../actions";
import { poin, ruleText } from "../text";
import { RewardForm } from "./reward-form";

async function Isi() {
  const { user } = await requirePermission("poin.view");
  const canEdit = can(user.role.permissions, "poin.update");
  const rule = await readPointRule(prisma);
  const rewards = await prisma.pointReward.findMany({
    include: { itemUnit: { include: { unit: true, item: { select: { code: true, name: true, active: true } } } } },
    orderBy: [{ points: "asc" }, { id: "asc" }],
  });
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card max-w-3xl">
        <div className="ipos-card-title">Aturan poin</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <p>{ruleText(rule)}</p>
          {canEdit && (
            <ActionForm action={simpanAturan} label="Simpan aturan">
              <fieldset key={JSON.stringify(rule)} className="flex flex-col gap-4">
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="active" defaultChecked={rule.active} /> Belanja pelanggan terdaftar
                  menghasilkan poin
                </label>
                <div className="ipos-form-grid">
                  <Field label="Nilai belanja untuk 1 poin (Rp)">
                    <input
                      name="earnPer"
                      inputMode="decimal"
                      maxLength={14}
                      autoComplete="off"
                      defaultValue={rule.earnPer}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Nilai 1 poin saat membayar di kasir (Rp)">
                    <input
                      name="payValue"
                      inputMode="decimal"
                      maxLength={14}
                      autoComplete="off"
                      defaultValue={rule.payValue}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Masa berlaku poin (hari, 0 = tidak hangus)">
                    <input
                      name="validDays"
                      type="number"
                      min={0}
                      max={MAX_VALID_DAYS}
                      defaultValue={rule.validDays ?? 0}
                      className={inputClass}
                    />
                  </Field>
                </div>
                <div className="ipos-form-grid">
                  {(
                    [
                      ["earnFrom", "Masa pengumpulan dari"],
                      ["earnTo", "Masa pengumpulan sampai"],
                      ["redeemFrom", "Masa tukar barang dari"],
                      ["redeemTo", "Masa tukar barang sampai"],
                    ] as const
                  ).map(([name, label]) => (
                    <Field key={name} label={label}>
                      <input name={name} type="date" defaultValue={rule[name] ?? ""} className={inputClass} />
                    </Field>
                  ))}
                </div>
                <p className="ipos-muted">
                  Tanggal yang kosong berarti tanpa batas. Masa berlaku dihitung dari tanggal tiap transaksi; poin yang
                  lebih dulu hangus dipakai lebih dulu, dan poin dari koreksi tidak hangus.
                </p>
                <p className="ipos-muted">
                  Isi nilai bayar 0 bila poin hanya boleh ditukar barang. Aturan berlaku untuk semua cabang dan tidak
                  mengubah poin dari transaksi yang sudah lewat.
                </p>
              </fieldset>
            </ActionForm>
          )}
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Hadiah yang bisa ditukar</div>
        <div className="ipos-card-body flex flex-col gap-4">
          {canEdit && <RewardForm save={simpanHadiah} />}
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Hadiah">
              <thead>
                <tr>
                  <th>Barang</th>
                  <th>Satuan</th>
                  <th className="text-right">Poin</th>
                  <th>Status</th>
                  {canEdit && <th className="text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {rewards.length === 0 && (
                  <EmptyRow span={canEdit ? 5 : 4}>
                    Belum ada hadiah.{canEdit && " Cari barang di atas, lalu isi poinnya."}
                  </EmptyRow>
                )}
                {rewards.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.itemUnit.item.name}
                      <small className="ipos-muted block">
                        {r.itemUnit.item.code}
                        {!r.itemUnit.item.active && " (item nonaktif)"}
                      </small>
                    </td>
                    <td>{r.itemUnit.unit.name}</td>
                    <td className="num">{poin(r.points)}</td>
                    <td>
                      <div className="ipos-status-cell">
                        <StatusBadge active={r.active} />
                        {canEdit && (
                          <ActionForm
                            action={ubahHadiah}
                            label={r.active ? "Nonaktifkan" : "Aktifkan"}
                            switchToggle
                            active={r.active}
                          >
                            <input type="hidden" name="id" value={r.id} />
                          </ActionForm>
                        )}
                      </div>
                    </td>
                    {canEdit && (
                      <td>
                        <RowActions>
                          <ActionForm
                            action={ubahHadiah}
                            label="Hapus"
                            iconOnly
                            itemKind="Hadiah"
                            itemName={r.itemUnit.item.name}
                          >
                            <input type="hidden" name="intent" value="delete" />
                            <input type="hidden" name="id" value={r.id} />
                          </ActionForm>
                        </RowActions>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/poin/aturan"
      title="Aturan Poin & Hadiah"
      description="Cara pelanggan mendapat poin, nilainya di kasir, dan barang yang bisa ditukar."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
