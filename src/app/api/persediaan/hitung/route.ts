import { prisma } from "@/lib/core/prisma";
import { PurchaseError } from "@/lib/purchase/purchase";
import { StockError } from "@/lib/stock/stock";
import { quoteStock } from "@/lib/stock/stock-catalog";
import { parseStockLines, type FormType } from "@/lib/stock/stock-doc";
import { denied, reply } from "../../pembelian/context";
import { readWarehouse, stockContext } from "../context";

const TYPES: FormType[] = ["ITEM_IN", "ITEM_OUT", "TRANSFER"];

// Pratinjau nilai dan stok. Hanya membaca; saat diposting semuanya dihitung lagi di bawah kunci stok.
export async function POST(req: Request) {
  const ctx = await stockContext();
  if (!ctx) return denied();
  try {
    const raw = (await req.json().catch(() => null)) as {
      type?: unknown;
      warehouseId?: unknown;
      lines?: unknown;
    } | null;
    const type = TYPES.find((t) => t === raw?.type);
    const warehouseId = await readWarehouse(ctx.branch.id, raw?.warehouseId);
    if (!type || warehouseId === null) throw new StockError("Gudang tidak ditemukan atau bukan milik cabang ini.");
    return reply(await quoteStock(prisma, type, warehouseId, parseStockLines(raw?.lines, type)));
  } catch (e) {
    if (e instanceof StockError || e instanceof PurchaseError)
      return Response.json({ message: e.message }, { status: 422 });
    throw e;
  }
}
