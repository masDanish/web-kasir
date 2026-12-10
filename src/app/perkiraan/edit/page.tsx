import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../page";
export default function Page() { return <AppShell active="/perkiraan" title="Ubah Setting Perkiraan" description="Atur akun yang digunakan untuk setiap jenis transaksi."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat pengaturan...</div>}><Isi formOnly /></Suspense></AppShell>; }
