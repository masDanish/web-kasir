/** Bagian Pengaturan Umum yang dipakai layar transaksi. Dipisah dari komponennya karena dipanggil di server. */
export type ViewOptions = { showImage: boolean; confirmCustomer: boolean };
export const viewOptionsOf = (g: ViewOptions): ViewOptions => ({
  showImage: g.showImage,
  confirmCustomer: g.confirmCustomer,
});
