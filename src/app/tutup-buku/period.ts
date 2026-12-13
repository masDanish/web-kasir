/** "2026-11" menjadi "November 2026". Teks yang bukan periode dikembalikan apa adanya. */
export function bulan(period: string): string {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period)
    ? new Date(`${period}-01T00:00:00Z`).toLocaleDateString("id-ID", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : period;
}
