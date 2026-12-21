import { getDb } from './index'
import type { Instrument } from '../../shared/instrument'
import {
  validateExerciseInput,
  type Exercise,
  type ExerciseInput,
  type ExercisePatch,
  type ExerciseKind
} from '../../shared/exercise'

interface ExerciseRow {
  id: number
  kind: ExerciseKind
  instrument_id: number | null
  name: string
  description: string
  bpm: number | null
  allocated_seconds: number | null
  created_at: string
  updated_at: string
}

const toExercise = (r: ExerciseRow): Exercise => ({
  id: r.id,
  kind: r.kind,
  instrumentId: r.instrument_id,
  name: r.name,
  description: r.description,
  bpm: r.bpm,
  allocatedSeconds: r.allocated_seconds,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

function clean(input: ExerciseInput): ExerciseInput {
  const errors = validateExerciseInput(input)
  const first = Object.values(errors)[0]
  if (first) throw new Error(first)
  return { ...input, name: input.name.trim(), description: input.description.trim() }
}

function get(id: number): Exercise {
  const row = getDb().prepare('SELECT * FROM Exercise WHERE id = ?').get(id) as
    ExerciseRow | undefined
  if (!row) throw new Error(`Exercise ${id} not found`)
  return toExercise(row)
}

export function listExercises(): Exercise[] {
  const rows = getDb()
    .prepare('SELECT * FROM Exercise ORDER BY name COLLATE NOCASE, id')
    .all() as ExerciseRow[]
  return rows.map(toExercise)
}

export function createExercise(input: ExerciseInput): Exercise {
  const e = clean(input)
  const { lastInsertRowid } = getDb()
    .prepare(
      `INSERT INTO Exercise (kind, instrument_id, name, description, bpm, allocated_seconds)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(e.kind, e.instrumentId, e.name, e.description, e.bpm, e.allocatedSeconds)
  return get(Number(lastInsertRowid))
}

/** The kind can't change: a song slot and an exercise slot aren't interchangeable. */
export function updateExercise(id: number, input: ExerciseInput): Exercise {
  const e = clean(input)
  if (get(id).kind !== e.kind) throw new Error("An exercise can't become a song, or the other way")
  getDb()
    .prepare(
      `UPDATE Exercise SET instrument_id = ?, name = ?, description = ?, bpm = ?, allocated_seconds = ?
       WHERE id = ?`
    )
    .run(e.instrumentId, e.name, e.description, e.bpm, e.allocatedSeconds, id)
  return get(id)
}

/** Changes just the observations and/or BPM, keeping everything else as it is. */
export function patchExercise(id: number, patch: ExercisePatch): Exercise {
  const cur = get(id)
  return updateExercise(id, {
    kind: cur.kind,
    instrumentId: cur.instrumentId,
    name: cur.name,
    description: patch.description ?? cur.description,
    bpm: patch.bpm !== undefined ? patch.bpm : cur.bpm,
    allocatedSeconds: cur.allocatedSeconds
  })
}

/** New id, no history, no day slots. */
export function duplicateExercise(id: number): Exercise {
  const src = get(id)
  return createExercise({
    kind: src.kind,
    instrumentId: src.instrumentId,
    name: `${src.name} (copy)`,
    description: src.description,
    bpm: src.bpm,
    allocatedSeconds: src.allocatedSeconds
  })
}

/** Names of the days an exercise appears in, for the delete confirmation. */
export function daysUsingExercise(id: number): string[] {
  return getDb()
    .prepare(
      `SELECT DISTINCT d.name FROM DayExercise de JOIN Day d ON d.id = de.day_id
       WHERE de.exercise_id = ? ORDER BY d.name COLLATE NOCASE`
    )
    .pluck()
    .all(id) as string[]
}

/** Removes the exercise and its day slots (FK cascade). Practice logs are untouched. */
export function deleteExercise(id: number): void {
  const { changes } = getDb().prepare('DELETE FROM Exercise WHERE id = ?').run(id)
  if (!changes) throw new Error(`Exercise ${id} not found`)
}

export function listInstruments(): Instrument[] {
  return getDb().prepare('SELECT id, name FROM Instrument ORDER BY id').all() as Instrument[]
}
