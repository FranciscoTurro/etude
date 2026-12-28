import type { ClockStart } from '@/hooks/usePracticeClock'
import type { Day, Slot, SlotExercise } from '../../../../shared/day'
import type { Exercise } from '../../../../shared/exercise'
import { shouldAskToRecord, type LogStatus } from '../../../../shared/session'

/** The last Finish/Skip, kept so it can be taken back until the next exercise starts. */
export interface LastLog {
  logId: number
  status: LogStatus
  name: string
  /** The slot it was for, and how things stood there before logging */
  index: number
  pickedId: number
  bpmText: string | null
  elapsedMs: number
  /** Logged mid-exercise (not time up): undo puts it back there, paused */
  resume: boolean
}

/**
 * A running practice: the day is frozen at start, so edits made meanwhile don't apply.
 * The exception is observations and starting BPM edited from this screen.
 */
export interface Run {
  sessionId: number
  /** As saved: swaps are kept apart and applied on top */
  day: Day
  /** performance.now() */
  startedAt: number
}

/** Something else played in a slot, just this time. The saved day doesn't change. */
export interface Swap {
  slot: Slot
  /** For songs: what it's played on, starting with the instrument of what it replaced */
  songInstrumentId: number | null
}

export type Phase = 'queued' | 'running' | 'done'

const toSlotExercise = (e: Exercise): SlotExercise => ({
  id: e.id,
  instrumentId: e.instrumentId,
  name: e.name,
  description: e.description,
  bpm: e.bpm,
  allocatedSeconds: e.allocatedSeconds
})

/** The slot a swapped-in exercise gets. A song gets a Song slot, so the song can still be changed. */
export const slotFor = (e: Exercise, all: Exercise[]): Slot => ({
  song: e.kind === 'song',
  exercises: (e.kind === 'song' ? all.filter((x) => x.kind === 'song') : [e]).map(toSlotExercise),
  preselectedId: e.id
})

export const slotName = (s: Slot): string =>
  s.song ? 'Song' : s.exercises.map((e) => e.name).join(' / ')

export const preselected = (slot: Slot): SlotExercise =>
  slot.exercises.find((e) => e.id === slot.preselectedId) ?? slot.exercises[0]

export type Results = Record<number, { status: LogStatus; exerciseId: number }>
export const countOf = (results: Results, status: LogStatus): number =>
  Object.values(results).filter((r) => r.status === status).length
export const mostlyUndone = (results: Results, total: number): boolean =>
  shouldAskToRecord(countOf(results, 'completed'), countOf(results, 'skipped'), total)

/** Everything about the session on screen, from before it starts until it's put away. */
export interface SessionState {
  /** null = not started: the day is only queued */
  run: Run | null
  /** The current slot */
  index: number
  phase: Phase
  results: Results
  /** By slot index */
  swaps: Record<number, Swap>
  /** The alternative (or song) picked in the current slot; null = the preselected one */
  pickedId: number | null
  /** The current exercise's BPM as typed; null = its own */
  bpmText: string | null
  clockStart: ClockStart
  /** Paused by hand: stops the clock whatever the mic hears */
  paused: boolean
  metronomeOn: boolean
  lastLog: LastLog | null
  /** The day was completed, but mostly by skipping: ask whether it counts */
  askRecord: boolean
  /** Saving failed; the session stays where it was so nothing is lost */
  error: string | null
}

/** A slot waiting to be played, with nothing left over from the one before. */
export const queuedAt = (
  index: number
): Pick<
  SessionState,
  'index' | 'phase' | 'pickedId' | 'bpmText' | 'clockStart' | 'paused' | 'metronomeOn'
> => ({
  index,
  phase: 'queued',
  pickedId: null,
  bpmText: null,
  clockStart: { ms: 0 },
  paused: false,
  metronomeOn: false
})

export const NOT_STARTED: SessionState = {
  ...queuedAt(0),
  run: null,
  results: {},
  swaps: {},
  lastLog: null,
  askRecord: false,
  error: null
}
