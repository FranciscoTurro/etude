import { useEffect, useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { formatLongDate, parseLocalDate, toLocalDate } from './dates'

/** Prev/next arrows around the selected date, stepping through practiced dates only. */
export function DateStepper({
  date,
  dates,
  onSelect
}: {
  date: string
  /** Practiced dates, newest first */
  dates: string[]
  onSelect: (date: string) => void
}): React.JSX.Element {
  const index = dates.indexOf(date)
  return (
    <div className="flex items-center">
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => onSelect(dates[index + 1])}
        disabled={index >= dates.length - 1}
        title="Previous practice day"
        aria-label="Previous practice day"
      >
        <ChevronLeftIcon />
      </Button>
      <span className="w-28 text-center text-sm font-medium">{formatLongDate(date)}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => onSelect(dates[index - 1])}
        disabled={index <= 0}
        title="Next practice day"
        aria-label="Next practice day"
      >
        <ChevronRightIcon />
      </Button>
    </div>
  )
}

/** A month calendar where only practiced dates can be picked; follows the selected date. */
export function PracticeCalendar({
  date,
  dates,
  onSelect
}: {
  date: string
  /** Practiced dates, newest first */
  dates: string[]
  onSelect: (date: string) => void
}): React.JSX.Element {
  const [month, setMonth] = useState<Date>(() => parseLocalDate(date))
  // Jump to the selected date's month whenever it changes (arrows, first load).
  useEffect(() => setMonth(parseLocalDate(date)), [date])
  const first = dates[dates.length - 1]
  const practiced = new Set(dates)
  return (
    <Calendar
      mode="single"
      required
      selected={parseLocalDate(date)}
      onSelect={(d: Date) => onSelect(toLocalDate(d))}
      month={month}
      onMonthChange={setMonth}
      startMonth={first ? parseLocalDate(first) : undefined}
      endMonth={new Date()}
      disabled={(d: Date) => !practiced.has(toLocalDate(d))}
      weekStartsOn={1}
      showOutsideDays={false}
      // Stretch to the column width, but keep rows short instead of square cells.
      className="surface shrink-0 p-3 [--cell-size:--spacing(8)] [&_.rdp-day]:aspect-auto [&_.rdp-day]:h-(--cell-size) [&_.rdp-day_button]:aspect-auto [&_.rdp-day_button]:h-full"
      classNames={{ root: 'w-full' }}
    />
  )
}
