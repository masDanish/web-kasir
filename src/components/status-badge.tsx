export function StatusBadge({
  active,
  activeLabel = "Aktif",
  inactiveLabel = "Nonaktif",
  tone,
}: {
  active: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
  /** paksa warna, mis. status promo "belum berlaku" yang bukan aktif/nonaktif murni */
  tone?: "active" | "inactive" | "pending";
}) {
  const kind = tone ?? (active ? "active" : "inactive");
  return <span className={`ipos-status ipos-status-${kind}`}>{active ? activeLabel : inactiveLabel}</span>;
}
