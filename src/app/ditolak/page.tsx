import Link from "next/link";

export default function Page() {
  return (
    <main className="p-6">
      <p>Anda tidak punya akses ke halaman ini.</p>
      <Link href="/" className="underline">Kembali</Link>
    </main>
  );
}