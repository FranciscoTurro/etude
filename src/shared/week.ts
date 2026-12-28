import type { Day } from './day'

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Weekday = (typeof WEEKDAYS)[number]

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday'
}

export interface WeekScheduleEntry {
  weekday: Weekday
  /** The days suggested for it (practice blocks), in order. Empty = rest day. */
  dayIds: number[]
}

export const isWeekday = (v: unknown): v is Weekday => WEEKDAYS.includes(v as Weekday)

/** Local weekday of a date (JS getDay() is 0 = Sunday). */
export const weekdayOf = (date: Date): Weekday => WEEKDAYS[(date.getDay() + 6) % 7]

const instrumentIds = (day: Day): Set<number | null> =>
  new Set(day.slots.flatMap((s) => (s.song ? [] : s.exercises.map((e) => e.instrumentId))))

/**
 * What's left of today's suggested days (`blocks`) after practicing `done`. Playing any day
 * uses up one suggestion: its own if it was suggested, otherwise the first for a shared
 * instrument, otherwise the first left. Repeating a day doesn't use up another.
 */
export function remainingSuggestions(blocks: Day[], done: Day[]): Day[] {
  const left = [...blocks]
  const others = new Map<number, Day>()
  for (const d of done) {
    const own = left.findIndex((b) => b.id === d.id)
    if (own !== -1) left.splice(own, 1)
    else if (!blocks.some((b) => b.id === d.id)) others.set(d.id, d)
  }
  let unmatched = 0
  for (const d of others.values()) {
    const ids = instrumentIds(d)
    const similar = left.findIndex((b) => [...instrumentIds(b)].some((id) => ids.has(id)))
    if (similar !== -1) left.splice(similar, 1)
    else unmatched++
  }
  return left.slice(unmatched)
}
