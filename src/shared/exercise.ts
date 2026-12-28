/** Songs are exercises too (same BPM history and graphs), but untimed and kept in their own tab. */
export type ExerciseKind = 'exercise' | 'song'

export interface Exercise {
  id: number
  kind: ExerciseKind
  /** null for songs: they're played on any instrument, picked when they come up. */
  instrumentId: number | null
  name: string
  description: string
  bpm: number | null
  /** null for songs: they last as long as they last. */
  allocatedSeconds: number | null
  createdAt: string
  updatedAt: string
}

export interface ExerciseInput {
  kind: ExerciseKind
  /** Required for exercises, null for songs */
  instrumentId: number | null
  name: string
  description: string
  bpm: number | null
  allocatedSeconds: number | null
}

/** An edit made from the practice screen: only what can change mid-practice. */
export interface ExercisePatch {
  description?: string
  /** null clears it (the exercise then has no BPM to log). */
  bpm?: number | null
}

export const MAX_BPM = 400
export const isValidBpm = (bpm: number): boolean =>
  Number.isInteger(bpm) && bpm > 0 && bpm <= MAX_BPM
export const INVALID_BPM = `BPM must be a whole number between 1 and ${MAX_BPM}`

export type ExerciseInputErrors = Partial<Record<keyof ExerciseInput, string>>

/** Shared by the form (for messages) and the main process (as the real gate). */
export function validateExerciseInput(input: ExerciseInput): ExerciseInputErrors {
  const errors: ExerciseInputErrors = {}
  if (input.kind !== 'exercise' && input.kind !== 'song') errors.kind = 'Invalid kind'
  if (input.kind === 'song') {
    if (input.instrumentId !== null) errors.instrumentId = 'Songs are not tied to an instrument'
  } else if (
    input.instrumentId === null ||
    !Number.isInteger(input.instrumentId) ||
    input.instrumentId <= 0
  ) {
    errors.instrumentId = 'Pick an instrument'
  }
  if (!input.name.trim()) errors.name = 'Name is required'
  if (input.bpm !== null && !isValidBpm(input.bpm)) errors.bpm = INVALID_BPM
  if (input.kind === 'song') {
    if (input.allocatedSeconds !== null) errors.allocatedSeconds = 'Songs have no allocated time'
  } else if (
    input.allocatedSeconds === null ||
    !Number.isInteger(input.allocatedSeconds) ||
    input.allocatedSeconds <= 0
  ) {
    errors.allocatedSeconds = 'Allocated time must be more than 0'
  }
  return errors
}

export function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** formatDuration, with a dash for untimed (songs). */
export const formatMaybeDuration = (seconds: number | null): string =>
  seconds === null ? '—' : formatDuration(seconds)
