import { connection } from "next/server";
import { readGeneral } from "@/lib/core/app-settings";

/** Nama aplikasi dari Pengaturan Umum. Harus di dalam Suspense. */
export async function AppName() {
  await connection(); // jangan membaca database saat build
  return <>{(await readGeneral()).appName}</>;
}

/** Judul tab untuk halaman di luar kerangka aplikasi. */
export async function AppTitle({ title }: { title: string }) {
  await connection();
  return <title>{`${title} | ${(await readGeneral()).appName}`}</title>;
}
