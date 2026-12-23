"use client";

import { createContext, useContext } from "react";
import { ItemImage } from "./item-image";

/** Bagian Pengaturan Umum yang dipakai layar transaksi. */
export type ViewOptions = { showImage: boolean; confirmCustomer: boolean };
export const viewOptionsOf = (g: ViewOptions): ViewOptions => ({
  showImage: g.showImage,
  confirmCustomer: g.confirmCustomer,
});

const Options = createContext<ViewOptions>({ showImage: true, confirmCustomer: false });
export const ViewOptionsProvider = Options.Provider;
export const useViewOptions = () => useContext(Options);

/** Gambar item di layar transaksi; hilang bila "Tampilkan gambar pada transaksi" dimatikan. */
export function TxImage(props: React.ComponentProps<typeof ItemImage>) {
  return useViewOptions().showImage ? <ItemImage {...props} /> : null;
}
