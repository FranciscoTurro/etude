import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckIcon,
  MetronomeIcon,
  MusicIcon,
  PauseIcon,
  PlayIcon,
  SkipForwardIcon,
  SquareIcon,
  Undo2Icon,
  Volume2Icon,
  VolumeXIcon
} from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { useAudioInput } from '@/hooks/useAudioInput'
import { useMetronome } from '@/hooks/useMetronome'
import { playFinishChime, setClickVolume } from '@/lib/sounds'
import { errorText } from '@/lib/errors'
import { AudioPanel } from './AudioPanel'
import { Segmented } from '@/components/common/Segmented'
import { MetronomePanel } from './MetronomePanel'
import { SongPicker } from './SongPicker'
import { SwapPicker } from './SwapPicker'
import { ExerciseNotes } from './ExerciseNotes'
import { formatDuration, formatMaybeDuration, type Exercise } from '../../../../shared/exercise'
import type { Day, Slot, SlotExercise } from '../../../../shared/day'
import {
  SONG_PLAYING_ID,
  SONG_PLAYING_NAME,
  shouldAskToRecord,
  type LogStatus
} from '../../../../shared/session'
import {
  WEEKDAY_LABELS,
  remainingSuggestions,
  weekdayOf,
  type WeekScheduleEntry
} from '../../../../shared/week'
import { instrumentName, type Instrument } from '../../../../shared/instrument'
import {
  DEFAULT_METRONOME_BPM,
  DEFAULT_METRONOME_VOLUME,
  DEFAULT_THRESHOLD_DB,
  SETTING,
  SILENCE_HOLD_MS,
  thresholdKey,
  type Settings
} from '../../../../shared/settings'

interface Props {
  exercises: Exercise[] | null
  days: Day[] | null
  week: WeekScheduleEntry[] | null
  instruments: Instrument[]
  settings: Settings | null
  /** Whether this screen is the visible tab (the mic stays open during a session regardless). */
  visible: boolean
  onGoToLibrary: () => void
  /** Called after a session ends so the rotation (preselected alternatives) refreshes. */
  onChanged: () => void
}

/** The last Finish/Skip, kept so it can be taken back until the next exercise starts. */
interface LastLog {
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
interface Run {
  sessionId: number
  /** As saved: swaps are kept apart and applied on top */
  day: Day
}

/** Something else played in a slot, just this time. The saved day doesn't change. */
interface Swap {
  slot: Slot
  /** For songs: what it's played on, starting with the instrument of what it replaced */
  songInstrumentId: number | null
}

type Phase = 'queued' | 'running' | 'done'

const NO_DAY = 'none'

const toSlotExercise = (e: Exercise): SlotExercise => ({
  id: e.id,
  instrumentId: e.instrumentId,
  name: e.name,
  description: e.description,
  bpm: e.bpm,
  allocatedSeconds: e.allocatedSeconds
})

/** The slot a swapped-in exercise gets. A song gets a Song slot, so the song can still be changed. */
const slotFor = (e: Exercise, all: Exercise[]): Slot => ({
  song: e.kind === 'song',
  exercises: (e.kind === 'song' ? all.filter((x) => x.kind === 'song') : [e]).map(toSlotExercise),
  preselectedId: e.id
})

const slotName = (s: Slot): string => (s.song ? 'Song' : s.exercises.map((e) => e.name).join(' / '))

const preselected = (slot: Slot): SlotExercise =>
  slot.exercises.find((e) => e.id === slot.preselectedId) ?? slot.exercises[0]

type Results = Record<number, { status: LogStatus; exerciseId: number }>
const countOf = (results: Results, status: LogStatus): number =>
  Object.values(results).filter((r) => r.status === status).length
const mostlyUndone = (results: Results, total: number): boolean =>
  shouldAskToRecord(countOf(results, 'completed'), countOf(results, 'skipped'), total)

export function PracticeScreen({
  exercises,
  days,
  week,
  instruments,
  settings,
  visible,
  onGoToLibrary,
  onChanged
}: Props): React.JSX.Element {
  // ---- which day ----
  const today = weekdayOf(new Date())
  // The days suggested for today, in order.
  const blocks = useMemo(
    () =>
      (week?.find((w) => w.weekday === today)?.dayIds ?? [])
        .map((id) => days?.find((d) => d.id === id))
        .filter((d): d is Day => !!d),
    [week, days, today]
  )
  const [doneIds, setDoneIds] = useState<number[]>([])
  const doneToday = useMemo(
    () => doneIds.map((id) => days?.find((d) => d.id === id)).filter((d): d is Day => !!d),
    [doneIds, days]
  )
  /** What's still suggested, after whatever was practiced today (suggested or not). */
  const suggested = useMemo(() => remainingSuggestions(blocks, doneToday), [blocks, doneToday])
  const reloadDone = (): Promise<void> => window.api.sessions.doneToday().then(setDoneIds)
  useEffect(() => {
    if (visible) reloadDone()
  }, [visible])
  const [chosenId, setChosenId] = useState<number | null | undefined>(undefined) // undefined = follow suggestions
  const selectedId = chosenId === undefined ? (suggested[0]?.id ?? null) : chosenId
  // A Song slot is empty while there are no songs; there's nothing to play there.
  const liveDay = useMemo(() => {
    const d = days?.find((d) => d.id === selectedId)
    return d ? { ...d, slots: d.slots.filter((s) => s.exercises.length > 0) } : null
  }, [days, selectedId])

  // ---- session state ----
  const [run, setRun] = useState<Run | null>(null)
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>('queued')
  const [results, setResults] = useState<Results>({})
  const [pickedId, setPickedId] = useState<number | null>(null)
  const [bpmText, setBpmText] = useState<string | null>(null) // null = exercise default
  const [confirmEnd, setConfirmEnd] = useState(false)
  /** The day was completed, but mostly by skipping: ask whether it counts. */
  const [askRecord, setAskRecord] = useState(false)
  const [lastLog, setLastLog] = useState<LastLog | null>(null)

  // ---- swaps ----
  const [swaps, setSwaps] = useState<Record<number, Swap>>({}) // by slot index
  const preset = run?.day ?? liveDay
  const day = useMemo(
    () => preset && { ...preset, slots: preset.slots.map((s, i) => swaps[i]?.slot ?? s) },
    [preset, swaps]
  )
  // Before starting, the day can still change under the swaps: another day or other slots
  // drop them, and edited (or deleted) exercises are picked up.
  const started = run !== null
  const structure = liveDay
    ? `${liveDay.id}:${liveDay.slots.map((s) => (s.song ? 'song' : s.exercises.map((e) => e.id).join('/')))}`
    : ''
  useEffect(() => {
    if (!started) setSwaps({})
  }, [structure, started])
  useEffect(() => {
    if (started || !exercises) return
    setSwaps((prev) =>
      Object.fromEntries(
        Object.entries(prev).flatMap(([i, s]) => {
          const e = exercises.find((x) => x.id === s.slot.preselectedId)
          return e ? [[i, { ...s, slot: slotFor(e, exercises) }]] : []
        })
      )
    )
  }, [exercises, started])

  const slot = phase === 'done' ? undefined : day?.slots[index]
  const picked = slot
    ? (slot.exercises.find((e) => e.id === pickedId) ?? preselected(slot))
    : undefined
  const bpmValue = bpmText ?? (picked?.bpm != null ? String(picked.bpm) : '')
  /** Songs have no allocated time: the clock counts up and Done finishes them. */
  const untimed = picked?.allocatedSeconds === null

  // ---- clock ----
  const elapsedRef = useRef(0)
  const [elapsedMs, setElapsedMs] = useState(0)
  /** When the session started (performance.now()); the elapsed counter covers the whole practice. */
  const sessionStartRef = useRef<number | null>(null)
  const [sessionMs, setSessionMs] = useState(0)
  const [clockState, setClockState] = useState<'playing' | 'holding' | 'waiting'>('waiting')
  const [holdLeft, setHoldLeft] = useState(0)
  /** Manual pause: stops the clock whatever the mic hears. */
  const [paused, setPaused] = useState(false)
  // When off, the clock just runs (until paused) instead of waiting for sound.
  const listens = settings?.[SETTING.clockListens] !== '0'
  const listensRef = useRef(listens)
  listensRef.current = listens
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  function setListens(on: boolean): void {
    window.api.settings.set(SETTING.clockListens, on ? '1' : '0').then(onChanged)
  }

  // ---- instrument ----
  // Songs aren't tied to an instrument: you say what you're playing one on when it comes up.
  // It starts on whatever the last song was played on.
  const [songInstrumentDraft, setSongInstrumentDraft] = useState<number | null>(null)
  const savedSongInstrument = Number(settings?.[SETTING.songInstrumentId])
  const songInstrumentFor = (i: number): number | null =>
    [swaps[i]?.songInstrumentId, songInstrumentDraft, savedSongInstrument].find((id) =>
      instruments.some((x) => x.id === id)
    ) ??
    instruments[0]?.id ??
    null
  const songInstrumentId = songInstrumentFor(index)
  function changeSongInstrument(id: number): void {
    setSongInstrumentDraft(id)
    setSwaps((prev) =>
      prev[index] ? { ...prev, [index]: { ...prev[index], songInstrumentId: id } } : prev
    )
    window.api.settings.set(SETTING.songInstrumentId, String(id))
  }
  /** What the current exercise or song is played on. */
  const playingOn = picked ? (picked.instrumentId ?? songInstrumentId) : null

  // ---- audio ----
  // Each instrument has its own threshold (a bass and a guitar don't reach the mic alike);
  // one that never set its own starts from the shared one.
  const thresholdSetting = playingOn !== null ? thresholdKey(playingOn) : SETTING.audioThresholdDb
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, number>>({})
  const savedDb = (key: string): number | undefined => {
    const v = settings?.[key]
    return v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined
  }
  const thresholdDb =
    thresholdDrafts[thresholdSetting] ??
    savedDb(thresholdSetting) ??
    thresholdDrafts[SETTING.audioThresholdDb] ??
    savedDb(SETTING.audioThresholdDb) ??
    DEFAULT_THRESHOLD_DB
  const [deviceId, setDeviceId] = useState<string | undefined>(undefined)
  const settingsLoaded = useRef(false)
  useEffect(() => {
    if (!settings || settingsLoaded.current) return
    settingsLoaded.current = true
    setDeviceId(settings[SETTING.audioInputId] || undefined)
  }, [settings])

  const audio = useAudioInput({ deviceId, enabled: visible || run !== null, thresholdDb })

  const saveThreshold = useRef<ReturnType<typeof setTimeout>>(undefined)
  function changeThreshold(db: number): void {
    const key = thresholdSetting
    setThresholdDrafts((d) => ({ ...d, [key]: db }))
    clearTimeout(saveThreshold.current)
    saveThreshold.current = setTimeout(() => window.api.settings.set(key, String(db)), 400)
  }
  function changeDevice(id: string): void {
    setDeviceId(id)
    window.api.settings.set(SETTING.audioInputId, id)
  }

  // ---- metronome ----
  // Follows the exercise's (session) BPM; exercises without one use the metronome's own tempo.
  const metronomeEnabled = settings?.[SETTING.metronomeEnabled] !== '0'
  function setMetronomeEnabled(on: boolean): void {
    window.api.settings.set(SETTING.metronomeEnabled, on ? '1' : '0').then(onChanged)
  }
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null)
  const metronomeVolume =
    volumeDraft ?? Number(settings?.[SETTING.metronomeVolume] ?? DEFAULT_METRONOME_VOLUME)
  useEffect(() => setClickVolume(metronomeVolume), [metronomeVolume])
  const saveVolume = useRef<ReturnType<typeof setTimeout>>(undefined)
  function changeMetronomeVolume(volume: number): void {
    setVolumeDraft(volume)
    clearTimeout(saveVolume.current)
    saveVolume.current = setTimeout(
      () => window.api.settings.set(SETTING.metronomeVolume, String(volume)),
      400
    )
  }
  const [freeBpmText, setFreeBpmText] = useState<string | null>(null)
  const savedFreeBpm = Number(settings?.[SETTING.metronomeBpm])
  const freeBpm = freeBpmText ?? String(savedFreeBpm > 0 ? savedFreeBpm : DEFAULT_METRONOME_BPM)
  const metronomeFromExercise = picked?.bpm != null
  const metronomeText = metronomeFromExercise ? bpmValue : freeBpm
  const [metronomeOn, setMetronomeOn] = useState(false)
  const metronomeBpm = Number(metronomeText)
  const beat = useMetronome(
    metronomeBpm,
    metronomeEnabled &&
      metronomeOn &&
      !paused &&
      !!picked &&
      Number.isFinite(metronomeBpm) &&
      metronomeBpm > 0
  )
  const saveFreeBpm = useRef<ReturnType<typeof setTimeout>>(undefined)
  function changeMetronomeBpm(text: string): void {
    if (metronomeFromExercise) return setBpmText(text)
    setFreeBpmText(text)
    clearTimeout(saveFreeBpm.current)
    const n = Number(text)
    if (Number.isFinite(n) && n > 0) {
      saveFreeBpm.current = setTimeout(
        () => window.api.settings.set(SETTING.metronomeBpm, String(Math.round(n))),
        400
      )
    }
  }

  // ---- edits from this screen ----
  /** Observations / starting BPM saved from here: shown at once, even in a running session. */
  function applyExerciseEdit(updated: Exercise): void {
    const patch = (s: Slot): Slot => ({
      ...s,
      exercises: s.exercises.map((e) =>
        e.id === updated.id ? { ...e, description: updated.description, bpm: updated.bpm } : e
      )
    })
    setRun((r) => (r ? { ...r, day: { ...r.day, slots: r.day.slots.map(patch) } } : r))
    setSwaps((prev) =>
      Object.fromEntries(Object.entries(prev).map(([i, s]) => [i, { ...s, slot: patch(s.slot) }]))
    )
    onChanged() // the library, and the day once this session is over
  }
  /** The tempo being played, as the exercise's new starting point. */
  const typedBpm = Number(bpmValue)
  const canSaveStartBpm =
    !!picked &&
    picked.bpm !== null &&
    Number.isInteger(typedBpm) &&
    typedBpm > 0 &&
    typedBpm <= 400 &&
    typedBpm !== picked.bpm
  async function saveStartBpm(): Promise<void> {
    if (!picked || !canSaveStartBpm) return
    try {
      applyExerciseEdit(await window.api.exercises.patch(picked.id, { bpm: typedBpm }))
    } catch (err) {
      setSessionError(`Couldn't save the starting BPM: ${errorText(err)}`)
    }
  }

  /** What a slot shows: what was played, else what's picked or preselected. */
  function choiceFor(i: number, s: Slot): SlotExercise {
    return (
      s.exercises.find((e) => e.id === results[i]?.exerciseId) ??
      (i === index && picked ? picked : preselected(s))
    )
  }

  // ---- actions ----
  const busy = useRef(false)

  async function ensureRun(): Promise<Run> {
    if (run) return run
    if (!liveDay) throw new Error('No day selected')
    const next = { sessionId: await window.api.sessions.start(liveDay.id), day: liveDay }
    sessionStartRef.current = performance.now()
    setSessionMs(0)
    setRun(next)
    return next
  }

  function resetClock(): void {
    elapsedRef.current = 0
    setElapsedMs(0)
    setClockState('waiting')
    setPaused(false)
  }

  /** Set when saving to the DB failed; the session stays where it was so nothing is lost. */
  const [sessionError, setSessionError] = useState<string | null>(null)

  async function play(): Promise<void> {
    if (!slot || busy.current) return
    busy.current = true
    try {
      await ensureRun()
      setSessionError(null)
      setLastLog(null) // starting the next one is moving on
      resetClock()
      setPhase('running')
      setMetronomeOn(true)
    } catch (err) {
      setSessionError(`Couldn't start the session: ${errorText(err)}`)
    } finally {
      busy.current = false
    }
  }

  /** Plays something else in a slot that isn't logged yet, just this time. null = the original. */
  function swapSlot(i: number, exercise: Exercise | null): void {
    if (busy.current || results[i] || !day) return
    const songInstrumentId = choiceFor(i, day.slots[i]).instrumentId ?? songInstrumentFor(i)
    setSwaps((prev) => {
      const next = { ...prev }
      if (exercise) next[i] = { slot: slotFor(exercise, exercises ?? []), songInstrumentId }
      else delete next[i]
      return next
    })
    if (i !== index) return
    // Whatever was in progress there is dropped, not logged.
    setPickedId(null)
    setBpmText(null)
    setMetronomeOn(false)
    resetClock()
    setPhase('queued')
  }

  /** Logs the current slot and queues the next one (or finishes the session). */
  async function logAndAdvance(status: LogStatus): Promise<void> {
    if (!slot || !picked || busy.current) return
    busy.current = true
    try {
      const r = await ensureRun()
      // Completing logs what was played; skipping logs the slot's preselected alternative,
      // or for a Song slot "Song playing": the slot was skipped, not the song it had queued.
      const ex =
        status === 'completed'
          ? picked
          : slot.song
            ? {
                id: SONG_PLAYING_ID,
                instrumentId: null, // skipped: nothing was played on anything
                name: SONG_PLAYING_NAME,
                bpm: null,
                allocatedSeconds: null
              }
            : preselected(slot)
      const typed = Number(bpmValue)
      const bpm =
        ex.bpm === null
          ? null
          : status === 'completed' && Number.isInteger(typed) && typed > 0
            ? typed
            : ex.bpm
      // Untimed (songs): credit the time actually played, if any.
      const elapsed = elapsedRef.current
      const played = Math.round(elapsed / 1000)
      const timeUp = allocatedRef.current !== null && elapsed >= allocatedRef.current
      const logId = await window.api.sessions.log({
        sessionId: r.sessionId,
        exerciseId: ex.id,
        exerciseName: ex.name,
        // A song is logged on the instrument picked for it; a skipped one on none.
        instrumentId: ex.instrumentId ?? (status === 'completed' ? playingOn : null),
        status,
        bpm,
        secondsAllocated:
          ex.allocatedSeconds ?? (status === 'completed' && played > 0 ? played : null)
      })
      if (status === 'completed') playFinishChime()

      setSessionError(null)
      setLastLog({
        logId,
        status,
        name: ex.name,
        index,
        pickedId: picked.id,
        bpmText,
        elapsedMs: elapsed,
        resume: phase === 'running' && !timeUp
      })
      const nextResults = { ...results, [index]: { status, exerciseId: ex.id } }
      setResults(nextResults)
      setPickedId(null)
      setBpmText(null)
      setMetronomeOn(false)
      resetClock()
      if (index + 1 >= r.day.slots.length) {
        await window.api.sessions.finish(r.sessionId)
        await reloadDone().catch(() => {}) // before "done", which offers what's still suggested
        setPhase('done')
        setAskRecord(mostlyUndone(nextResults, r.day.slots.length))
        onChanged()
      } else {
        setIndex(index + 1)
        setPhase('queued')
      }
    } catch (err) {
      // Pausing stops the clock from retrying the save every tick once time is up.
      // Resume (or Done/Skip) tries again.
      setPaused(true)
      setSessionError(`Couldn't save this exercise: ${errorText(err)}`)
    } finally {
      busy.current = false
    }
  }

  /** Takes back the last Finish/Skip: deletes its log and returns to that exercise. */
  async function undoLast(): Promise<void> {
    if (!lastLog || !run || busy.current) return
    busy.current = true
    const u = lastLog
    const wasDone = phase === 'done'
    try {
      await window.api.sessions.undoLog(u.logId)
      setLastLog(null)
      setSessionError(null)
      setResults((prev) => {
        const next = { ...prev }
        delete next[u.index]
        return next
      })
      setIndex(u.index)
      setPickedId(u.pickedId)
      setBpmText(u.bpmText)
      elapsedRef.current = u.resume ? u.elapsedMs : 0
      setElapsedMs(elapsedRef.current)
      setClockState('waiting')
      // Mid-exercise: back where it was, paused (Space resumes). Otherwise queued again.
      setPaused(u.resume)
      setMetronomeOn(u.resume)
      setPhase(u.resume ? 'running' : 'queued')
      if (wasDone) {
        reloadDone()
        onChanged()
      }
    } catch (err) {
      setSessionError(`Couldn't undo: ${errorText(err)}`)
    } finally {
      busy.current = false
    }
  }

  /**
   * Back to the queue. `next` picks what's queued (default: follow today's suggestions).
   * `discard` deletes the session instead of recording it.
   */
  async function endSession(next?: number | null, discard = false): Promise<void> {
    try {
      if (run && discard) await window.api.sessions.discard(run.sessionId)
      else if (run && phase !== 'done') await window.api.sessions.finish(run.sessionId)
    } catch (err) {
      setSessionError(`Couldn't end the session: ${errorText(err)}`)
      return
    }
    setSessionError(null)
    setRun(null)
    setIndex(0)
    setPhase('queued')
    setResults({})
    setSwaps({})
    setAskRecord(false)
    setLastLog(null)
    setPickedId(null)
    setBpmText(null)
    setMetronomeOn(false)
    resetClock()
    sessionStartRef.current = null
    setSessionMs(0)
    setChosenId(next)
    await reloadDone()
    onChanged()
  }

  /** From the header: before starting, or once a session is complete. */
  function chooseDay(id: number | null): void {
    if (run) return void endSession(id)
    setChosenId(id)
    setSwaps({})
    setPickedId(null)
    setBpmText(null)
  }

  // The clock only advances while there's sound (or within the hold after it).
  const advanceRef = useRef(logAndAdvance)
  advanceRef.current = logAndAdvance
  const allocatedMs = picked?.allocatedSeconds != null ? picked.allocatedSeconds * 1000 : null
  const allocatedRef = useRef(allocatedMs)
  allocatedRef.current = allocatedMs
  const noMicRef = useRef(false)
  noMicRef.current = audio.error !== null

  useEffect(() => {
    if (phase !== 'running') return
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const dt = now - last
      last = now
      if (pausedRef.current) return
      const sinceSound = now - audio.lastAboveRef.current
      const free = noMicRef.current || !listensRef.current
      const counting = free || sinceSound < SILENCE_HOLD_MS
      setClockState(free || sinceSound < 150 ? 'playing' : counting ? 'holding' : 'waiting')
      setHoldLeft(Math.ceil((SILENCE_HOLD_MS - sinceSound) / 1000))
      if (!counting) return
      elapsedRef.current += dt
      setElapsedMs(elapsedRef.current)
      if (allocatedRef.current !== null && elapsedRef.current >= allocatedRef.current) {
        advanceRef.current('completed')
      }
    }, 100)
    return () => clearInterval(timer)
  }, [phase, index, audio.lastAboveRef])

  // Whole-practice clock: runs from the session's start until it's complete (then freezes).
  const sessionLive = run !== null && phase !== 'done'
  useEffect(() => {
    if (!sessionLive) return
    const tick = (): void => {
      if (sessionStartRef.current !== null)
        setSessionMs(performance.now() - sessionStartRef.current)
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [sessionLive])

  // Main asks before the window closes while this is set.
  const activeSessionId = run && phase !== 'done' ? run.sessionId : null
  const mostlyUndoneNow = mostlyUndone(results, day?.slots.length ?? 0)
  useEffect(() => {
    window.api.sessions.setActive(activeSessionId, mostlyUndoneNow)
  }, [activeSessionId, mostlyUndoneNow])

  // Space: play when queued, pause/resume while running.
  const spaceRef = useRef<() => void>(() => {})
  const undoRef = useRef(undoLast)
  undoRef.current = undoLast
  spaceRef.current = () => {
    if (phase === 'queued') play()
    else if (phase === 'running') setPaused((p) => !p)
  }
  useEffect(() => {
    if (!visible) return
    const isSpace = (e: KeyboardEvent): boolean =>
      e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
    const ignored = (e: KeyboardEvent): boolean => {
      const t = e.target as HTMLElement | null
      // Sliders and switches stay focused after use, and Space must still pause then.
      const typing = 'input:not([type="range"], [type="checkbox"]), textarea, select'
      if (t?.closest(`${typing}, [contenteditable="true"]`)) return true
      // Leave Space alone while a dialog, menu or dropdown is open.
      return !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]')
    }
    const down = (e: KeyboardEvent): void => {
      // Ctrl+Z takes back the last Finish/Skip (text fields keep their own undo).
      if (
        e.code === 'KeyZ' &&
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        !e.repeat &&
        !ignored(e)
      ) {
        e.preventDefault()
        undoRef.current()
        return
      }
      if (!isSpace(e) || ignored(e)) return
      e.preventDefault() // otherwise it also "clicks" whichever button has focus
      if (!e.repeat) spaceRef.current()
    }
    const up = (e: KeyboardEvent): void => {
      if (isSpace(e) && !ignored(e)) e.preventDefault()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [visible])

  const currentRowRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    currentRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [index, phase])

  // ---- render ----
  if (days && days.length === 0) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 p-16 text-center">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Nothing to practice yet
        </h1>
        <p className="text-muted-foreground">
          Create some exercises, group them into a day, and it&apos;ll show up here.
        </p>
        <Button onClick={onGoToLibrary}>Create an exercise</Button>
      </div>
    )
  }

  // Counts down for exercises, up for songs.
  const clockSeconds =
    allocatedMs === null
      ? Math.floor(elapsedMs / 1000)
      : Math.ceil(Math.max(0, allocatedMs - elapsedMs) / 1000)
  const dayItems = [
    { value: NO_DAY, label: 'No day' },
    ...(days ?? []).map((d) => ({ value: String(d.id), label: d.name }))
  ]
  const totalSeconds =
    day?.slots.reduce((sum, s, i) => sum + (choiceFor(i, s).allocatedSeconds ?? 0), 0) ?? 0
  const hasSongs = !!day?.slots.some((s) => s.song)
  // What's still ahead today: unlogged slots, minus what's already played of the current one.
  const leftSeconds =
    (day?.slots.reduce(
      (sum, s, i) => (results[i] ? sum : sum + (choiceFor(i, s).allocatedSeconds ?? 0)),
      0
    ) ?? 0) - (untimed ? 0 : Math.floor(elapsedMs / 1000))

  // After a session: what's still suggested for today.
  const nextBlock = phase === 'done' ? suggested[0] : undefined
  const dayLocked = run !== null && phase !== 'done'
  const doneDays = [...new Set(doneToday)]
  const swapButton = (i: number, s: Slot, className?: string): React.JSX.Element | null => {
    if (phase === 'done' || results[i] || !exercises || !preset) return null
    const current = choiceFor(i, s)
    const instrumentId = current.instrumentId ?? songInstrumentFor(i)
    return (
      <SwapPicker
        exercises={exercises}
        current={current}
        instrumentId={instrumentId}
        instrumentName={instrumentName(instruments, instrumentId)}
        original={swaps[i] ? slotName(preset.slots[i]) : null}
        onSwap={(e) => swapSlot(i, e)}
        className={className}
      />
    )
  }
  // Instruments only need pointing out when the day mixes them.
  const mixed =
    new Set(day?.slots.flatMap((s) => (s.song ? [] : s.exercises.map((e) => e.instrumentId))))
      .size > 1

  const active = phase !== 'done' && !!day && !!slot && !!picked
  const status =
    phase !== 'running'
      ? null
      : paused
        ? { text: 'Paused · Space to resume', live: false }
        : clockState === 'playing'
          ? { text: 'Playing', live: true }
          : clockState === 'holding'
            ? { text: `Quiet… stopping in ${holdLeft}s`, live: true }
            : { text: 'Waiting for sound', live: false }

  return (
    <div className="flex w-full flex-col px-6 pb-6 md:h-full xl:px-10">
      <div className="grid items-start gap-6 md:min-h-0 md:flex-1 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:items-stretch">
        {/* Timer side */}
        <div className="flex flex-col gap-4 md:min-h-0 md:overflow-y-auto">
          <section className="surface flex min-h-136 flex-col p-7 md:flex-1 xl:px-11 xl:py-9">
            <header className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                <span>{WEEKDAY_LABELS[today]} –</span>
                {blocks.length === 0 && doneDays.length === 0 && (
                  <span className="font-semibold text-foreground">Rest day</span>
                )}
                {doneDays.map((d) => (
                  <DayChip
                    key={d.id}
                    day={d}
                    done
                    current={day?.id === d.id}
                    locked={dayLocked}
                    onChoose={chooseDay}
                  />
                ))}
                {suggested.length > 0 && <span>Suggested:</span>}
                {suggested.map((d, i) => (
                  <DayChip
                    key={i}
                    day={d}
                    current={day?.id === d.id}
                    locked={dayLocked}
                    onChoose={chooseDay}
                  />
                ))}
              </div>
              {run && phase !== 'done' ? (
                <Button variant="secondary" size="sm" onClick={() => setConfirmEnd(true)}>
                  <SquareIcon /> End session
                </Button>
              ) : (
                <Select
                  items={dayItems}
                  value={day ? String(day.id) : NO_DAY}
                  onValueChange={(v) => chooseDay(v === NO_DAY || v === null ? null : Number(v))}
                >
                  <SelectTrigger className="w-52" aria-label="Day to practice">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {dayItems.map((i) => (
                      <SelectItem key={i.value} value={i.value}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </header>

            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center">
              {phase === 'done' && day ? (
                <>
                  <CheckIcon className="size-12 text-signal" />
                  <div>
                    <h2 className="text-3xl font-semibold">Session complete</h2>
                    <p className="text-muted-foreground">
                      {countOf(results, 'completed')} completed, {countOf(results, 'skipped')}{' '}
                      skipped
                    </p>
                  </div>
                  {nextBlock ? (
                    <div className="flex flex-wrap justify-center gap-3">
                      <Button size="lg" onClick={() => endSession(nextBlock.id)}>
                        <SkipForwardIcon /> Next: {nextBlock.name}
                      </Button>
                      <Button size="lg" variant="secondary" onClick={() => endSession(day.id)}>
                        Practice again
                      </Button>
                    </div>
                  ) : (
                    <Button size="lg" onClick={() => endSession(day.id)}>
                      Practice again
                    </Button>
                  )}
                </>
              ) : !day ? (
                <p className="text-lg text-muted-foreground">
                  {doneDays.length > 0
                    ? "Today's practice is done. Pick a day above to keep going."
                    : blocks.length > 0
                      ? 'Pick a day above to practice.'
                      : 'Rest day. Pick a day above to practice anyway.'}
                </p>
              ) : !slot || !picked ? (
                <p className="text-lg text-muted-foreground">{day.name} has no exercises yet.</p>
              ) : (
                <>
                  <span className="font-mono text-sm text-muted-foreground">
                    {String(index + 1).padStart(2, '0')} /{' '}
                    {String(day.slots.length).padStart(2, '0')}
                    {!slot.song && (
                      <span className="font-sans font-semibold tracking-wide text-signal uppercase">
                        {' · '}
                        {instrumentName(instruments, picked.instrumentId)}
                      </span>
                    )}
                    {swapButton(index, slot, 'ml-2 align-middle')}
                  </span>
                  {slot.song && songInstrumentId !== null && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      Playing on
                      <Segmented
                        kind="toggle"
                        size="sm"
                        label="Instrument for this song"
                        options={instruments.map((i) => ({ value: String(i.id), label: i.name }))}
                        value={String(songInstrumentId)}
                        onChange={(v) => changeSongInstrument(Number(v))}
                      />
                    </div>
                  )}
                  {slot.song && slot.exercises.length > 1 && phase === 'queued' ? (
                    <SongPicker
                      songs={slot.exercises}
                      value={picked}
                      onChange={(song) => {
                        setPickedId(song.id)
                        setBpmText(null)
                      }}
                    />
                  ) : slot.exercises.length > 1 && phase === 'queued' ? (
                    <div
                      className="flex flex-wrap justify-center gap-2"
                      role="radiogroup"
                      aria-label="Pick an alternative"
                    >
                      {slot.exercises.map((e) => (
                        <Button
                          key={e.id}
                          role="radio"
                          aria-checked={e.id === picked.id}
                          variant={e.id === picked.id ? 'default' : 'secondary'}
                          size="lg"
                          onClick={() => {
                            setPickedId(e.id)
                            setBpmText(null)
                          }}
                        >
                          {e.name}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <h2 className="flex items-center gap-3 text-4xl font-semibold tracking-tight">
                      {slot.song && <MusicIcon className="size-7 text-signal" aria-label="Song" />}
                      {picked.name}
                    </h2>
                  )}

                  <div
                    className={cn(
                      'font-mono text-[7.5rem] leading-none font-medium tracking-tighter tabular-nums transition-colors xl:text-[11rem]',
                      phase === 'running' &&
                        (paused || clockState === 'waiting') &&
                        'text-muted-foreground'
                    )}
                    aria-label={untimed ? 'Time played' : 'Time remaining'}
                  >
                    {formatDuration(clockSeconds)}
                  </div>

                  <p
                    className={cn(
                      'flex h-6 items-center gap-2.5 text-[15px] font-semibold',
                      status?.live ? 'text-signal' : 'text-muted-foreground'
                    )}
                    aria-live="polite"
                  >
                    {status && (
                      <span
                        className={cn(
                          'size-2.5 rounded-full',
                          status.live ? 'bg-signal' : 'border-2 border-muted-foreground/60'
                        )}
                      />
                    )}
                    {status?.text ?? (phase === 'queued' ? 'Press Space to start' : '')}
                  </p>

                  <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
                    <Button
                      size="lg"
                      variant={metronomeEnabled ? 'default' : 'outline'}
                      onClick={() => setMetronomeEnabled(!metronomeEnabled)}
                      aria-pressed={metronomeEnabled}
                      className="min-w-48 font-semibold"
                    >
                      {metronomeEnabled ? <MetronomeIcon /> : <VolumeXIcon />}
                      Metronome {metronomeEnabled ? 'on' : 'off'}
                    </Button>
                    <label
                      className={cn(
                        'flex items-center gap-2 text-muted-foreground',
                        !metronomeEnabled && 'opacity-50'
                      )}
                    >
                      <Volume2Icon className="size-4 shrink-0" />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={metronomeVolume}
                        disabled={!metronomeEnabled}
                        onChange={(e) => changeMetronomeVolume(Number(e.target.value))}
                        className="w-36 cursor-pointer accent-primary disabled:cursor-not-allowed"
                        aria-label="Metronome volume"
                      />
                      <span className="w-8 text-right font-mono text-xs">{metronomeVolume}%</span>
                    </label>
                  </div>
                </>
              )}
            </div>

            {lastLog && (
              <div
                className="mb-3 flex flex-wrap items-center justify-center gap-3 text-sm text-muted-foreground"
                aria-live="polite"
              >
                <span>
                  {lastLog.status === 'completed' ? 'Completed' : 'Skipped'}{' '}
                  <span className="font-medium text-foreground">{lastLog.name}</span>
                </span>
                <Button variant="outline" size="sm" onClick={undoLast} title="Ctrl+Z">
                  <Undo2Icon /> Undo
                </Button>
              </div>
            )}
            {sessionError && (
              <p role="alert" className="mb-3 text-center text-sm text-destructive">
                {sessionError}
              </p>
            )}
            {active && picked && (
              <footer className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={phase === 'queued' ? play : () => setPaused((p) => !p)}
                  className="flex size-20 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform focus-visible:ring-4 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95 xl:size-24 [&_svg]:size-8 xl:[&_svg]:size-9"
                  aria-label={phase === 'queued' ? 'Play' : paused ? 'Resume' : 'Pause'}
                  title="Space"
                >
                  {phase === 'running' && !paused ? (
                    <PauseIcon fill="currentColor" strokeWidth={0} />
                  ) : (
                    <PlayIcon className="translate-x-0.5" fill="currentColor" strokeWidth={0} />
                  )}
                </button>
                <Button
                  size="lg"
                  onClick={() => logAndAdvance('completed')}
                  title="Mark this exercise as completed and move on"
                >
                  <CheckIcon /> Finish
                </Button>
                <Button variant="secondary" size="lg" onClick={() => logAndAdvance('skipped')}>
                  <SkipForwardIcon /> Skip
                </Button>

                <div className="ml-auto">
                  <MetronomePanel
                    bpmText={metronomeText}
                    onBpmTextChange={changeMetronomeBpm}
                    fromExercise={metronomeFromExercise}
                    enabled={metronomeEnabled}
                    running={metronomeEnabled && metronomeOn}
                    onToggle={() => setMetronomeOn((on) => !on)}
                    beat={beat}
                    onSaveAsStart={canSaveStartBpm ? saveStartBpm : undefined}
                  />
                </div>
              </footer>
            )}
          </section>

          <AudioPanel
            channelDbs={audio.channelDbs}
            thresholdDb={thresholdDb}
            thresholdFor={playingOn !== null ? instrumentName(instruments, playingOn) : undefined}
            onThresholdChange={changeThreshold}
            devices={audio.devices}
            deviceId={deviceId}
            onDeviceChange={changeDevice}
            error={audio.error}
            listens={listens}
            onListensChange={setListens}
          />
        </div>

        {/* Exercise list (~70%) + current exercise's observations (~30%) */}
        {day && (
          <div className="flex flex-col gap-5 md:min-h-0">
            <section className="surface flex flex-col gap-3 p-6 md:min-h-0 md:flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="truncate text-xl font-semibold">{day.name}</h2>
                <span className="shrink-0 font-mono text-[13px] text-muted-foreground">
                  {run && (
                    <span title="Time since the session started, including silence, pauses and time between exercises">
                      <span className="text-foreground">
                        {formatDuration(Math.floor(sessionMs / 1000))}
                      </span>{' '}
                      elapsed ·{' '}
                    </span>
                  )}
                  {run && phase !== 'done' && (
                    <>
                      <span className="text-foreground">
                        {formatDuration(Math.max(0, leftSeconds))}
                      </span>{' '}
                      left ·{' '}
                    </>
                  )}
                  {formatDuration(totalSeconds)}
                  {hasSongs && ' + songs'}
                </span>
              </div>
              <ol className="flex flex-col gap-0.5 md:min-h-0 md:overflow-y-auto">
                {day.slots.map((s, i) => {
                  const result = results[i]
                  const current = phase !== 'done' && i === index
                  const chosen = choiceFor(i, s)
                  return (
                    <li
                      key={i}
                      ref={current ? currentRowRef : undefined}
                      className={cn(
                        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px]',
                        current && 'bg-background font-semibold',
                        result && 'text-muted-foreground'
                      )}
                    >
                      <span className="flex w-6 shrink-0 justify-center font-mono text-[13px]">
                        {result?.status === 'completed' ? (
                          <CheckIcon className="size-4 text-signal" aria-label="Completed" />
                        ) : result?.status === 'skipped' ? (
                          <SkipForwardIcon className="size-4" aria-label="Skipped" />
                        ) : (
                          <span className={current ? 'text-signal' : 'text-muted-foreground'}>
                            {i + 1}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1',
                          result?.status === 'skipped' && 'line-through'
                        )}
                      >
                        {s.song && (
                          <span className="inline-flex items-center gap-2">
                            <MusicIcon className="size-4 shrink-0 text-signal" aria-hidden />
                            {swaps[i] ? chosen.name : 'Song'}
                          </span>
                        )}
                        {!s.song &&
                          s.exercises.map((e, j) => (
                            <span key={e.id}>
                              {j > 0 && <span className="text-muted-foreground"> / </span>}
                              <span
                                className={cn(
                                  s.exercises.length > 1 &&
                                    e.id !== chosen.id &&
                                    'font-normal text-muted-foreground'
                                )}
                              >
                                {e.name}
                              </span>
                            </span>
                          ))}
                      </span>
                      {mixed && (
                        <span className="shrink-0 text-[13px] font-normal text-muted-foreground">
                          {!s.song
                            ? instrumentName(instruments, chosen.instrumentId)
                            : current && playingOn !== null
                              ? instrumentName(instruments, playingOn)
                              : null}
                        </span>
                      )}
                      <span className="shrink-0 font-mono text-[13px] font-normal text-muted-foreground">
                        {formatMaybeDuration(chosen.allocatedSeconds)}
                      </span>
                      {swapButton(i, s, '-my-1')}
                    </li>
                  )
                })}
              </ol>
            </section>

            <ExerciseNotes
              exercise={picked ?? null}
              emptyText={phase === 'done' ? 'Session complete.' : 'No exercise selected.'}
              onSaved={applyExerciseEdit}
            />
          </div>
        )}
      </div>

      <AlertDialog
        open={confirmEnd || askRecord}
        onOpenChange={(open) => {
          if (open) return
          setConfirmEnd(false)
          setAskRecord(false) // a completed session is already recorded
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {mostlyUndoneNow ? 'Record this session?' : 'End this session?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {mostlyUndoneNow ? (
                <>
                  You completed {countOf(results, 'completed')} of {day?.slots.length} exercises.
                  Not recording it deletes the session for good.
                </>
              ) : Object.keys(results).length === 0 ? (
                "Nothing's done yet, so it won't be recorded."
              ) : (
                <>
                  Exercises already done stay logged.{' '}
                  {phase === 'running' && "The one in progress won't be."}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {!askRecord && <AlertDialogCancel>Keep going</AlertDialogCancel>}
            {mostlyUndoneNow && (
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  setConfirmEnd(false)
                  endSession(undefined, true)
                }}
              >
                Don&apos;t record
              </AlertDialogAction>
            )}
            <AlertDialogAction
              variant={mostlyUndoneNow ? 'default' : 'destructive'}
              onClick={() => {
                setConfirmEnd(false)
                if (askRecord) setAskRecord(false)
                else endSession()
              }}
            >
              {mostlyUndoneNow ? 'Record' : 'End session'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** One of today's days in the header: practiced (checked) or suggested. Click to queue it. */
function DayChip({
  day,
  done = false,
  current,
  locked,
  onChoose
}: {
  day: Day
  done?: boolean
  current: boolean
  /** A session is running */
  locked: boolean
  onChoose: (id: number) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      disabled={locked}
      onClick={() => onChoose(day.id)}
      title={done ? `${day.name}: practiced today` : locked ? day.name : `Practice ${day.name}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-colors enabled:hover:bg-muted disabled:cursor-default',
        current && 'bg-muted font-semibold text-foreground'
      )}
    >
      {done && <CheckIcon className="size-3.5 text-signal" aria-hidden />}
      {day.name}
    </button>
  )
}
