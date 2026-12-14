import type { Migration } from './index'

// Two changes that came together:
// - Instruments. Every exercise belongs to one; songs don't (they're played on whichever,
//   picked when the song comes up, and each log records it). Everything before this was
//   played on guitar, so existing exercises and all past logs become Guitar.
// - Blocks. A weekday can hold several days (practice blocks), in order, instead of one.
//   WeekSchedule is rebuilt keyed by (weekday, position); a rest day is a weekday with no rows.
export const instrumentsAndBlocks: Migration = {
  version: 5,
  name: 'instruments_and_blocks',
  up: `
    CREATE TABLE Instrument (
      id   INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0)
    );
    INSERT INTO Instrument (id, name) VALUES (1, 'Guitar'), (2, 'Bass');

    -- Set for exercises, NULL for songs (validateExerciseInput enforces it: adding a CHECK
    -- here would mean rebuilding the table).
    ALTER TABLE Exercise ADD COLUMN instrument_id INTEGER REFERENCES Instrument(id);
    UPDATE Exercise SET instrument_id = 1 WHERE kind = 'exercise';

    -- What it was played on, copied at log time like exercise_id (and, like it, not a foreign
    -- key). NULL = not known, e.g. a skipped Song slot.
    ALTER TABLE ExerciseLog ADD COLUMN instrument_id INTEGER;
    UPDATE ExerciseLog SET instrument_id = 1;

    CREATE TABLE WeekSchedule_new (
      weekday  TEXT    NOT NULL CHECK (weekday IN ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')),
      position INTEGER NOT NULL CHECK (position >= 0),  -- block order within the day
      day_id   INTEGER NOT NULL REFERENCES Day(id) ON DELETE CASCADE,
      PRIMARY KEY (weekday, position)
    ) WITHOUT ROWID;
    INSERT INTO WeekSchedule_new (weekday, position, day_id)
      SELECT weekday, 0, day_id FROM WeekSchedule WHERE day_id IS NOT NULL;
    DROP TABLE WeekSchedule;
    ALTER TABLE WeekSchedule_new RENAME TO WeekSchedule;
  `
}
