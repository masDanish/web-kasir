import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center p-5">
      <section className="ipos-card max-w-md w-full p-7 text-center">
        <h1 className="text-xl font-bold mb-2">Data tidak ditemukan</h1>
        <p className="ipos-muted mb-5">
          Nota atau shift ini tidak ada, atau bukan milik Anda di cabang yang sedang aktif.
        </p>
        <Link href="/kasir/nota" className="ipos-btn ipos-btn-primary">
          Ke Nota Kasir
        </Link>
      </section>
    </main>
  );
}
