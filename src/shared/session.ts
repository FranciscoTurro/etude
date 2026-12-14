export type LogStatus = 'completed' | 'skipped'

/**
 * Skipping a Song slot skips song playing, not whichever song it had queued, so it's
 * logged under this id and name instead of a song's. Real exercise ids are positive.
 */
export const SONG_PLAYING_ID = -1
export const SONG_PLAYING_NAME = 'Song playing'

export interface ExerciseLogInput {
  sessionId: number
  exerciseId: number
  exerciseName: string
  /** What it was played on (for a song, the instrument picked for it). null = not known, e.g. a skipped Song slot. */
  instrumentId: number | null
  status: LogStatus
  bpm: number | null
  /** Allocated time; for songs, the seconds actually played (null if none/unknown). */
  secondsAllocated: number | null
}
