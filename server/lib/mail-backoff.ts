/** Jeda sebelum percobaan ke-N: 2, 4, 8, 16, 32 menit (dibatasi 32). */
export function mailBackoffMs(attempts: number): number {
  return Math.min(32, 2 ** Math.max(1, attempts)) * 60_000
}
