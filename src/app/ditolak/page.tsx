import type { Metadata } from "next";
import Link from "next/link";
export const metadata: Metadata = { title: "Akses ditolak" };

export default function Page() {
  return (
    <main className="min-h-screen flex items-center justify-center p-5" style={{ background: "var(--background)" }}>
      <section className="ipos-card max-w-md w-full p-7 text-center">
        <div className="text-4xl mb-3" style={{ color: "var(--danger)" }}>
          !
        </div>
        <h1 className="text-xl font-bold mb-2">Akses ditolak</h1>
        <p className="ipos-muted mb-5">
          Akun kamu tidak memiliki izin untuk membuka halaman ini. Hubungi administrator jika membutuhkan akses.
        </p>
        <Link href="/" className="ipos-btn ipos-btn-primary">
          Kembali ke Dashboard
        </Link>
      </section>
    </main>
  );
}
