import { getDb } from './index'
import { validateInstrumentName, type Instrument } from '../../shared/instrument'
import { SETTING, thresholdKey } from '../../shared/settings'

export function listInstruments(): Instrument[] {
  return getDb().prepare('SELECT id, name FROM Instrument ORDER BY id').all() as Instrument[]
}

function cleanName(name: string, id: number | null): string {
  const error = validateInstrumentName(name, listInstruments(), id)
  if (error) throw new Error(error)
  return name.trim()
}

export function createInstrument(name: string): void {
  const clean = cleanName(name, null)
  // Logs keep the ids of deleted instruments, so a new one must never reuse one of those.
  getDb()
    .prepare(
      `INSERT INTO Instrument (id, name) VALUES (
         1 + MAX((SELECT COALESCE(MAX(id), 0) FROM Instrument),
                 (SELECT COALESCE(MAX(instrument_id), 0) FROM ExerciseLog)), ?)`
    )
    .run(clean)
}

export function renameInstrument(id: number, name: string): void {
  const clean = cleanName(name, id)
  if (!getDb().prepare('UPDATE Instrument SET name = ? WHERE id = ?').run(clean, id).changes) {
    throw new Error(`Instrument ${id} not found`)
  }
}

/** Only unused instruments can go. Past logs stay, counted under "Removed instruments". */
export function deleteInstrument(id: number): void {
  const db = getDb()
  db.transaction(() => {
    if (listInstruments().length <= 1) throw new Error('You need at least one instrument')
    const used = db
      .prepare('SELECT COUNT(*) FROM Exercise WHERE instrument_id = ?')
      .pluck()
      .get(id) as number
    if (used > 0) {
      throw new Error(
        `${used} ${used === 1 ? 'exercise uses' : 'exercises use'} it. Change or delete ${used === 1 ? 'it' : 'them'} first`
      )
    }
    if (!db.prepare('DELETE FROM Instrument WHERE id = ?').run(id).changes) {
      throw new Error(`Instrument ${id} not found`)
    }
    db.prepare('DELETE FROM Setting WHERE key = ?').run(thresholdKey(id))
    db.prepare('DELETE FROM Setting WHERE key = ? AND value = ?').run(
      SETTING.songInstrumentId,
      String(id)
    )
  })()
}
