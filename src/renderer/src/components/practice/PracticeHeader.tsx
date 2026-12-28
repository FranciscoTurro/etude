import { CheckIcon, SquareIcon } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { Day } from '../../../../shared/day'
import { WEEKDAY_LABELS, type Weekday } from '../../../../shared/week'

const NO_DAY = 'none'

interface Props {
  weekday: Weekday
  /** Practiced today, suggested or not */
  doneDays: Day[]
  /** Still suggested for today */
  suggested: Day[]
  /** Nothing was suggested for today to begin with */
  restDay: boolean
  days: Day[]
  /** The day queued or being practiced */
  current: Day | null
  /** A session is running: it can be ended, but the day can't be changed */
  locked: boolean
  onChoose: (id: number | null) => void
  onEnd: () => void
}

/** What's done and suggested today, and the picker for any other day. */
export function PracticeHeader({
  weekday,
  doneDays,
  suggested,
  restDay,
  days,
  current,
  locked,
  onChoose,
  onEnd
}: Props): React.JSX.Element {
  const dayItems = [
    { value: NO_DAY, label: 'No day' },
    ...days.map((d) => ({ value: String(d.id), label: d.name }))
  ]
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
        <span>{WEEKDAY_LABELS[weekday]} –</span>
        {restDay && doneDays.length === 0 && (
          <span className="font-semibold text-foreground">Rest day</span>
        )}
        {doneDays.map((d) => (
          <DayChip
            key={d.id}
            day={d}
            done
            current={current?.id === d.id}
            locked={locked}
            onChoose={onChoose}
          />
        ))}
        {suggested.length > 0 && <span>Suggested:</span>}
        {suggested.map((d, i) => (
          <DayChip
            key={i}
            day={d}
            current={current?.id === d.id}
            locked={locked}
            onChoose={onChoose}
          />
        ))}
      </div>
      {locked ? (
        <Button variant="secondary" size="sm" onClick={onEnd}>
          <SquareIcon /> End session
        </Button>
      ) : (
        <Select
          items={dayItems}
          value={current ? String(current.id) : NO_DAY}
          onValueChange={(v) => onChoose(v === NO_DAY || v === null ? null : Number(v))}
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
