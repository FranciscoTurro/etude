/**
 * Local calendar dates as 'YYYY-MM-DD' (the format PracticeSession.date uses).
 * `new Date('YYYY-MM-DD')` would read the string as UTC, so always go through these.
 */

const pad = (n: number): string => String(n).padStart(2, '0')

/** Date -> its local 'YYYY-MM-DD'. */
export function toLocalDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 'YYYY-MM-DD' -> Date at local midnight. */
export function parseLocalDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Local midnight n days after d (n may be negative). */
export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}
