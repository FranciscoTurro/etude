import { useEffect, useRef } from 'react'
import { CheckIcon, MusicIcon, SkipForwardIcon } from 'lucide-react'
import { cn } from 'cn'
import type { Results } from './practiceState'
import type { Day, Slot, SlotExercise } from '../../../../shared/day'
import { formatDuration, formatMaybeDuration } from '../../../../shared/exercise'
import { instrumentName, type Instrument } from '../../../../shared/instrument'

interface Props {
  day: Day
  results: Results
  /** null once the day is complete */
  currentIndex: number | null
  /** What a slot shows: what was played, else what's picked or preselected */
  choiceFor: (i: number, slot: Slot) => SlotExercise
  isSwapped: (i: number) => boolean
  swapButton: (i: number, slot: Slot, className?: string) => React.ReactNode
  instruments: Instrument[]
  /** What the current exercise or song is played on */
  playingOn: number | null
  /** Since the session started; null = not started */
  sessionSeconds: number | null
  /** Already played of the current exercise (0 for songs, which have no set time) */
  playedSeconds: number
}

/** The day's slots in order: what's done, what's current, what's ahead, and the time it takes. */
export function SlotList({
  day,
  results,
  currentIndex,
  choiceFor,
  isSwapped,
  swapButton,
  instruments,
  playingOn,
  sessionSeconds,
  playedSeconds
}: Props): React.JSX.Element {
  const currentRowRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    currentRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [currentIndex])

  const totalSeconds = day.slots.reduce(
    (sum, s, i) => sum + (choiceFor(i, s).allocatedSeconds ?? 0),
    0
  )
  const hasSongs = day.slots.some((s) => s.song)
  // What's still ahead today: unlogged slots, minus what's already played of the current one.
  const leftSeconds =
    day.slots.reduce(
      (sum, s, i) => (results[i] ? sum : sum + (choiceFor(i, s).allocatedSeconds ?? 0)),
      0
    ) - playedSeconds

  // Instruments only need pointing out when the day mixes them.
  const mixed =
    new Set(day.slots.flatMap((s) => (s.song ? [] : s.exercises.map((e) => e.instrumentId)))).size >
    1

  return (
    <section className="surface flex flex-col gap-3 p-6 md:min-h-0 md:flex-1">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="truncate text-xl font-semibold">{day.name}</h2>
        <span className="shrink-0 font-mono text-[13px] text-muted-foreground">
          {sessionSeconds !== null && (
            <span title="Time since the session started, including silence, pauses and time between exercises">
              <span className="text-foreground">{formatDuration(sessionSeconds)}</span> elapsed
              ·{' '}
            </span>
          )}
          {sessionSeconds !== null && currentIndex !== null && (
            <>
              <span className="text-foreground">{formatDuration(Math.max(0, leftSeconds))}</span>{' '}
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
          const current = i === currentIndex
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
                  <span className={current ? 'text-signal' : 'text-muted-foreground'}>{i + 1}</span>
                )}
              </span>
              <span
                className={cn('min-w-0 flex-1', result?.status === 'skipped' && 'line-through')}
              >
                {s.song && (
                  <span className="inline-flex items-center gap-2">
                    <MusicIcon className="size-4 shrink-0 text-signal" aria-hidden />
                    {isSwapped(i) ? chosen.name : 'Song'}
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
  )
}
