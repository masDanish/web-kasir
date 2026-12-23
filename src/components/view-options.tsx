"use client";

import { createContext, useContext } from "react";
import type { ViewOptions } from "@/lib/core/view-options";
import { ItemImage } from "./item-image";

const Options = createContext<ViewOptions>({ showImage: true, confirmCustomer: false });
export const ViewOptionsProvider = Options.Provider;
export const useViewOptions = () => useContext(Options);

/** Gambar item di layar transaksi; hilang bila "Tampilkan gambar pada transaksi" dimatikan. */
export function TxImage(props: React.ComponentProps<typeof ItemImage>) {
  return useViewOptions().showImage ? <ItemImage {...props} /> : null;
}
