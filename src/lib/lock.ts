import type { Prisma } from "../generated/prisma/client";

/**
 * Kunci advisory yang hanya berlaku sampai transaksi selesai (commit atau rollback).
 * Dua transaksi dengan kunci yang sama berjalan bergantian, bukan bersamaan.
 */
export async function advisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS t`;
}