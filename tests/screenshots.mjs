// Retakes the README images (docs/screenshots) with made-up data: npm run screenshots
import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { openApp } from './app.mjs'

const GUITAR = 1
const BASS = 2
// name, instrument, BPM, minutes, observations
const EXERCISES = [
  [
    'Spider exercise',
    GUITAR,
    120,
    5,
    'Fingers stay close to the fretboard. Only speed up once it sounds clean at this tempo.'
  ],
  ['Alternate picking', GUITAR, 132, 5, 'Small movements, from the wrist.'],
  ['Downpicking', GUITAR, 160, 4, 'Stop if the forearm tightens up.'],
  ['Major scales, all positions', GUITAR, 104, 6, 'Say the notes out loud.'],
  ['Legato runs', GUITAR, 112, 5, 'Even volume between picked and hammered notes.'],
  ['Sweep arpeggios', GUITAR, 88, 5, 'Mute each string as you leave it.'],
  ['Strumming patterns', GUITAR, 96, 4, 'Keep the hand moving through the rests.'],
  ['Barre chord changes', GUITAR, 84, 4, 'Lift and land with all the fingers at once.'],
  ['Sight reading', GUITAR, null, 6, 'Keep going, even after a mistake.'],
  ['Ear training', GUITAR, null, 5, 'Sing the interval before checking it.'],
  ['Finger alternation', BASS, 110, 5, 'Strict index and middle, even across strings.'],
  ['Walking lines', BASS, 126, 6, 'Land on the root on beat one.'],
  ['Slap and pop', BASS, 92, 5, 'Loose wrist. The thumb bounces off the string.']
]
const SONGS = [
  ['Amazing Grace', 72],
  ['Asturias', 130],
  ['Canon in D', 60],
  ['Greensleeves', 92],
  ['House of the Rising Sun', 116],
  ['Lágrima', 68],
  ['Malagueña', 148],
  ['Romance Anónimo', 90]
]
const SONG = 'Song'
const DAYS = {
  Technique: [
    ['Spider exercise'],
    ['Alternate picking', 'Downpicking'],
    ['Major scales, all positions'],
    ['Legato runs', 'Sweep arpeggios'],
    [SONG]
  ],
  'Low end': [['Finger alternation'], ['Walking lines'], ['Slap and pop'], [SONG]],
  Rhythm: [['Strumming patterns'], ['Barre chord changes'], ['Downpicking'], [SONG]],
  Musicianship: [['Major scales, all positions'], ['Sight reading'], ['Ear training'], [SONG]],
  Repertoire: [[SONG], ['Strumming patterns'], ['Barre chord changes']]
}
/** Starting today, so the images look the same whatever weekday they're taken on. */
const WEEK = [
  ['Technique', 'Low end'],
  ['Rhythm'],
  ['Musicianship'],
  ['Technique'],
  ['Low end', 'Repertoire'],
  ['Rhythm'],
  []
]
const HISTORY_DAYS = 210

const random = (() => {
  let x = 20261105
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 2 ** 32
  }
})()
const text = (value) => (value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`)
const pad = (n) => String(n).padStart(2, '0')
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function madeUpData() {
  const sql = []
  const all = [
    ...EXERCISES.map(([name, instrument, bpm, minutes, notes]) => ({
      name,
      instrument,
      bpm,
      seconds: minutes * 60,
      notes
    })),
    ...SONGS.map(([name, bpm]) => ({
      name,
      instrument: null,
      bpm,
      seconds: null,
      notes: name === 'Canon in D' ? 'Slowly. Every note placed.' : ''
    }))
  ].map((e, i) => ({ ...e, id: i + 1, lastPlayed: -1 }))
  const songs = all.filter((e) => e.seconds === null)
  for (const e of all) {
    sql.push(`INSERT INTO Exercise (id, kind, instrument_id, name, description, bpm, allocated_seconds)
      VALUES (${e.id}, '${e.seconds ? 'exercise' : 'song'}', ${e.instrument}, ${text(e.name)}, ${text(e.notes)}, ${e.bpm}, ${e.seconds})`)
  }

  const dayNames = Object.keys(DAYS)
  const options = (slot) =>
    slot[0] === SONG ? songs : slot.map((n) => all.find((e) => e.name === n))
  dayNames.forEach((name, d) => {
    sql.push(`INSERT INTO Day (id, name) VALUES (${d + 1}, ${text(name)})`)
    DAYS[name].forEach((slot, position) => {
      const ids = slot[0] === SONG ? ['NULL'] : options(slot).map((e) => e.id)
      for (const id of ids) {
        sql.push(
          `INSERT INTO DayExercise (day_id, exercise_id, position) VALUES (${d + 1}, ${id}, ${position})`
        )
      }
    })
  })

  const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  const today = new Date()
  WEEK.forEach((names, offset) =>
    names.forEach((name, position) => {
      const weekday = weekdays[(today.getDay() + offset) % 7]
      sql.push(
        `INSERT INTO WeekSchedule VALUES ('${weekday}', ${position}, ${dayNames.indexOf(name) + 1})`
      )
    })
  )

  let sessionId = 0
  for (let ago = HISTORY_DAYS; ago > 0; ago--) {
    const scheduled = WEEK[(7 - (ago % 7)) % 7]
    const recent = ago <= 8
    // Now and then a day off, or something played on a rest day.
    const played = scheduled.length
      ? scheduled.filter((_, i) => random() < (recent && i === 0 ? 1 : 0.68))
      : recent || random() < 0.3
        ? ['Repertoire']
        : []
    played.forEach((dayName, block) => {
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago)
      const hour = block > 0 ? 21 : random() < 0.2 ? 9 : random() < 0.3 ? 15 : 18
      start.setHours(hour, Math.floor(random() * 50))
      sessionId++
      let at = start.getTime()
      const logs = DAYS[dayName].map((slot) => {
        const choices = options(slot)
        const ex = choices.reduce((a, b) => (b.lastPlayed < a.lastPlayed ? b : a)) // like the app
        const skipped = slot[0] !== SONG && random() < 0.05
        const progress = 1 - ago / HISTORY_DAYS
        const bpm = ex.bpm && Math.round(ex.bpm * (0.7 + 0.3 * progress) + random() * 6 - 3)
        const seconds = ex.seconds ?? 200 + Math.floor(random() * 200)
        at += ((skipped ? 0 : seconds) + 15 + random() * 45) * 1000
        if (!skipped) ex.lastPlayed = at
        const instrument = ex.instrument ?? (dayName === 'Low end' ? BASS : GUITAR)
        return `INSERT INTO ExerciseLog (session_id, exercise_id, exercise_name, status, bpm, seconds_allocated, instrument_id, logged_at)
          VALUES (${sessionId}, ${ex.id}, ${text(ex.name)}, '${skipped ? 'skipped' : 'completed'}', ${bpm}, ${seconds}, ${instrument}, '${new Date(at).toISOString()}')`
      })
      sql.push(
        `INSERT INTO PracticeSession (id, date, day_id, day_name, started_at, finished_at)
        VALUES (${sessionId}, '${localDate(start)}', ${dayNames.indexOf(dayName) + 1}, ${text(dayName)}, '${start.toISOString()}', '${new Date(at).toISOString()}')`,
        ...logs
      )
    })
  }
  return `BEGIN; ${sql.join(';\n')}; COMMIT;`
}

/** Runs in the page: an audio interface with someone playing steadily into both inputs. */
function fakeInterface() {
  const media = navigator.mediaDevices
  media.enumerateDevices = async () => [
    { kind: 'audioinput', deviceId: 'usb', groupId: '', label: 'USB audio interface' }
  ]
  media.getUserMedia = async () => {
    const ctx = new AudioContext()
    const out = ctx.createMediaStreamDestination()
    const merger = ctx.createChannelMerger(2)
    ;[0.14, 0.1].forEach((level, channel) => {
      const tone = ctx.createOscillator()
      const gain = ctx.createGain()
      gain.gain.value = level
      tone.connect(gain).connect(merger, 0, channel)
      tone.start()
    })
    merger.connect(out)
    return out.stream
  }
}

const app = await openApp(madeUpData)
const { page } = app
const resize = (height) =>
  page.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height,
    deviceScaleFactor: 1,
    mobile: false
  })
const theme = (value) =>
  page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] })

async function shoot(name, { keepFocus = false } = {}) {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }) // nothing hovered
  if (!keepFocus) await page.evaluate('document.activeElement?.blur()')
  await page.evaluate('document.fonts.ready.then(() => {})')
  await sleep(700) // animations
  const { result } = await page.send('Page.captureScreenshot')
  writeFileSync(
    new URL(`../docs/screenshots/${name}.png`, import.meta.url),
    Buffer.from(result.data, 'base64')
  )
  console.log(`${name}.png`)
}

try {
  await page.send('Page.enable')
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeInterface})()` })
  await resize(900)
  await theme('light')
  await app.reload()

  await resize(960) // both this and the day editor, which the README shows side by side
  await app.pickDay('Repertoire')
  await app.click('Song to play')
  await page.send('Input.insertText', { text: 'ma' })
  await shoot('song-picker', { keepFocus: true })
  await resize(900)
  await app.reload()

  await app.space()
  await sleep(5000) // some way into the exercise
  await app.see('4:53')
  await shoot('practice')
  await theme('dark')
  await shoot('practice-dark')
  await theme('light')
  // Something played today, so the stats aren't empty when the week has just started.
  for (let i = 0; i < DAYS.Technique.length; i++) await app.click('Finish')
  await app.see('Session complete')

  await app.click('Library')
  await app.click('', '[data-slot=card]:has([title="Technique"]) button[title=Edit]')
  await resize(960)
  await shoot('day-editor')
  await app.reload()
  await app.click('Library')
  await resize(960)
  await shoot('library')
  await resize(900)

  await app.click('History')
  await app.click('Progress')
  await app.click('Spider exercise')
  await app.click('All')
  await shoot('progress')
  await app.click('Stats')
  await resize(1700)
  await shoot('stats')
} finally {
  await app.close()
}
process.exit(0)
