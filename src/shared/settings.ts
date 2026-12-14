/** Keys of the Setting table. Values are always stored as strings. */
export const SETTING = {
  userName: 'user_name',
  audioInputId: 'audio_input_id',
  /**
   * dBFS level above which the practice clock runs. Each instrument has its own, under
   * thresholdKey(id); this one is the fallback for instruments that haven't set theirs.
   */
  audioThresholdDb: 'audio_threshold_db',
  /** '1' | '0'. Missing = on. */
  metronomeEnabled: 'metronome_enabled',
  /** Metronome tempo for exercises that have no BPM of their own. */
  metronomeBpm: 'metronome_bpm',
  /** 0–100. */
  metronomeVolume: 'metronome_volume',
  /** '1' | '0'. When on, the clock only runs while there's sound. Missing = on. */
  clockListens: 'clock_listens',
  /** Instrument id songs were last played on; the next song starts on it. */
  songInstrumentId: 'song_instrument_id',
  /** 'light' | 'dark'. Missing = follow the OS. */
  theme: 'theme',
  /**
   * Local 'YYYY-MM-DD'. All stats only count practice from this date on (earlier history was
   * imported, its timings estimated). Missing = all history counts.
   */
  recordsSince: 'records_since'
} as const

export type Theme = 'light' | 'dark'
export const isTheme = (v: unknown): v is Theme => v === 'light' || v === 'dark'

export const DEFAULT_METRONOME_BPM = 100
export const DEFAULT_METRONOME_VOLUME = 60

export type Settings = Record<string, string>

export const DEFAULT_THRESHOLD_DB = -45
/** Setting key of one instrument's sound threshold. */
export const thresholdKey = (instrumentId: number): string =>
  `${SETTING.audioThresholdDb}:${instrumentId}`
/** How long the clock keeps running after the input goes quiet. */
export const SILENCE_HOLD_MS = 5000
