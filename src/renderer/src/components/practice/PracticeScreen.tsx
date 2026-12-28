import { useEffect, useState } from 'react'
import {
  CheckIcon,
  MetronomeIcon,
  MusicIcon,
  PauseIcon,
  PlayIcon,
  SkipForwardIcon,
  Undo2Icon,
  Volume2Icon,
  VolumeXIcon
} from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/common/Segmented'
import { useAudioInput } from '@/hooks/useAudioInput'
import { useMetronome } from '@/hooks/useMetronome'
import { usePracticeClock, useSessionSeconds } from '@/hooks/usePracticeClock'
import { usePracticeDays } from '@/hooks/usePracticeDays'
import { usePracticeSession } from '@/hooks/usePracticeSession'
import { usePracticeShortcuts } from '@/hooks/usePracticeShortcuts'
import { useSettingsStore } from '@/hooks/useSettingsStore'
import { setClickVolume } from '@/lib/sounds'
import { AudioPanel } from './AudioPanel'
import { EndSessionDialog } from './EndSessionDialog'
import { ExerciseNotes } from './ExerciseNotes'
import { MetronomePanel } from './MetronomePanel'
import { PracticeHeader } from './PracticeHeader'
import { slotName } from './practiceState'
import { SlotList } from './SlotList'
import { SongPicker } from './SongPicker'
import { SwapPicker } from './SwapPicker'
import type { Day, Slot } from '../../../../shared/day'
import { formatDuration, type Exercise } from '../../../../shared/exercise'
import { instrumentName, type Instrument } from '../../../../shared/instrument'
import type { WeekScheduleEntry } from '../../../../shared/week'
import {
  DEFAULT_METRONOME_BPM,
  DEFAULT_METRONOME_VOLUME,
  DEFAULT_THRESHOLD_DB,
  SETTING,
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

/** Sliders and typed values are saved once they've settled. */
const SAVE_DELAY_MS = 400

export function PracticeScreen({
  exercises,
  days,
  week,
  instruments,
  settings: savedSettings,
  visible,
  onGoToLibrary,
  onChanged
}: Props): React.JSX.Element {
  const settings = useSettingsStore(savedSettings)

  const practiceDays = usePracticeDays(days, week, visible)
  const { suggested } = practiceDays
  const session = usePracticeSession({
    days: practiceDays,
    exercises,
    instruments,
    settings,
    onChanged
  })
  const { run, index, phase, paused, day, slot, picked, lastLog } = session
  const [confirmEnd, setConfirmEnd] = useState(false)
  /** What the current exercise or song is played on. */
  const playingOn = slot ? session.instrumentFor(index, slot) : null

  // ---- audio ----
  // Each instrument has its own threshold (a bass and a guitar don't reach the mic alike);
  // one that never set its own starts from the shared one.
  const thresholdSetting = playingOn !== null ? thresholdKey(playingOn) : SETTING.audioThresholdDb
  const thresholdDb =
    settings.number(thresholdSetting) ??
    settings.number(SETTING.audioThresholdDb) ??
    DEFAULT_THRESHOLD_DB
  const deviceId = settings.text(SETTING.audioInputId) || undefined
  const audio = useAudioInput({ deviceId, enabled: visible || run !== null, thresholdDb })

  // ---- clock ----
  // When off, the clock just runs (until paused) instead of waiting for sound.
  const listens = settings.flag(SETTING.clockListens)
  /** Songs have no allocated time: the clock counts up and Finish ends them. */
  const allocatedMs = picked?.allocatedSeconds != null ? picked.allocatedSeconds * 1000 : null
  const clock = usePracticeClock({
    start: session.clockStart,
    running: phase === 'running',
    paused,
    free: !listens || audio.error !== null,
    lastAboveRef: audio.lastAboveRef,
    limitMs: allocatedMs,
    onTimeUp: () => session.log('completed', clock.now())
  })
  const sessionSeconds = useSessionSeconds(run?.startedAt ?? null, session.live)

  // ---- metronome ----
  // Follows the exercise's (session) BPM; exercises without one use the metronome's own tempo.
  const metronomeEnabled = settings.flag(SETTING.metronomeEnabled)
  const metronomeVolume = settings.number(SETTING.metronomeVolume) ?? DEFAULT_METRONOME_VOLUME
  useEffect(() => setClickVolume(metronomeVolume), [metronomeVolume])
  const [freeBpmText, setFreeBpmText] = useState<string | null>(null) // as typed, maybe mid-edit
  const freeBpm =
    freeBpmText ?? String(settings.number(SETTING.metronomeBpm) || DEFAULT_METRONOME_BPM)
  const metronomeFromExercise = picked?.bpm != null
  const metronomeText = metronomeFromExercise ? session.bpmValue : freeBpm
  const metronomeBpm = Number(metronomeText)
  const beat = useMetronome(
    metronomeBpm,
    metronomeEnabled &&
      session.metronomeOn &&
      !paused &&
      !!picked &&
      Number.isFinite(metronomeBpm) &&
      metronomeBpm > 0
  )
  function changeMetronomeBpm(text: string): void {
    if (metronomeFromExercise) return session.setBpmText(text)
    setFreeBpmText(text)
    const n = Number(text)
    if (Number.isFinite(n) && n > 0) {
      settings.set(SETTING.metronomeBpm, Math.round(n), SAVE_DELAY_MS)
    }
  }

  const playOrPause = (): void => {
    if (phase === 'queued') session.play()
    else if (phase === 'running') session.togglePause()
  }
  usePracticeShortcuts({ enabled: visible, onSpace: playOrPause, onUndo: session.undo })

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
      ? Math.floor(clock.elapsedMs / 1000)
      : Math.ceil(Math.max(0, allocatedMs - clock.elapsedMs) / 1000)
  // After a session: what's still suggested for today.
  const nextBlock = phase === 'done' ? suggested[0] : undefined
  const swapButton = (i: number, s: Slot, className?: string): React.JSX.Element | null => {
    if (phase === 'done' || session.results[i] || !exercises) return null
    const instrumentId = session.instrumentFor(i, s)
    const original = session.swappedFrom(i)
    return (
      <SwapPicker
        exercises={exercises}
        current={session.choiceFor(i, s)}
        instrumentId={instrumentId}
        instrumentName={instrumentName(instruments, instrumentId)}
        original={original && slotName(original)}
        onSwap={(e) => session.swap(i, e)}
        className={className}
      />
    )
  }
  const status =
    phase !== 'running'
      ? null
      : paused
        ? { text: 'Paused · Space to resume', live: false }
        : clock.sound === 'playing'
          ? { text: 'Playing', live: true }
          : clock.sound === 'holding'
            ? { text: `Quiet… stopping in ${clock.holdSeconds}s`, live: true }
            : { text: 'Waiting for sound', live: false }

  return (
    <div className="flex w-full flex-col px-6 pb-6 md:h-full xl:px-10">
      <div className="grid items-start gap-6 md:min-h-0 md:flex-1 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:items-stretch">
        {/* Timer side */}
        <div className="flex flex-col gap-4 md:min-h-0 md:overflow-y-auto">
          <section className="surface flex min-h-136 flex-col p-7 md:flex-1 xl:px-11 xl:py-9">
            <PracticeHeader
              weekday={practiceDays.weekday}
              doneDays={practiceDays.done}
              suggested={suggested}
              restDay={practiceDays.restDay}
              days={days ?? []}
              current={day}
              locked={session.live}
              onChoose={session.chooseDay}
              onEnd={() => setConfirmEnd(true)}
            />

            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center">
              {phase === 'done' && day ? (
                <>
                  <CheckIcon className="size-12 text-signal" />
                  <div>
                    <h2 className="text-3xl font-semibold">Session complete</h2>
                    <p className="text-muted-foreground">
                      {session.completed} completed, {session.skipped} skipped
                    </p>
                  </div>
                  {nextBlock ? (
                    <div className="flex flex-wrap justify-center gap-3">
                      <Button size="lg" onClick={() => session.end(nextBlock.id)}>
                        <SkipForwardIcon /> Next: {nextBlock.name}
                      </Button>
                      <Button size="lg" variant="secondary" onClick={() => session.end(day.id)}>
                        Practice again
                      </Button>
                    </div>
                  ) : (
                    <Button size="lg" onClick={() => session.end(day.id)}>
                      Practice again
                    </Button>
                  )}
                </>
              ) : !day ? (
                <p className="text-lg text-muted-foreground">
                  {practiceDays.done.length > 0
                    ? "Today's practice is done. Pick a day above to keep going."
                    : practiceDays.restDay
                      ? 'Rest day. Pick a day above to practice anyway.'
                      : 'Pick a day above to practice.'}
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
                  {slot.song && playingOn !== null && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      Playing on
                      <Segmented
                        kind="toggle"
                        size="sm"
                        label="Instrument for this song"
                        options={instruments.map((i) => ({ value: String(i.id), label: i.name }))}
                        value={String(playingOn)}
                        onChange={(v) => session.setSongInstrument(Number(v))}
                      />
                    </div>
                  )}
                  {slot.song && slot.exercises.length > 1 && phase === 'queued' ? (
                    <SongPicker
                      songs={slot.exercises}
                      value={picked}
                      onChange={(song) => session.pick(song.id)}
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
                          onClick={() => session.pick(e.id)}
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
                        (paused || clock.sound === 'waiting') &&
                        'text-muted-foreground'
                    )}
                    aria-label={allocatedMs === null ? 'Time played' : 'Time remaining'}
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
                      onClick={() => settings.set(SETTING.metronomeEnabled, !metronomeEnabled)}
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
                        onChange={(e) =>
                          settings.set(
                            SETTING.metronomeVolume,
                            Number(e.target.value),
                            SAVE_DELAY_MS
                          )
                        }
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
                <Button variant="outline" size="sm" onClick={session.undo} title="Ctrl+Z">
                  <Undo2Icon /> Undo
                </Button>
              </div>
            )}
            {session.error && (
              <p role="alert" className="mb-3 text-center text-sm text-destructive">
                {session.error}
              </p>
            )}
            {picked && (
              <footer className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={playOrPause}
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
                  onClick={() => session.log('completed', clock.now())}
                  title="Mark this exercise as completed and move on"
                >
                  <CheckIcon /> Finish
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => session.log('skipped', clock.now())}
                >
                  <SkipForwardIcon /> Skip
                </Button>

                <div className="ml-auto">
                  <MetronomePanel
                    bpmText={metronomeText}
                    onBpmTextChange={changeMetronomeBpm}
                    fromExercise={metronomeFromExercise}
                    enabled={metronomeEnabled}
                    running={metronomeEnabled && session.metronomeOn}
                    onToggle={session.toggleMetronome}
                    beat={beat}
                    onSaveAsStart={session.saveStartBpm}
                  />
                </div>
              </footer>
            )}
          </section>

          <AudioPanel
            channelDbs={audio.channelDbs}
            thresholdDb={thresholdDb}
            thresholdFor={playingOn !== null ? instrumentName(instruments, playingOn) : undefined}
            onThresholdChange={(db) => settings.set(thresholdSetting, db, SAVE_DELAY_MS)}
            devices={audio.devices}
            deviceId={deviceId}
            onDeviceChange={(id) => settings.set(SETTING.audioInputId, id)}
            error={audio.error}
            listens={listens}
            onListensChange={(on) => settings.set(SETTING.clockListens, on)}
          />
        </div>

        {/* Exercise list (~70%) + current exercise's observations (~30%) */}
        {day && (
          <div className="flex flex-col gap-5 md:min-h-0">
            <SlotList
              day={day}
              results={session.results}
              currentIndex={phase === 'done' ? null : index}
              choiceFor={session.choiceFor}
              isSwapped={(i) => session.swappedFrom(i) !== null}
              swapButton={swapButton}
              instruments={instruments}
              playingOn={playingOn}
              sessionSeconds={run ? sessionSeconds : null}
              playedSeconds={allocatedMs === null ? 0 : Math.floor(clock.elapsedMs / 1000)}
            />

            <ExerciseNotes
              exercise={picked ?? null}
              emptyText={phase === 'done' ? 'Session complete.' : 'No exercise selected.'}
              onSaved={session.applyExerciseEdit}
            />
          </div>
        )}
      </div>

      <EndSessionDialog
        open={confirmEnd || session.askRecord}
        ended={session.askRecord}
        askToRecord={session.mostlyUndone}
        completed={session.completed}
        total={day?.slots.length ?? 0}
        nothingLogged={session.completed + session.skipped === 0}
        inProgress={phase === 'running'}
        onClose={() => {
          setConfirmEnd(false)
          session.keepRecorded()
        }}
        onEnd={(record) => {
          setConfirmEnd(false)
          session.end(undefined, !record)
        }}
      />
    </div>
  )
}
