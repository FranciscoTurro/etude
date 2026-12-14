import { getDb } from './index'
import { WEEKDAYS, isWeekday, type Weekday, type WeekScheduleEntry } from '../../shared/week'

/** Always 7 entries, Monday first, each with its blocks in order. */
export function getWeekSchedule(): WeekScheduleEntry[] {
  const rows = getDb()
    .prepare('SELECT weekday, day_id FROM WeekSchedule ORDER BY weekday, position')
    .all() as { weekday: Weekday; day_id: number }[]
  return WEEKDAYS.map((weekday) => ({
    weekday,
    dayIds: rows.filter((r) => r.weekday === weekday).map((r) => r.day_id)
  }))
}

/** Replace a weekday's blocks (in order). An empty list makes it a rest day. */
export function setWeekday(weekday: Weekday, dayIds: number[]): void {
  if (!isWeekday(weekday)) throw new Error(`Invalid weekday: ${weekday}`)
  if (!Array.isArray(dayIds) || !dayIds.every((id) => Number.isInteger(id) && id > 0)) {
    throw new Error('Invalid blocks')
  }
  const db = getDb()
  db.transaction(() => {
    db.prepare('DELETE FROM WeekSchedule WHERE weekday = ?').run(weekday)
    // The FK rejects unknown day ids. The same day twice in one weekday is allowed.
    const insert = db.prepare(
      'INSERT INTO WeekSchedule (weekday, position, day_id) VALUES (?, ?, ?)'
    )
    dayIds.forEach((dayId, position) => insert.run(weekday, position, dayId))
  })()
}
