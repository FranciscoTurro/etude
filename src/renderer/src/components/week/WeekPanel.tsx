import { cn } from 'cn'
import { PlusIcon } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { formatDuration } from '../../../../shared/exercise'
import type { Day } from '../../../../shared/day'
import {
  WEEKDAY_LABELS,
  weekdayOf,
  type Weekday,
  type WeekScheduleEntry
} from '../../../../shared/week'

interface Props {
  week: WeekScheduleEntry[] | null
  days: Day[]
  onChanged: () => void
}

const REMOVE = 'remove'

export function WeekPanel({ week, days, onChanged }: Props): React.JSX.Element {
  const today = weekdayOf(new Date())
  const byId = new Map(days.map((d) => [d.id, d]))
  const dayItems = days.map((d) => ({ value: String(d.id), label: d.name }))

  async function setBlocks(weekday: Weekday, dayIds: number[]): Promise<void> {
    await window.api.week.set(weekday, dayIds)
    onChanged()
  }

  return (
    <section className="flex shrink-0 flex-col gap-4">
      <header className="flex items-baseline justify-between">
        <h2 className="font-heading text-xl font-semibold tracking-tight">Week</h2>
        {days.length === 0 ? (
          <span className="text-sm text-muted-foreground">Create a day to schedule it.</span>
        ) : (
          <span className="text-sm text-muted-foreground">
            What Practice suggests each weekday, in order. You can always play something else.
          </span>
        )}
      </header>

      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {week?.map(({ weekday, dayIds }) => {
          const blocks = dayIds.map((id) => byId.get(id)).filter((d): d is Day => !!d)
          const isToday = weekday === today
          const total = blocks.reduce((t, d) => t + d.totalSeconds, 0)
          return (
            <li
              key={weekday}
              className={cn(
                'surface flex min-w-0 flex-col gap-2 p-3',
                isToday && 'ring-2 ring-signal'
              )}
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-sm font-medium" title={WEEKDAY_LABELS[weekday]}>
                  {WEEKDAY_LABELS[weekday].slice(0, 3)}
                </span>
                {isToday && <span className="text-xs font-medium text-signal">Today</span>}
              </div>

              {blocks.map((day, i) => (
                <Select
                  key={i}
                  items={[...dayItems, { value: REMOVE, label: 'Remove block' }]}
                  value={String(day.id)}
                  onValueChange={(v) => {
                    const next = [...dayIds]
                    if (v === REMOVE) next.splice(i, 1)
                    else if (v) next[i] = Number(v)
                    setBlocks(weekday, next)
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-full min-w-0"
                    aria-label={`Block ${i + 1} on ${WEEKDAY_LABELS[weekday]}`}
                    title={day.name}
                  >
                    {blocks.length > 1 && (
                      <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
                    )}
                    <SelectValue className="truncate" />
                  </SelectTrigger>
                  <SelectContent>
                    {dayItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                    <SelectItem value={REMOVE} className="text-muted-foreground">
                      Remove block
                    </SelectItem>
                  </SelectContent>
                </Select>
              ))}

              {days.length > 0 && (
                <Select
                  items={[
                    { value: null, label: blocks.length ? 'Add block' : 'Rest' },
                    ...dayItems
                  ]}
                  value={null}
                  onValueChange={(v) => v && setBlocks(weekday, [...dayIds, Number(v)])}
                >
                  <SelectTrigger
                    size="sm"
                    className={cn(
                      'w-full min-w-0',
                      blocks.length > 0 && 'border-dashed text-muted-foreground'
                    )}
                    aria-label={`Add a block on ${WEEKDAY_LABELS[weekday]}`}
                  >
                    {blocks.length > 0 && <PlusIcon className="size-3.5" />}
                    <SelectValue className="truncate" />
                  </SelectTrigger>
                  <SelectContent>
                    {dayItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <span className={cn('text-xs text-muted-foreground', blocks.length && 'font-mono')}>
                {blocks.length ? formatDuration(total) : 'Rest day'}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
