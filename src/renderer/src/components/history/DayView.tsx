import { useEffect, useMemo, useState } from 'react'
import { cn } from 'cn'
import { CheckIcon, MusicIcon, RedoIcon } from 'lucide-react'
import { formatDuration, type ExerciseKind } from '../../../../shared/exercise'
import { SONG_PLAYING_ID } from '../../../../shared/session'
import type {
  BpmPoint,
  HistoryLog,
  HistorySession,
  SessionSummary
} from '../../../../shared/history'
import { formatLongDate, formatTime } from './dates'
import { DateStepper, PracticeCalendar } from './PracticeCalendar'
import { formatHours } from './StatsView'

/** BPM context for one log: how it compares with earlier practice days. */
interface BpmContext {
  /** Last completed BPM on the most recent earlier day, if any */
  previous: number | null
  /** Highest completed BPM on any earlier day, if any */
  bestBefore: number | null
}

/** One log with what can be worked out around it. */
interface Row {
  log: HistoryLog
  /** When it (roughly) began: the previous log in the session, or the session start */
  from: string
  /** Seconds from `from` to the log, including pauses and the wait before pressing Play */
  span: number
}

const seconds = (from: string, to: string): number =>
  Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))

function rowsOf(s: HistorySession): Row[] {
  let from = s.startedAt
  return s.logs.map((log) => {
    const row = { log, from, span: seconds(from, log.loggedAt) }
    from = log.loggedAt
    return row
  })
}

/** A session ends at finished_at; an unfinished one at its last log. */
const sessionEnd = (s: HistorySession): string =>
  s.finishedAt ?? s.logs[s.logs.length - 1]?.loggedAt ?? s.startedAt

/** Pick one practiced date and see everything that was played on it. */
export function DayView({ visible }: { visible: boolean }): React.JSX.Element {
  const [summaries, setSummaries] = useState<SessionSummary[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [sessions, setSessions] = useState<HistorySession[] | null>(null)
  const [kinds, setKinds] = useState<Map<number, ExerciseKind>>(new Map())
  const [bpmHistory, setBpmHistory] = useState<Map<number, BpmPoint[]>>(new Map())

  useEffect(() => {
    if (!visible) return
    window.api.history.sessions().then(setSummaries)
    window.api.exercises.list().then((list) => setKinds(new Map(list.map((e) => [e.id, e.kind]))))
  }, [visible])

  const byDate = useMemo(() => {
    const m = new Map<string, SessionSummary[]>()
    for (const s of summaries ?? []) m.set(s.date, [s, ...(m.get(s.date) ?? [])])
    return m
  }, [summaries])
  const dateList = useMemo(() => [...byDate.keys()], [byDate])
  const date = selected !== null && byDate.has(selected) ? selected : (dateList[0] ?? null)

  const ids =
    date === null
      ? ''
      : byDate
          .get(date)!
          .map((s) => s.id)
          .join(',')
  useEffect(() => {
    if (!visible || !ids) return
    let stale = false
    ;(async () => {
      const list = (
        await Promise.all(ids.split(',').map((id) => window.api.history.session(Number(id))))
      ).filter((s): s is HistorySession => s !== null)
      const withBpm = [
        ...new Set(
          list.flatMap((s) => s.logs.filter((l) => l.bpm !== null).map((l) => l.exerciseId))
        )
      ]
      const points = await Promise.all(withBpm.map((id) => window.api.history.bpm(id)))
      if (stale) return
      setSessions(list)
      setBpmHistory(new Map(withBpm.map((id, i) => [id, points[i]])))
    })()
    return () => {
      stale = true
    }
  }, [visible, ids])

  const bpmContext = (exerciseId: number): BpmContext => {
    const earlier = (bpmHistory.get(exerciseId) ?? []).filter((p) => date !== null && p.date < date)
    return {
      previous: earlier.length ? earlier[earlier.length - 1].last : null,
      bestBefore: earlier.length ? Math.max(...earlier.map((p) => p.max)) : null
    }
  }
  const isRecord = (l: HistoryLog): boolean => {
    if (l.status !== 'completed' || l.bpm === null) return false
    const { bestBefore } = bpmContext(l.exerciseId)
    return bestBefore !== null && l.bpm > bestBefore
  }

  if (summaries?.length === 0) {
    return (
      <div className="p-6">
        <div className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          No sessions yet. Each practice day shows up here once you've played it.
        </div>
      </div>
    )
  }

  return (
    <div className="grid h-full grid-cols-[21rem_minmax(0,1fr)] divide-x xl:grid-cols-[25rem_minmax(0,1fr)]">
      <section className="flex min-h-0 min-w-0 flex-col gap-4 p-6">
        <header className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="font-heading text-xl font-semibold tracking-tight">Practice day</h2>
          {date !== null && <DateStepper date={date} dates={dateList} onSelect={setSelected} />}
        </header>
        {date !== null && <PracticeCalendar date={date} dates={dateList} onSelect={setSelected} />}
      </section>

      {/* shrink-0 on the children: the session cards clip (overflow-hidden), so as flex items
          they'd squeeze to fit the screen instead of making this column scroll. */}
      <section className="flex min-h-0 min-w-0 flex-col gap-6 overflow-y-auto p-6 *:shrink-0 xl:px-8">
        {date !== null && sessions && (
          <>
            <h2 className="font-heading text-xl font-semibold tracking-tight">
              {formatLongDate(date)}
            </h2>
            <DayTotals
              sessions={sessions}
              records={sessions.flatMap((s) => s.logs).filter(isRecord).length}
            />
            {sessions.map((s) => (
              <SessionBreakdown key={s.id} session={s} kinds={kinds} bpmContext={bpmContext} />
            ))}
            <p className="text-xs text-muted-foreground">
              <strong className="font-medium">Time</strong> is the exercise&apos;s set length, or
              for songs how long you actually played. <strong className="font-medium">Took</strong>{' '}
              is clock time from the previous one finishing to this one finishing, so it includes
              pauses and the wait before pressing Play. Differences in BPM are against the last
              earlier day you completed it.
            </p>
          </>
        )}
      </section>
    </div>
  )
}

function DayTotals({
  sessions,
  records
}: {
  sessions: HistorySession[]
  records: number
}): React.JSX.Element {
  const logs = sessions.flatMap((s) => s.logs)
  const completed = logs.filter((l) => l.status === 'completed')
  const skipped = logs.length - completed.length
  const wall = sessions.reduce((t, s) => t + seconds(s.startedAt, sessionEnd(s)), 0)
  const practiced = completed.reduce((t, l) => t + (l.secondsAllocated ?? 0), 0)
  const first = sessions[0]
  const last = sessions[sessions.length - 1]
  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Fact
        label="Session"
        value={formatHours(wall)}
        note={`${formatTime(first.startedAt)}–${formatTime(sessionEnd(last))}${
          sessions.length > 1 ? ` · ${sessions.length} sessions` : ''
        }`}
      />
      <Fact
        label="Practiced"
        value={formatHours(practiced)}
        note={wall > 0 ? `${Math.round((practiced / wall) * 100)}% of the session` : undefined}
      />
      <Fact
        label="Played"
        value={`${completed.length} of ${logs.length}`}
        note={skipped > 0 ? `${skipped} skipped` : 'Nothing skipped'}
      />
      <Fact
        label="Personal bests"
        value={String(records)}
        note={records > 0 ? 'Faster than ever before' : 'No new top BPM'}
      />
    </dl>
  )
}

function Fact({
  label,
  value,
  note
}: {
  label: string
  value: string
  note?: string
}): React.JSX.Element {
  return (
    <div className="surface flex flex-col gap-1 p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-heading text-2xl font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  )
}

function SessionBreakdown({
  session: s,
  kinds,
  bpmContext
}: {
  session: HistorySession
  kinds: Map<number, ExerciseKind>
  bpmContext: (exerciseId: number) => BpmContext
}): React.JSX.Element {
  const rows = rowsOf(s)
  const total = rows.reduce((t, r) => t + r.span, 0)
  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b px-5 py-3">
        <span className="min-w-0 truncate font-medium" title={s.dayName}>
          {s.dayName}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatTime(s.startedAt)}–{formatTime(sessionEnd(s))}
          {!s.finishedAt && ' · unfinished'}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="px-5 py-3 text-sm text-muted-foreground">Nothing logged.</p>
      ) : (
        <>
          {/* Where the session's time went, in order. */}
          {total > 0 && (
            <div className="flex h-2 gap-px px-5 pt-4" aria-hidden>
              {rows.map((r) => (
                <div
                  key={r.log.id}
                  className={cn(
                    'h-full min-w-px rounded-[2px]',
                    r.log.status === 'completed' ? 'bg-signal/70' : 'bg-muted-foreground/25'
                  )}
                  style={{ flexGrow: r.span || 0.001 }}
                  title={`${r.log.exerciseName} · ${formatDuration(r.span)}`}
                />
              ))}
            </div>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="w-10 py-2 pr-2 pl-5 font-normal">#</th>
                <th className="py-2 pr-3 font-normal">Exercise</th>
                <th className="py-2 pr-3 text-right font-normal">BPM</th>
                <th className="py-2 pr-3 text-right font-normal">vs last</th>
                <th className="py-2 pr-3 text-right font-normal">Time</th>
                <th className="py-2 pr-3 text-right font-normal">Took</th>
                <th className="py-2 pr-5 text-right font-normal">Finished</th>
              </tr>
            </thead>
            <tbody className="divide-y border-t">
              {rows.map((r, i) => (
                <LogRow
                  key={r.log.id}
                  n={i + 1}
                  row={r}
                  song={
                    r.log.exerciseId === SONG_PLAYING_ID || kinds.get(r.log.exerciseId) === 'song'
                  }
                  context={bpmContext(r.log.exerciseId)}
                />
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}

function LogRow({
  n,
  row: { log: l, from, span },
  song,
  context
}: {
  n: number
  row: Row
  song: boolean
  context: BpmContext
}): React.JSX.Element {
  const skipped = l.status === 'skipped'
  const diff =
    !skipped && l.bpm !== null && context.previous !== null ? l.bpm - context.previous : null
  return (
    <tr className={cn('tabular-nums', skipped && 'text-muted-foreground')}>
      <td className="py-2 pr-2 pl-5 font-mono text-xs text-muted-foreground">{n}</td>
      <td className="max-w-0 py-2 pr-3">
        <span className="flex min-w-0 items-center gap-2" title={l.exerciseName}>
          {skipped ? (
            <RedoIcon className="size-4 shrink-0" aria-label="Skipped" />
          ) : (
            <CheckIcon className="size-4 shrink-0" aria-label="Completed" />
          )}
          {song && <MusicIcon className="size-3.5 shrink-0 text-signal" aria-label="Song" />}
          <span className="truncate">{l.exerciseName}</span>
        </span>
      </td>
      <td className="py-2 pr-3 text-right">{skipped ? 'skipped' : l.bpm !== null ? l.bpm : '—'}</td>
      <td
        className={cn(
          'py-2 pr-3 text-right',
          diff !== null && diff > 0 && 'text-signal',
          (diff === null || diff <= 0) && 'text-muted-foreground'
        )}
        title={context.previous !== null ? `Last time: ${context.previous} BPM` : 'First time'}
      >
        {diff === null
          ? skipped || l.bpm === null
            ? ''
            : 'first'
          : diff > 0
            ? `+${diff}`
            : diff === 0
              ? '='
              : diff}
      </td>
      <td className="py-2 pr-3 text-right">
        {skipped || l.secondsAllocated === null ? '—' : formatDuration(l.secondsAllocated)}
      </td>
      <td className="py-2 pr-3 text-right text-muted-foreground" title={`From ${formatTime(from)}`}>
        {formatDuration(span)}
      </td>
      <td className="py-2 pr-5 text-right text-muted-foreground">{formatTime(l.loggedAt)}</td>
    </tr>
  )
}
