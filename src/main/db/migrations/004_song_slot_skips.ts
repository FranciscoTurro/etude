import type { Migration } from './index'
import { SONG_PLAYING_ID, SONG_PLAYING_NAME } from '../../../shared/session'

// Skipping a Song slot used to log whichever song it had queued. It's the slot that was
// skipped, so those logs become "Song playing" (see SONG_PLAYING_ID). Skips of songs that
// have since been deleted can't be told apart from exercises and stay as they are.
export const songSlotSkips: Migration = {
  version: 4,
  name: 'song_slot_skips',
  up: (db) => {
    db.prepare(
      `UPDATE ExerciseLog SET exercise_id = ?, exercise_name = ?, bpm = NULL, seconds_allocated = NULL
       WHERE status = 'skipped' AND exercise_id IN (SELECT id FROM Exercise WHERE kind = 'song')`
    ).run(SONG_PLAYING_ID, SONG_PLAYING_NAME)
  }
}
