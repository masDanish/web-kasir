import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center p-5">
      <section className="ipos-card max-w-md w-full p-7 text-center">
        <h1 className="text-xl font-bold mb-2">Halaman tidak ditemukan</h1>
        <p className="ipos-muted mb-5">
          Alamatnya salah, datanya tidak ada, atau bukan milik cabang yang sedang aktif.
        </p>
        <Link href="/" className="ipos-btn ipos-btn-primary">
          Kembali ke Dashboard
        </Link>
      </section>
    </main>
  );
}
