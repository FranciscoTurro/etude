import type { Migration } from './index'

// Sessions used to be kept even when they ended before anything was logged, and showed up
// in the history as an empty day. Now those are dropped as they end (see finishSession).
export const dropEmptySessions: Migration = {
  version: 6,
  name: 'drop_empty_sessions',
  up: `DELETE FROM PracticeSession WHERE id NOT IN (SELECT session_id FROM ExerciseLog);`
}
