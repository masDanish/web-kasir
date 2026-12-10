import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../../page";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <AppShell active="/pengguna" title="Ubah Pengguna" description="Perbarui role, password, dan akses cabang."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat formulir...</div>}><Isi formOnly userId={id} /></Suspense></AppShell>; }
