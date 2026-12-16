import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { Fact, Info } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { rp, tanggal } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { defaultCode, TAX_CODES } from "@/lib/sales/tax-invoice";
import { pageId } from "../../../pembelian/editor-data";
import { simpanNomorPajak } from "../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { branch } = await requirePermission("fakturpajak.update");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: { in: ["SALE", "POS_SALE"] }, status: "POSTED", tax: { gt: 0 } },
    include: { customer: { select: { name: true } } },
  });
  if (!d) notFound();
  const auto = defaultCode(d.taxRate);
  return (
    <div className="flex flex-col gap-5">
      <Link href="/penjualan/faktur-pajak" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke faktur pajak keluaran
      </Link>
      <section className="ipos-card max-w-3xl">
        <div className="ipos-card-title">{d.number}</div>
        <div className="ipos-card-body flex flex-col gap-5">
          <Info>
            <Fact label="Pelanggan">{d.customer?.name ?? "Umum"}</Fact>
            <Fact label="Tanggal">{tanggal(d.date, branch.timezone)}</Fact>
            <Fact label="DPP">{rp(d.total.sub(d.tax).sub(d.otherCost).sub(d.rounding))}</Fact>
            <Fact label="PPN">{rp(d.tax)}</Fact>
          </Info>
          <ActionForm key={`${d.taxInvoiceNo}-${d.taxCode}`} action={simpanNomorPajak} label="Simpan">
            <input type="hidden" name="id" value={d.id} />
            <div className="ipos-form-grid w-full">
              <Field label="Nomor seri faktur pajak">
                <input
                  name="taxInvoiceNo"
                  defaultValue={d.taxInvoiceNo ?? ""}
                  maxLength={30}
                  inputMode="numeric"
                  autoComplete="off"
                  className={inputClass}
                />
              </Field>
              <Field label="Kode transaksi">
                <select name="taxCode" defaultValue={d.taxCode ?? ""} className={inputClass}>
                  <option value="">Menurut tarifnya ({auto})</option>
                  {Object.entries(TAX_CODES).map(([code, label]) => (
                    <option key={code} value={code}>
                      {code} {label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </ActionForm>
          <p className="ipos-muted">
            Nomor seri didapat dari Coretax sesudah fakturnya diunggah. Mengisinya tidak mengubah nilai faktur dan
            jurnalnya.
          </p>
        </div>
      </section>
    </div>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/penjualan/faktur-pajak" title="Nomor Faktur Pajak">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
