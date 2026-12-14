import type { NextConfig } from "next";

/** Berlaku untuk semua alamat. Route gambar menambah kebijakannya sendiri yang lebih ketat. */
const SECURITY_HEADERS = [
  // situs lain tidak boleh membingkai aplikasi: mencegah pengguna dijebak mengklik tombolnya.
  // Bukan DENY, karena struk kasir dicetak lewat iframe dari situs ini sendiri (kasir/print-receipt.ts)
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // hanya dihiraukan browser lewat HTTPS, jadi tidak mengganggu pengembangan lokal
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
