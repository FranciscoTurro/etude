import { getDb } from './index'
import { listInstruments } from './instruments'
import { WEEKDAYS, weekdayOf } from '../../shared/week'
import { type BpmGain, type ExerciseStat, type PeriodTotals, type Stats } from '../../shared/stats'
import type { ExerciseKind } from '../../shared/exercise'
import { SONG_PLAYING_ID, SONG_PLAYING_NAME, type LogStatus } from '../../shared/session'
import { SETTING } from '../../shared/settings'
import { addDays, parseLocalDate, toLocalDate } from '../../shared/dates'

interface SessionRow {
  id: number
  date: string
  day_name: string
  started_at: string
  finished_at: string | null
}

interface LogRow {
  session_id: number
  date: string
  exercise_id: number
  exercise_name: string
  instrument_id: number | null
  status: LogStatus
  bpm: number | null
  /** null for songs played without timing (e.g. imported history) */
  seconds_allocated: number | null
}

interface LiveExercise {
  id: number
  name: string
  kind: ExerciseKind
}

/** Everything for the Stats tab. The data is one person's practice log, so it's computed in JS. */
export function getStats(now = new Date()): Stats {
  // Every figure below is computed from these, so nothing before the cut-off counts.
  const since = recordsSince()
  const sessions = loadSessions(since)
  const logs = loadLogs(since)

  const today = addDays(now, 0)
  const weekStart = addDays(today, -WEEKDAYS.indexOf(weekdayOf(today)))
  const perDate = secondsPerDate(logs)
  const practicedDates = [...perDate.keys()].sort()

  return {
    today: toLocalDate(today),
    recordsSince: since,
    ...periods(sessions, logs, today, weekStart),
    currentStreak: currentStreak(perDate, today),
    longestStreak: longestStreak(practicedDates),
    firstSessionDate: sessions.length ? sessions.map((s) => s.date).sort()[0] : null,
    bestDay: bestDay(perDate, practicedDates),
    ...sessionLengths(sessions),
    activity: activity(perDate, practicedDates, weekStart),
    byWeekday: byWeekday(sessions, perDate),
    byTimeOfDay: byTimeOfDay(sessions),
    byInstrument: byInstrument(logs),
    topDays: topDays(sessions),
    ...exerciseRankings(logs)
  }
}

// ---- data ----

/** The cut-off date, or null when all history counts. */
function recordsSince(): string | null {
  const value = getDb()
    .prepare('SELECT value FROM Setting WHERE key = ?')
    .pluck()
    .get(SETTING.recordsSince) as string | undefined
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
}

/** Sessions with nothing logged (one just started) aren't practice. */
const loadSessions = (since: string | null): SessionRow[] =>
  getDb()
    .prepare(
      `SELECT id, date, day_name, started_at, finished_at FROM PracticeSession s
       WHERE s.date >= ? AND EXISTS (SELECT 1 FROM ExerciseLog l WHERE l.session_id = s.id)`
    )
    .all(since ?? '') as SessionRow[]

/** Oldest first. */
const loadLogs = (since: string | null): LogRow[] =>
  getDb()
    .prepare(
      `SELECT l.session_id, s.date, l.exercise_id, l.exercise_name, l.instrument_id, l.status, l.bpm,
              l.seconds_allocated
       FROM ExerciseLog l JOIN PracticeSession s ON s.id = l.session_id
       WHERE s.date >= ?
       ORDER BY l.logged_at, l.id`
    )
    .all(since ?? '') as LogRow[]

/** Practice seconds per local date, for dates with something completed. */
function secondsPerDate(logs: LogRow[]): Map<string, number> {
  const perDate = new Map<string, number>()
  for (const l of logs) {
    if (l.status !== 'completed') continue
    perDate.set(l.date, (perDate.get(l.date) ?? 0) + (l.seconds_allocated ?? 0))
  }
  return perDate
}

// ---- periods ----

type Periods = Pick<
  Stats,
  'week' | 'month' | 'year' | 'allTime' | 'lastWeek' | 'lastMonth' | 'lastYear'
>

function periods(sessions: SessionRow[], logs: LogRow[], today: Date, weekStart: Date): Periods {
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
  const yearStart = new Date(today.getFullYear(), 0, 1)
  const tomorrow = addDays(today, 1)

  /** [from, to) as local dates; from null = the beginning */
  const totals = (from: Date | null, to: Date): PeriodTotals => {
    const f = from ? toLocalDate(from) : ''
    const t = toLocalDate(to)
    const inRange = (row: { date: string }): boolean => row.date >= f && row.date < t
    const logged = logs.filter(inRange)
    const done = logged.filter((l) => l.status === 'completed')
    return {
      sessions: sessions.filter(inRange).length,
      daysPracticed: new Set(done.map((l) => l.date)).size,
      completed: done.length,
      skipped: logged.length - done.length,
      practiceSeconds: done.reduce((sum, l) => sum + (l.seconds_allocated ?? 0), 0)
    }
  }

  return {
    week: totals(weekStart, tomorrow),
    month: totals(monthStart, tomorrow),
    year: totals(yearStart, tomorrow),
    allTime: totals(null, tomorrow),
    lastWeek: totals(addDays(weekStart, -7), weekStart),
    lastMonth: totals(new Date(today.getFullYear(), today.getMonth() - 1, 1), monthStart),
    lastYear: totals(new Date(today.getFullYear() - 1, 0, 1), yearStart)
  }
}

// ---- streaks and records ----

/** Counts back from today, or from yesterday if today isn't done yet. */
function currentStreak(perDate: Map<string, number>, today: Date): number {
  let days = 0
  let cursor = perDate.has(toLocalDate(today)) ? today : addDays(today, -1)
  while (perDate.has(toLocalDate(cursor))) {
    days++
    cursor = addDays(cursor, -1)
  }
  return days
}

function longestStreak(practicedDates: string[]): Stats['longestStreak'] {
  let longest: Stats['longestStreak'] = null
  let from = ''
  let days = 0
  let prev: string | null = null
  for (const date of practicedDates) {
    if (prev !== null && toLocalDate(addDays(parseLocalDate(prev), 1)) === date) days++
    else {
      from = date
      days = 1
    }
    if (!longest || days > longest.days) longest = { days, from, to: date }
    prev = date
  }
  return longest
}

function bestDay(perDate: Map<string, number>, practicedDates: string[]): Stats['bestDay'] {
  let best: Stats['bestDay'] = null
  for (const date of practicedDates) {
    const practiceSeconds = perDate.get(date)!
    if (!best || practiceSeconds > best.practiceSeconds) best = { date, practiceSeconds }
  }
  return best
}

function sessionLengths(
  sessions: SessionRow[]
): Pick<Stats, 'longestSession' | 'averageSessionSeconds'> {
  const finished = sessions
    .filter((s) => s.finished_at)
    .map((s) => ({
      date: s.date,
      dayName: s.day_name,
      seconds: Math.max(0, (Date.parse(s.finished_at!) - Date.parse(s.started_at)) / 1000)
    }))
    .filter((s) => s.seconds > 0)
  if (finished.length === 0) return { longestSession: null, averageSessionSeconds: null }
  const longest = finished.reduce((best, s) => (s.seconds > best.seconds ? s : best))
  const total = finished.reduce((sum, s) => sum + s.seconds, 0)
  return {
    longestSession: { ...longest, seconds: Math.round(longest.seconds) },
    averageSessionSeconds: Math.round(total / finished.length)
  }
}

// ---- distributions ----

function activity(
  perDate: Map<string, number>,
  practicedDates: string[],
  weekStart: Date
): Stats['activity'] {
  const from = toLocalDate(addDays(weekStart, -52 * 7))
  return practicedDates
    .filter((date) => date >= from)
    .map((date) => ({ date, practiceSeconds: perDate.get(date)! }))
}

function byWeekday(sessions: SessionRow[], perDate: Map<string, number>): Stats['byWeekday'] {
  const rows = WEEKDAYS.map((weekday) => ({ weekday, practiceSeconds: 0, sessions: 0 }))
  const rowFor = (date: string): (typeof rows)[number] =>
    rows[WEEKDAYS.indexOf(weekdayOf(parseLocalDate(date)))]
  for (const [date, seconds] of perDate) rowFor(date).practiceSeconds += seconds
  for (const s of sessions) rowFor(s.date).sessions++
  return rows
}

const TIMES_OF_DAY = [
  { label: 'Morning', from: 5, to: 12 },
  { label: 'Afternoon', from: 12, to: 18 },
  { label: 'Evening', from: 18, to: 23 },
  { label: 'Night', from: 23, to: 29 } // wraps past midnight to 5am
]

function byTimeOfDay(sessions: SessionRow[]): Stats['byTimeOfDay'] {
  const rows = TIMES_OF_DAY.map((t) => ({ label: t.label, sessions: 0 }))
  for (const s of sessions) {
    let hour = new Date(s.started_at).getHours()
    if (hour < 5) hour += 24
    rows[TIMES_OF_DAY.findIndex((t) => hour >= t.from && hour < t.to)].sessions++
  }
  return rows
}

function byInstrument(logs: LogRow[]): Stats['byInstrument'] {
  const rows = new Map(
    listInstruments().map((i) => [i.id, { name: i.name, practiceSeconds: 0, completed: 0 }])
  )
  const removed = { name: 'Removed instruments', practiceSeconds: 0, completed: 0 }
  for (const l of logs) {
    if (l.instrument_id === null || l.status !== 'completed') continue
    const row = rows.get(l.instrument_id) ?? removed
    row.practiceSeconds += l.seconds_allocated ?? 0
    row.completed++
  }
  return removed.completed > 0 ? [...rows.values(), removed] : [...rows.values()]
}

function topDays(sessions: SessionRow[]): Stats['topDays'] {
  const counts = new Map<string, number>()
  for (const s of sessions) counts.set(s.day_name, (counts.get(s.day_name) ?? 0) + 1)
  return [...counts]
    .map(([name, n]) => ({ name, sessions: n }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, TOP)
}

// ---- per exercise ----

/** How many entries the rankings keep. */
const TOP = 5

function exerciseRankings(
  logs: LogRow[]
): Pick<Stats, 'topExercises' | 'mostSkipped' | 'bpmGains'> {
  const live = getDb().prepare('SELECT id, name, kind FROM Exercise').all() as LiveExercise[]
  const totals = exerciseTotals(logs, live)
  return {
    topExercises: totals
      .filter((e) => e.completed > 0)
      .sort((a, b) => b.practiceSeconds - a.practiceSeconds || b.completed - a.completed)
      .slice(0, TOP),
    mostSkipped: mostSkipped(totals, live),
    bpmGains: bpmGains(logs, totals)
  }
}

function exerciseTotals(logs: LogRow[], live: LiveExercise[]): ExerciseStat[] {
  const liveNames = new Map(live.map((e) => [e.id, e.name]))
  liveNames.set(SONG_PLAYING_ID, SONG_PLAYING_NAME)
  const totals = new Map<number, ExerciseStat>()
  for (const l of logs) {
    const e = totals.get(l.exercise_id) ?? {
      exerciseId: l.exercise_id,
      name: '',
      deleted: !liveNames.has(l.exercise_id),
      completed: 0,
      skipped: 0,
      practiceSeconds: 0
    }
    e.name = liveNames.get(l.exercise_id) ?? l.exercise_name // a deleted one keeps its last name
    if (l.status === 'completed') {
      e.completed++
      e.practiceSeconds += l.seconds_allocated ?? 0
    } else e.skipped++
    totals.set(l.exercise_id, e)
  }
  return [...totals.values()]
}

/** Song slot skips are logged as "Song playing"; its skip rate is against every song played. */
function mostSkipped(totals: ExerciseStat[], live: LiveExercise[]): ExerciseStat[] {
  const songIds = new Set(live.filter((e) => e.kind === 'song').map((e) => e.id))
  const songs = totals.filter((e) => songIds.has(e.exerciseId))
  const songPlaying: ExerciseStat = {
    exerciseId: SONG_PLAYING_ID,
    name: SONG_PLAYING_NAME,
    deleted: false,
    completed: songs.reduce((n, e) => n + e.completed, 0),
    skipped: totals.find((e) => e.exerciseId === SONG_PLAYING_ID)?.skipped ?? 0,
    practiceSeconds: songs.reduce((n, e) => n + e.practiceSeconds, 0)
  }
  const exercises = totals.filter(
    (e) => !songIds.has(e.exerciseId) && e.exerciseId !== SONG_PLAYING_ID
  )
  return [...exercises, songPlaying]
    .filter((e) => e.skipped > 0)
    .sort((a, b) => b.skipped - a.skipped || a.completed - b.completed)
    .slice(0, TOP)
}

/** From the first BPM logged to the best one. */
function bpmGains(logs: LogRow[], totals: ExerciseStat[]): BpmGain[] {
  const byId = new Map(totals.map((e) => [e.exerciseId, e]))
  const gains = new Map<number, BpmGain>()
  for (const l of logs) {
    if (l.status !== 'completed' || l.bpm === null) continue
    const g = gains.get(l.exercise_id)
    if (!g) {
      const { name, deleted } = byId.get(l.exercise_id)!
      gains.set(l.exercise_id, {
        exerciseId: l.exercise_id,
        name,
        deleted,
        firstBpm: l.bpm,
        bestBpm: l.bpm,
        firstDate: l.date,
        bestDate: l.date
      })
    } else if (l.bpm > g.bestBpm) {
      g.bestBpm = l.bpm
      g.bestDate = l.date
    }
  }
  return [...gains.values()]
    .filter((g) => g.bestBpm > g.firstBpm)
    .sort((a, b) => b.bestBpm - b.firstBpm - (a.bestBpm - a.firstBpm))
    .slice(0, TOP)
}
