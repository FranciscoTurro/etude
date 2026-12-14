import { getDb } from './db/index'
import { listDays } from './db/days'
import { getWeekSchedule } from './db/week'
import { listInstruments } from './db/exercises'
import { WEEKDAY_LABELS, weekdayOf, type WeekScheduleEntry } from '../shared/week'
import { instrumentName, type Instrument } from '../shared/instrument'
import { formatDuration } from '../shared/exercise'
import { SONG_PLAYING_ID } from '../shared/session'
import type { Day, Slot, SlotExercise } from '../shared/day'
import type { LogStatus } from '../shared/session'
import { addDays, toLocalDate, parseLocalDate } from '../shared/dates'

/** How far back "recent" goes, in days (today included). */
const WINDOW_DAYS = 28

const shortDate = (date: string): string =>
  parseLocalDate(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const minutes = (seconds: number): string => `${Math.round(seconds / 60)} min`
/** Markdown table cells can't hold pipes or newlines. */
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\s*\r?\n\s*/g, ' ')

/**
 * A short Markdown summary for pasting into an AI chat: the planned week, then how the
 * last four weeks actually went (consistency and per-exercise tempo).
 */
export function practiceSummary(now = new Date()): string {
  const days = listDays()
  const week = getWeekSchedule()
  const instruments = listInstruments()
  const out = [
    '# My practice routine',
    '',
    'This is my current practice routine and how the last 4 weeks of it went. Times are how ' +
      'long I play each exercise; BPM is the tempo I practice it at. I play ' +
      `${instruments.map((i) => i.name.toLowerCase()).join(' and ')}, and a day can have ` +
      'several shorter practice blocks.',
    '',
    ...trimBlank(weekSection(days, week, instruments)),
    '',
    ...recentSection(days, week, instruments, now)
  ]
  return out.join('\n').trimEnd() + '\n'
}

const trimBlank = (lines: string[]): string[] => {
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}

// ---- the week ----

function weekSection(days: Day[], week: WeekScheduleEntry[], instruments: Instrument[]): string[] {
  const out = ['## My week', '']
  const byId = new Map(days.map((d) => [d.id, d]))
  const length = (day: Day): string =>
    `${minutes(day.totalSeconds)}${day.slots.some((s) => s.song) ? ' + a song' : ''}`

  // Which blocks each weekday has, then each block's content once, in week order.
  const rest: string[] = []
  const shown: Day[] = []
  for (const { weekday, dayIds } of week) {
    const blocks = dayIds.map((id) => byId.get(id)).filter((d): d is Day => !!d)
    if (blocks.length === 0) {
      rest.push(WEEKDAY_LABELS[weekday])
      continue
    }
    for (const b of blocks) if (!shown.includes(b)) shown.push(b)
    const list = blocks.map((b) => `${b.name} (${length(b)})`).join(', then ')
    out.push(`- **${WEEKDAY_LABELS[weekday]}:** ${list}`)
  }
  if (rest.length) out.push(`- **Rest:** ${rest.join(', ')}`)
  out.push('')

  // Exercises in several blocks get their observations only the first time.
  const described = new Set<number>()
  for (const day of shown) {
    out.push(`### ${day.name} (${length(day)})`, '')
    if (day.slots.length === 0) out.push('- (no exercises)')
    day.slots.forEach((slot, i) => out.push(`${i + 1}. ${slotLine(slot, described, instruments)}`))
    out.push('')
  }
  return out
}

function slotLine(slot: Slot, described: Set<number>, instruments: Instrument[]): string {
  if (slot.song) return 'A song from my repertoire, on whichever instrument (no set time)'
  const text = (ex: SlotExercise): string => exerciseText(ex, described, instruments)
  if (slot.exercises.length === 1) return text(slot.exercises[0])
  return `One of these, alternating between days: ${slot.exercises.map(text).join(' / ')}`
}

function exerciseText(ex: SlotExercise, described: Set<number>, instruments: Instrument[]): string {
  const parts = [
    ex.instrumentId !== null ? instrumentName(instruments, ex.instrumentId).toLowerCase() : null,
    ex.bpm !== null ? `${ex.bpm} BPM` : null,
    ex.allocatedSeconds !== null ? formatDuration(ex.allocatedSeconds) : null
  ]
    .filter(Boolean)
    .join(', ')
  // Only the first line of the observations, and only once, to keep it short.
  const note = described.has(ex.id) ? '' : ex.description.trim().split(/\r?\n/)[0]
  described.add(ex.id)
  return `${ex.name}${parts ? ` (${parts})` : ''}${note ? `. _${note}_` : ''}`
}

// ---- the last four weeks ----

interface LogRow {
  session_id: number
  date: string
  exercise_id: number
  exercise_name: string
  status: LogStatus
  bpm: number | null
  seconds_allocated: number | null
}

interface SessionRow {
  id: number
  date: string
  day_id: number | null
  started_at: string
  ended_at: string
}

interface ExerciseRecent {
  name: string
  instrument: string
  song: boolean
  bpms: number[]
  done: number
  skipped: number
  lastDate: string | null
}

function recentSection(
  days: Day[],
  week: WeekScheduleEntry[],
  instruments: Instrument[],
  now: Date
): string[] {
  const db = getDb()
  const today = addDays(now, 0)
  const from = addDays(today, -(WINDOW_DAYS - 1))
  const fromDate = toLocalDate(from)
  const todayDate = toLocalDate(today)

  const sessions = db
    .prepare(
      `SELECT s.id, s.date, s.day_id, s.started_at,
              COALESCE(s.finished_at, MAX(l.logged_at)) AS ended_at
       FROM PracticeSession s JOIN ExerciseLog l ON l.session_id = s.id
       WHERE s.date >= ?
       GROUP BY s.id`
    )
    .all(fromDate) as SessionRow[]
  const logs = db
    .prepare(
      `SELECT l.session_id, s.date, l.exercise_id, l.exercise_name, l.status, l.bpm,
              l.seconds_allocated
       FROM ExerciseLog l JOIN PracticeSession s ON s.id = l.session_id
       WHERE s.date >= ?
       ORDER BY l.logged_at, l.id`
    )
    .all(fromDate) as LogRow[]
  const live = new Map(
    (
      db.prepare('SELECT id, name, kind, instrument_id FROM Exercise').all() as {
        id: number
        name: string
        kind: string
        instrument_id: number | null
      }[]
    ).map((e) => [e.id, e])
  )

  const out = [`## How the last ${WINDOW_DAYS / 7} weeks went`, '']
  if (sessions.length === 0) {
    out.push('No practice logged in this period.')
    return out
  }

  // Consistency. Today only counts as scheduled once it's been practiced.
  const practicedDates = new Set(logs.filter((l) => l.status === 'completed').map((l) => l.date))
  const dayOn = new Map(week.map((w) => [w.weekday, w.dayIds]))
  let scheduled = 0
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const date = toLocalDate(d)
    if (!dayOn.get(weekdayOf(d))?.length) continue
    if (date === todayDate && !practicedDates.has(date)) continue
    scheduled++
  }
  const avg =
    sessions.reduce((t, s) => t + (Date.parse(s.ended_at) - Date.parse(s.started_at)) / 1000, 0) /
    sessions.length
  // Timed exercises count their set time, songs the time actually played.
  const playedAvg =
    logs.reduce((t, l) => t + (l.status === 'completed' ? (l.seconds_allocated ?? 0) : 0), 0) /
    sessions.length
  const planned = sessions
    .map((s) => days.find((d) => d.id === s.day_id)?.totalSeconds)
    .filter((t): t is number => t !== undefined)
  const plannedAvg = planned.length ? planned.reduce((a, b) => a + b, 0) / planned.length : null
  out.push(
    `I practiced on ${practicedDates.size} days out of ${scheduled} planned.`,
    '',
    `A practice block takes me ${minutes(avg)} on average, ${minutes(playedAvg)} of it actually playing ` +
      '(the rest is breaks between exercises).' +
      (plannedAvg !== null ? ` The plan is ${minutes(plannedAvg)} of exercises per block.` : ''),
    ''
  )

  // Per exercise, in the order they appear in the week, then anything else played.
  const stats = new Map<number, ExerciseRecent>()
  const entry = (id: number, fallbackName: string): ExerciseRecent => {
    let e = stats.get(id)
    if (!e) {
      const ex = live.get(id)
      e = {
        name: ex?.name ?? fallbackName,
        instrument: ex?.instrument_id != null ? instrumentName(instruments, ex.instrument_id) : '—',
        song: ex?.kind === 'song',
        bpms: [],
        done: 0,
        skipped: 0,
        lastDate: null
      }
      stats.set(id, e)
    }
    return e
  }
  // Scheduled exercises first, so ones not played at all still show up.
  const scheduledIds = new Set(week.flatMap((w) => w.dayIds))
  for (const day of days.filter((d) => scheduledIds.has(d.id))) {
    for (const slot of day.slots) {
      if (slot.song) continue
      for (const ex of slot.exercises) entry(ex.id, ex.name)
    }
  }
  const songs: ExerciseRecent = {
    name: 'Songs',
    instrument: 'any',
    song: true,
    bpms: [],
    done: 0,
    skipped: 0,
    lastDate: null
  }
  for (const l of logs) {
    const isSong = l.exercise_id === SONG_PLAYING_ID || live.get(l.exercise_id)?.kind === 'song'
    const e = isSong ? songs : entry(l.exercise_id, l.exercise_name)
    if (l.status === 'skipped') {
      e.skipped++
      continue
    }
    e.done++
    e.lastDate = l.date
    if (l.bpm !== null && !isSong) e.bpms.push(l.bpm)
  }

  // The table covers the current week; anything else played lately is one line.
  const current = new Set(
    days
      .filter((d) => scheduledIds.has(d.id))
      .flatMap((d) => d.slots.flatMap((s) => (s.song ? [] : s.exercises.map((e) => e.id))))
  )
  out.push('| Exercise | Instrument | BPM (first → latest, best) | Done | Skipped | Last played |')
  out.push('|---|---|---|---|---|---|')
  for (const [id, e] of stats) if (current.has(id)) out.push(row(e))
  if (songs.done + songs.skipped > 0) out.push(row(songs))

  const dropped = [...stats]
    .filter(([id, e]) => !current.has(id) && !e.song && e.done > 0)
    .map(([, e]) => `${e.name} (${e.done}×)`)
  if (dropped.length) {
    out.push('', `Also played in this period, but no longer in my routine: ${dropped.join(', ')}.`)
  }
  return out
}

function row(e: ExerciseRecent): string {
  const bpm = e.bpms.length
    ? `${e.bpms[0]} → ${e.bpms[e.bpms.length - 1]}, best ${Math.max(...e.bpms)}`
    : '—'
  const last = e.lastDate ? shortDate(e.lastDate) : 'not played'
  return `| ${cell(e.name)} | ${cell(e.instrument)} | ${bpm} | ${e.done} | ${e.skipped} | ${last} |`
}
