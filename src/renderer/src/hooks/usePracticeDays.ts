import { useEffect, useMemo, useState } from 'react'
import type { Day } from '../../../shared/day'
import {
  remainingSuggestions,
  weekdayOf,
  type Weekday,
  type WeekScheduleEntry
} from '../../../shared/week'

export interface PracticeDays {
  weekday: Weekday
  /** Nothing is scheduled for today */
  restDay: boolean
  /** Practiced today, suggested or not */
  done: Day[]
  /** What's still suggested, after whatever was practiced today */
  suggested: Day[]
  /** The day queued to practice, as saved */
  selected: Day | null
  /** null = no day; undefined = follow the suggestions */
  choose: (id: number | null | undefined) => void
  reloadDone: () => Promise<void>
}

/** Which day to practice: what's suggested today, what's been done, and what's been chosen. */
export function usePracticeDays(
  days: Day[] | null,
  week: WeekScheduleEntry[] | null,
  visible: boolean
): PracticeDays {
  const weekday = weekdayOf(new Date())
  const scheduled = useMemo(
    () => findDays(week?.find((w) => w.weekday === weekday)?.dayIds ?? [], days),
    [week, days, weekday]
  )

  const [doneIds, setDoneIds] = useState<number[]>([]) // one per session, in order
  const doneToday = useMemo(() => findDays(doneIds, days), [doneIds, days])
  const reloadDone = (): Promise<void> => window.api.sessions.doneToday().then(setDoneIds)
  useEffect(() => {
    if (visible) reloadDone()
  }, [visible])
  const suggested = useMemo(
    () => remainingSuggestions(scheduled, doneToday),
    [scheduled, doneToday]
  )

  const [chosenId, choose] = useState<number | null | undefined>(undefined)
  const selectedId = chosenId === undefined ? (suggested[0]?.id ?? null) : chosenId
  // A Song slot is empty while there are no songs; there's nothing to play there.
  const selected = useMemo(() => {
    const day = days?.find((d) => d.id === selectedId)
    return day ? { ...day, slots: day.slots.filter((s) => s.exercises.length > 0) } : null
  }, [days, selectedId])

  return {
    weekday,
    restDay: scheduled.length === 0,
    done: [...new Set(doneToday)],
    suggested,
    selected,
    choose,
    reloadDone
  }
}

const findDays = (ids: number[], days: Day[] | null): Day[] =>
  ids.map((id) => days?.find((d) => d.id === id)).filter((d): d is Day => !!d)
