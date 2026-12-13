import { StatusBadge } from "@/components/status-badge";

/** Dokumen keuangan langsung berlaku saat disimpan, jadi hanya ada dua keadaan. */
export const DocStatus = ({ ok }: { ok: boolean }) =>
  ok ? <StatusBadge active activeLabel="Berlaku" /> : <StatusBadge active tone="inactive" activeLabel="Dibatalkan" />;
