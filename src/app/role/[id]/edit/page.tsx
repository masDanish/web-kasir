import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../../page";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <AppShell active="/role" title="Ubah Role" description="Atur nama dan hak akses role."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat formulir...</div>}><Isi formOnly roleId={id} /></Suspense></AppShell>; }
