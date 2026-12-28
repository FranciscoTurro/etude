import { useMemo } from 'react'
import { Combobox } from '@base-ui/react/combobox'
import { cn } from 'cn'
import { ArrowLeftRightIcon, MusicIcon, SearchIcon, Undo2Icon } from 'lucide-react'
import { formatMaybeDuration, type Exercise } from '../../../../shared/exercise'

interface Props {
  exercises: Exercise[]
  /** What's in the slot now (it's left out of the list). */
  current: { id: number; name: string }
  /** Exercises offered are for this one; songs always are. */
  instrumentId: number | null
  instrumentName: string
  /** The slot's own name in the day, if it was swapped: offers going back to it. */
  original: string | null
  /** null = back to the original */
  onSwap: (exercise: Exercise | null) => void
  className?: string
}

/** exercise null = back to the original */
interface Item {
  label: string
  exercise: Exercise | null
}

/** A small swap button that opens a searchable list of what can be played instead. */
export function SwapPicker({
  exercises,
  current,
  instrumentId,
  instrumentName,
  original,
  onSwap,
  className
}: Props): React.JSX.Element {
  const groups = useMemo(() => {
    const toItem = (e: Exercise): Item => ({ label: e.name, exercise: e })
    const others = exercises.filter((e) => e.id !== current.id)
    return [
      { label: 'In this day', items: original ? [{ label: original, exercise: null }] : [] },
      {
        label: `${instrumentName} exercises`,
        items: others
          .filter((e) => e.kind === 'exercise' && e.instrumentId === instrumentId)
          .map(toItem)
      },
      { label: 'Songs', items: others.filter((e) => e.kind === 'song').map(toItem) }
    ].filter((g) => g.items.length > 0)
  }, [exercises, current.id, instrumentId, instrumentName, original])

  return (
    <Combobox.Root
      items={groups}
      value={null as Item | null}
      onValueChange={(item) => item && onSwap(item.exercise)}
      itemToStringLabel={(item: Item) => item.label}
      autoHighlight
    >
      <Combobox.Trigger
        className={cn(
          'inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          className
        )}
        title={`Swap ${current.name} for something else, just this time`}
        aria-label={`Swap ${current.name}`}
      >
        <ArrowLeftRightIcon className="size-3.5" />
      </Combobox.Trigger>

      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} align="end" className="isolate z-50">
          <Combobox.Popup className="flex max-h-(--available-height) w-88 max-w-(--available-width) flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
            <div className="flex items-center gap-2 border-b px-3">
              <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
              <Combobox.Input
                placeholder="Play instead…"
                className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                aria-label="Search exercises and songs"
              />
            </div>
            <Combobox.Empty className="p-4 text-center text-sm text-muted-foreground empty:hidden">
              Nothing matches
            </Combobox.Empty>
            <Combobox.List className="max-h-80 overflow-y-auto p-1 empty:hidden">
              {(group: { label: string; items: Item[] }) => (
                <Combobox.Group key={group.label} items={group.items}>
                  <Combobox.GroupLabel className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                    {group.label}
                  </Combobox.GroupLabel>
                  <Combobox.Collection>
                    {(item: Item) => (
                      <Combobox.Item
                        key={item.exercise?.id ?? 'original'}
                        value={item}
                        className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                      >
                        {item.exercise === null && <Undo2Icon className="size-3.5 shrink-0" />}
                        {item.exercise?.kind === 'song' && (
                          <MusicIcon className="size-3.5 shrink-0 text-signal" />
                        )}
                        <span className="min-w-0 flex-1 truncate" title={item.label}>
                          {item.exercise === null ? `Back to ${item.label}` : item.label}
                        </span>
                        {item.exercise?.kind === 'exercise' && (
                          <span className="font-mono text-xs text-muted-foreground">
                            {formatMaybeDuration(item.exercise.allocatedSeconds)}
                          </span>
                        )}
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}
