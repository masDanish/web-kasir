// Bukti kas (masuk, keluar, transfer) dan bukti pelunasan hutang dan piutang. Halaman cetak tiap jenis hanya membungkus ini.
import { notFound } from "next/navigation";
import { DocPrint, Party, paperOf, PrintNote, PrintSign, printedText, Terbilang } from "@/components/doc-print";
import type { CashType } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import type { Side } from "@/lib/accounting/settlement";
import { requirePermission } from "@/lib/core/auth";
import { rp, tanggal } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { methodText } from "@/lib/pos/shift";
import { pageId } from "../pembelian/editor-data";
import { CASH_PAGE } from "./cash-kinds";
import { SETTLE } from "./sides";

export type PrintParams = Promise<{ id: string }>;
export type PrintSearch = Promise<{ kertas?: string | string[] }>;

const CASH_TITLE: Record<CashType, string> = {
  IN: "Bukti Kas Masuk",
  OUT: "Bukti Kas Keluar",
  TRANSFER: "Bukti Kas Transfer",
};
const CASH_SIGN: Record<CashType, string[]> = {
  IN: ["Diterima oleh", "Disetor oleh", "Mengetahui"],
  OUT: ["Dibayar oleh", "Diterima oleh", "Mengetahui"],
  TRANSFER: ["Dibuat oleh", "Mengetahui"],
};
const paperLink = (href: string) => (p: string) => `${href}/cetak${p === "a4" ? "" : `?kertas=${p}`}`;

export async function CashPrint({
  type,
  params,
  searchParams,
}: {
  type: CashType;
  params: PrintParams;
  searchParams: PrintSearch;
}) {
  const k = CASH_PAGE[type];
  const { user, branch } = await requirePermission(`${k.menu}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  const account = { select: { code: true, name: true } } as const;
  const d = await prisma.cashTransaction.findFirst({
    where: { id, type, branchId: branch.id },
    include: { account, user: { select: { username: true } }, lines: { include: { account }, orderBy: { id: "asc" } } },
  });
  if (!d) notFound();
  const backHref = `${k.path}/${d.id}`;
  return (
    <DocPrint
      company={await readCompany(prisma, branch)}
      title={CASH_TITLE[type]}
      stamp={d.status === "VOID" ? "BATAL" : null}
      paper={paper}
      paperHref={paperLink(backHref)}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["Nomor", d.number],
        ["Tanggal", tanggal(d.date, branch.timezone)],
        ["Cabang", branch.name],
        [k.main, `${d.account.code} ${d.account.name}`],
        ["Dicatat oleh", d.user.username],
      ]}
    >
      <table className="report-table" aria-label={k.other}>
        <thead>
          <tr>
            <th style={{ width: 32 }}>No</th>
            <th>{k.other}</th>
            {type !== "TRANSFER" && <th>Keterangan</th>}
            <th className="num">Jumlah (Rp)</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={l.id}>
              <td>{i + 1}</td>
              <td>
                {l.account.code} {l.account.name}
              </td>
              {type !== "TRANSFER" && <td>{l.note ?? ""}</td>}
              <td className="num">{rp(l.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={type === "TRANSFER" ? 2 : 3} style={{ textAlign: "right" }}>
              <b>Total</b>
            </td>
            <td className="num">
              <b>{rp(d.total)}</b>
            </td>
          </tr>
        </tfoot>
      </table>
      <Terbilang value={d.total} />
      <PrintNote note={d.note} />
      <PrintSign cols={CASH_SIGN[type].map((title, i) => ({ title, name: i === 0 ? d.user.username : null }))} />
    </DocPrint>
  );
}

export async function SettlementPrint({
  side,
  params,
  searchParams,
}: {
  side: Side;
  params: PrintParams;
  searchParams: PrintSearch;
}) {
  const t = SETTLE[side];
  const { user, branch } = await requirePermission(`${t.menu}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  // sama dengan halaman rincian: hanya pelunasan cabang ini, bukan pembayaran saat faktur diposting
  const p = await prisma.payment.findFirst({
    where: {
      id,
      branchId: branch.id,
      clientKey: { not: null },
      direction: side === "hutang" ? "OUT" : "IN",
      ...(side === "hutang" ? { supplierId: { not: null } } : { customerId: { not: null } }),
    },
    include: {
      supplier: true,
      customer: true,
      bank: { select: { name: true } },
      user: { select: { username: true } },
      reversedBy: { select: { id: true } },
      allocations: {
        include: { document: { select: { id: true, number: true, externalNo: true, date: true } } },
        orderBy: { documentId: "asc" },
      },
    },
  });
  if (!p) notFound();
  const company = await readCompany(prisma, branch);
  const party = p.supplier ?? p.customer;
  const discount = p.allocations.reduce((s, a) => s.add(a.discount), new Prisma.Decimal(0));
  const backHref = `${t.path}/${p.id}`;
  return (
    <DocPrint
      company={company}
      title={side === "hutang" ? "Bukti Pembayaran Hutang" : "Bukti Penerimaan Piutang"}
      stamp={p.reversedBy ? "BATAL" : null}
      paper={paper}
      paperHref={paperLink(backHref)}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["Nomor", p.number],
        ["Tanggal", tanggal(p.date, branch.timezone)],
        ["Cabang", branch.name],
        [
          side === "hutang" ? "Dibayar kepada" : "Diterima dari",
          <Party key="p" name={party?.name} lines={[party?.address, party?.city, party?.phone]} />,
        ],
        ["Cara bayar", methodText(p)],
        ["Referensi", p.reference],
      ]}
    >
      <table className="report-table" aria-label="Faktur yang dibayar">
        <thead>
          <tr>
            <th style={{ width: 32 }}>No</th>
            <th>Faktur</th>
            <th>Tanggal faktur</th>
            <th className="num">{t.paid} (Rp)</th>
            <th className="num">Potongan (Rp)</th>
          </tr>
        </thead>
        <tbody>
          {p.allocations.map(({ document: d, amount, discount: cut }, i) => (
            <tr key={d.id}>
              <td>{i + 1}</td>
              <td>{d.externalNo ? `${d.externalNo} (saldo awal ${d.number})` : d.number}</td>
              <td>{tanggal(d.date, branch.timezone)}</td>
              <td className="num">{rp(amount)}</td>
              <td className="num">{rp(cut)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3} style={{ textAlign: "right" }}>
              <b>Jumlah</b>
            </td>
            <td className="num">
              <b>{rp(p.amount)}</b>
            </td>
            <td className="num">
              <b>{rp(discount)}</b>
            </td>
          </tr>
        </tfoot>
      </table>
      <Terbilang value={p.amount} />
      <PrintNote note={p.note} />
      <PrintSign
        cols={
          side === "hutang"
            ? [
                { title: "Dibayar oleh", name: company.name },
                { title: "Diterima oleh", name: party?.name },
              ]
            : [
                { title: "Diterima oleh", name: company.name },
                { title: "Penyetor", name: party?.name },
              ]
        }
      />
    </DocPrint>
  );
}
