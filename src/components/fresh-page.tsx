"use client";

import { Fragment, useLayoutEffect, useState } from "react";

/**
 * Dengan cacheComponents, Next.js menyembunyikan halaman yang ditinggalkan beserta isiannya, lalu menampilkannya lagi
 * saat alamat yang sama dibuka. Akibatnya formulir yang sudah tersimpan muncul lagi dengan isi lama, dan hasil aksi
 * yang lama dijalankan ulang. Komponen ini membuang isi halaman saat ditinggalkan dan memuatnya baru saat dibuka lagi.
 */
export function FreshPage({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState({ visit: 0, shown: true });
  useLayoutEffect(() => {
    // dijalankan lagi setiap halaman tampil kembali, sebelum layar digambar
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage((p) => (p.shown ? p : { ...p, shown: true }));
    return () => setPage((p) => ({ visit: p.visit + 1, shown: false }));
  }, []);
  return page.shown ? <Fragment key={page.visit}>{children}</Fragment> : null;
}
