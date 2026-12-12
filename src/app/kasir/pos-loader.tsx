"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/skeleton";

// hanya di browser: keranjang dibaca dari penyimpanan browser sejak tampilan pertama
export const PosLoader = dynamic(() => import("./pos").then((m) => m.Pos), { ssr: false, loading: () => <Skeleton /> });
