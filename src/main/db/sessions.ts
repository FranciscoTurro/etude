import { getDb } from './index'
import type { ExerciseLogInput } from '../../shared/session'
import { toLocalDate } from '../../shared/dates'

/** Starts a practice run for a day; the day's name is copied so history survives renames/deletes. */
export function startSession(dayId: number): number {
  const db = getDb()
  const day = db.prepare('SELECT name FROM Day WHERE id = ?').get(dayId) as
    { name: string } | undefined
  if (!day) throw new Error(`Day ${dayId} not found`)
  const { lastInsertRowid } = db
    .prepare('INSERT INTO PracticeSession (date, day_id, day_name) VALUES (?, ?, ?)')
    .run(toLocalDate(), dayId, day.name)
  return Number(lastInsertRowid)
}

/** Resolves to the new log's id (for undo). */
export function logExercise(input: ExerciseLogInput): number {
  if (input.status !== 'completed' && input.status !== 'skipped') {
    throw new Error(`Invalid status: ${input.status}`)
  }
  const { lastInsertRowid } = getDb()
    .prepare(
      `INSERT INTO ExerciseLog
         (session_id, exercise_id, exercise_name, instrument_id, status, bpm, seconds_allocated)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.sessionId,
      input.exerciseId,
      input.exerciseName,
      input.instrumentId,
      input.status,
      input.bpm,
      input.secondsAllocated
    )
  return Number(lastInsertRowid)
}

/**
 * Takes back a log made by accident. Only a session's latest log can go, and its session
 * is reopened (logging its last exercise is what finished it).
 */
export function undoLog(logId: number): void {
  const db = getDb()
  db.transaction(() => {
    const log = db.prepare('SELECT session_id FROM ExerciseLog WHERE id = ?').get(logId) as
      { session_id: number } | undefined
    if (!log) throw new Error(`Log ${logId} not found`)
    const latest = db
      .prepare(
        'SELECT id FROM ExerciseLog WHERE session_id = ? ORDER BY logged_at DESC, id DESC LIMIT 1'
      )
      .pluck()
      .get(log.session_id)
    if (latest !== logId) throw new Error('Only the last exercise logged can be undone')
    db.prepare('DELETE FROM ExerciseLog WHERE id = ?').run(logId)
    db.prepare('UPDATE PracticeSession SET finished_at = NULL WHERE id = ?').run(log.session_id)
  })()
}

/**
 * Days (blocks) already practiced today: a finished session with something logged.
 * Practice uses it to queue the next block of the day.
 */
export function dayIdsDoneToday(): number[] {
  return getDb()
    .prepare(
      `SELECT DISTINCT day_id FROM PracticeSession s
       WHERE date = ? AND day_id IS NOT NULL AND finished_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM ExerciseLog l WHERE l.session_id = s.id)`
    )
    .pluck()
    .all(toLocalDate()) as number[]
}

export function finishSession(sessionId: number): void {
  getDb()
    .prepare(
      `UPDATE PracticeSession SET finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ? AND finished_at IS NULL`
    )
    .run(sessionId)
}

/**
 * Ends a session that was abandoned (app closed mid-run): it ends at its last log,
 * so the time after that isn't counted. With no logs it ends where it started.
 */
export function abandonSession(sessionId: number): void {
  getDb()
    .prepare(
      `UPDATE PracticeSession
       SET finished_at = COALESCE(
         (SELECT MAX(logged_at) FROM ExerciseLog WHERE session_id = PracticeSession.id),
         started_at)
       WHERE id = ? AND finished_at IS NULL`
    )
    .run(sessionId)
}

/** Closes sessions left open by a crash or a forced quit, the same way. */
export function abandonOpenSessions(): void {
  const ids = getDb().prepare('SELECT id FROM PracticeSession WHERE finished_at IS NULL').all() as {
    id: number
  }[]
  for (const { id } of ids) abandonSession(id)
}
