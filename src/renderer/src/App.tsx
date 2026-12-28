import { useCallback, useEffect, useState } from 'react'
import { cn } from 'cn'
import { Segmented } from '@/components/common/Segmented'
import { SettingsIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { errorText } from '@/lib/errors'
import { SettingsDialog } from '@/components/settings/SettingsDialog'
import { LibraryScreen } from '@/components/library/LibraryScreen'
import { PracticeScreen } from '@/components/practice/PracticeScreen'
import { HistoryScreen } from '@/components/history/HistoryScreen'
import type { Exercise } from '../../shared/exercise'
import type { Instrument } from '../../shared/instrument'
import type { Day } from '../../shared/day'
import type { WeekScheduleEntry } from '../../shared/week'
import type { Settings } from '../../shared/settings'

type Tab = 'practice' | 'library' | 'history'
const TABS = [
  { value: 'practice', label: 'Practice' },
  { value: 'library', label: 'Library' },
  { value: 'history', label: 'History' }
] as const

function App(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('practice')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [instruments, setInstruments] = useState<Instrument[]>([])
  const [exercises, setExercises] = useState<Exercise[] | null>(null)
  const [days, setDays] = useState<Day[] | null>(null)
  const [week, setWeek] = useState<WeekScheduleEntry[] | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)

  // Changes ripple (exercise edits change days, deleting a day frees weekdays,
  // finishing a session moves the alternative rotation), so everything reloads together.
  const refresh = useCallback(async () => {
    const [i, e, d, w, s] = await Promise.all([
      window.api.instruments.list(),
      window.api.exercises.list(),
      window.api.days.list(),
      window.api.week.get(),
      window.api.settings.getAll()
    ])
    setInstruments(i)
    setExercises(e)
    setDays(d)
    setWeek(w)
    setSettings(s)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  // Any IPC call nobody awaited with a catch (saving a setting, deleting a day, loading
  // history...) lands here, so a failure is shown instead of silently doing nothing.
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent): void => {
      console.error(e.reason)
      setFailure(errorText(e.reason))
    }
    window.addEventListener('unhandledrejection', onRejection)
    return () => window.removeEventListener('unhandledrejection', onRejection)
  }, [])

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <nav className="relative z-10 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center px-6 py-3 xl:px-10">
        <span className="text-lg font-bold tracking-wide">Etude</span>
        <Segmented label="Section" options={TABS} value={tab} onChange={setTab} />
        <Button
          variant="ghost"
          size="icon"
          className="justify-self-end"
          onClick={() => setSettingsOpen(true)}
          title="Settings"
          aria-label="Settings"
        >
          <SettingsIcon />
        </Button>
      </nav>

      <SettingsDialog
        open={settingsOpen}
        instruments={instruments}
        onOpenChange={setSettingsOpen}
        onChanged={refresh}
      />

      {/* Practice stays mounted so a running session survives a trip to the library. */}
      <main className={cn('min-h-0 flex-1 overflow-y-auto', tab !== 'practice' && 'hidden')}>
        <PracticeScreen
          exercises={exercises}
          days={days}
          week={week}
          instruments={instruments}
          settings={settings}
          visible={tab === 'practice'}
          onGoToLibrary={() => setTab('library')}
          onChanged={refresh}
        />
      </main>

      {/* Library never scrolls: it pages its grids to fit the window. */}
      <main className={cn('min-h-0 flex-1 overflow-hidden', tab !== 'library' && 'hidden')}>
        <LibraryScreen
          instruments={instruments}
          exercises={exercises}
          days={days}
          week={week}
          onChanged={refresh}
        />
      </main>

      {/* History manages its own scrolling: the graph pane stays put, the sessions pane scrolls. */}
      <main className={cn('min-h-0 flex-1 overflow-hidden', tab !== 'history' && 'hidden')}>
        <HistoryScreen visible={tab === 'history'} />
      </main>

      {failure && (
        <div
          role="alert"
          className="fixed inset-x-0 bottom-4 z-60 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl border border-destructive/40 bg-background px-4 py-2.5 text-sm shadow-lg"
        >
          <span className="text-destructive">Something went wrong: {failure}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setFailure(null)}
            title="Dismiss"
            aria-label="Dismiss"
          >
            <XIcon />
          </Button>
        </div>
      )}
    </div>
  )
}

export default App
