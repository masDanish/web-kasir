-- Komisi sales sekarang dijurnal, jadi cabang yang sudah ada perlu akun bebannya. Database kosong tidak berubah (diisi seed).
INSERT INTO "Account" ("code", "name", "type")
SELECT '5403', 'Beban Komisi Penjualan', 'EXPENSE'
WHERE EXISTS (SELECT 1 FROM "AccountMapping" WHERE "key" = 'JUAL_TUNAI')
  AND NOT EXISTS (SELECT 1 FROM "Account" WHERE "code" = '5403');

-- Hanya kunci yang belum diatur, dan hanya bila 5403 memang akun beban yang bisa dipakai.
INSERT INTO "AccountMapping" ("branchId", "key", "accountId")
SELECT m."branchId", k."key", a."id"
FROM "AccountMapping" m
  CROSS JOIN (VALUES ('KSR_KOMISI'), ('JUAL_KOMISI'), ('RJ_KOMISI')) AS k("key")
  JOIN "Account" a ON a."code" = '5403' AND a."type" = 'EXPENSE' AND a."active" AND NOT a."isGroup"
WHERE m."key" = 'JUAL_TUNAI'
ON CONFLICT ("branchId", "key") DO NOTHING;
