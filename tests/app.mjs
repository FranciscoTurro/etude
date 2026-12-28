// Runs the built app against a throwaway database and drives it like a user would: real
// clicks and keys, sent over the DevTools protocol. Your own Etude data is never touched.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const electron = createRequire(import.meta.url)('electron')
const TIMEOUT_MS = 4000
/** Dropdowns ignore clicks right after opening, so one press doesn't open and choose at once. */
const DROPDOWN_MS = 450

/** Retries `check` until it returns something truthy; fails with `describe()` if it never does. */
export async function until(check, describe) {
  const deadline = Date.now() + TIMEOUT_MS
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`Timed out: ${await describe()}`)
    await sleep(50)
  }
}

/** A DevTools protocol connection to one target (the page, or the main process). */
async function connect(url) {
  const ws = new WebSocket(url)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  const pending = new Map()
  const exceptions = []
  let nextId = 0
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data)
    if (msg.id) {
      pending.get(msg.id)?.(msg)
      pending.delete(msg.id)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      exceptions.push(msg.params.exceptionDetails.exception?.description)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      pending.set(++nextId, resolve)
      ws.send(JSON.stringify({ id: nextId, method, params }))
    })
  await send('Runtime.enable')
  async function evaluate(expression) {
    const { result } = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      includeCommandLineAPI: true // gives the main process `require`
    })
    if (result?.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'Evaluation failed')
    }
    return result?.result?.value
  }
  return { send, evaluate, exceptions, close: () => ws.close() }
}

async function launch(dir) {
  const proc = spawn(
    electron,
    [
      ROOT,
      `--user-data-dir=${join(dir, 'profile')}`,
      '--remote-debugging-port=0',
      '--inspect=0',
      // The windows of tests running at once cover each other, and covered ones get slowed down.
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
      '--mute-audio',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream'
    ],
    { env: { ...process.env, ETUDE_DATA_DIR: dir }, stdio: ['ignore', 'ignore', 'pipe'] }
  )
  const exited = new Promise((resolve) => proc.on('exit', resolve))
  let stderr = ''
  proc.stderr.on('data', (chunk) => (stderr += chunk))
  const say = () => `the app didn't start\n${stderr}`

  const mainUrl = await until(() => stderr.match(/Debugger listening on (ws:\S+)/)?.[1], say)
  const port = await until(() => stderr.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/)?.[1], say)
  const pageUrl = await until(async () => {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
    return targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl
  }, say)
  return { proc, exited, page: await connect(pageUrl), main: await connect(mainUrl) }
}

const FIXTURES = (weekday) => `
  PRAGMA user_version = 5; -- so opening the app again also runs the migrations after it
  INSERT INTO Exercise (id, kind, instrument_id, name, bpm, allocated_seconds) VALUES
    (1, 'exercise', 1, 'G1', 80, 60),   (2, 'exercise', 1, 'G2', 90, 60),
    (3, 'exercise', 1, 'G3', NULL, 60), (4, 'exercise', 1, 'G4', 100, 60),
    (5, 'exercise', 2, 'B1', 70, 60),   (6, 'exercise', 2, 'B2', 70, 60),
    (7, 'song', NULL, 'SongX', 120, NULL), (8, 'song', NULL, 'SongY', NULL, NULL),
    (9, 'exercise', 1, 'Short', 100, 2);
  INSERT INTO Day (id, name) VALUES
    (1, 'GtrA'), (2, 'GtrB'), (3, 'BassI'), (4, 'BassII'), (5, 'Quick'), (6, 'Choices');
  INSERT INTO DayExercise (day_id, exercise_id, position) VALUES
    (1, 1, 0), (1, 2, 1), (1, NULL, 2), (1, 4, 3),
    (2, 2, 0), (2, 3, 1),
    (3, 5, 0), (3, 6, 1),
    (4, 6, 0), (4, 5, 1),
    (5, 9, 0), (5, 1, 1),
    (6, 1, 0), (6, 2, 0), (6, NULL, 1);
  INSERT INTO WeekSchedule VALUES ('${weekday}', 0, 1), ('${weekday}', 1, 3);
  -- One session with nothing logged, and one played on an instrument that's gone (9)
  INSERT INTO PracticeSession (id, date, day_id, day_name, started_at, finished_at) VALUES
    (1, '2026-01-01', 1, 'GtrA', '2026-01-01T10:00:00.000Z', '2026-01-01T10:01:00.000Z'),
    (2, '2026-01-02', 1, 'GtrA', '2026-01-02T10:00:00.000Z', '2026-01-02T10:05:00.000Z');
  INSERT INTO ExerciseLog
    (session_id, exercise_id, exercise_name, status, bpm, seconds_allocated, instrument_id, logged_at)
    VALUES (2, 1, 'G1', 'completed', 75, 60, 9, '2026-01-02T10:05:00.000Z');
`

/** Today suggests GtrA, then BassI, unless given other data: SQL for today's weekday. */
export async function openApp(data = FIXTURES) {
  const dir = mkdtempSync(join(tmpdir(), 'etude-test-'))
  const withDb = (use) => {
    const db = new DatabaseSync(join(dir, 'etude.db'))
    try {
      return use(db)
    } finally {
      db.close()
    }
  }
  const query = (sql, ...args) => withDb((db) => db.prepare(sql).all(...args))
  const exec = (sql) => withDb((db) => db.exec(sql))

  // The first run creates the tables; the second one opens the sample data.
  const first = await launch(dir)
  first.proc.kill()
  await first.exited
  exec(data(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()]))
  const { proc, exited, page, main } = await launch(dir)

  const text = () => page.evaluate('document.body.innerText')
  /** Runs `fn(elements)` in the page over the visible elements matching `selector`. */
  const query$ = (selector, fn) =>
    page.evaluate(
      `(${fn})([...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.checkVisibility()))`
    )
  const oneLine = `(e) => e.innerText.replace(/\\s+/g, ' ').trim()`

  /** Where the element is, once it exists and has stopped moving. */
  async function locate(name, selector) {
    let last = ''
    const spot = () =>
      query$(
        selector,
        `(els) => {
          const e = els.find((e) =>
            (e.getAttribute('aria-label') || e.textContent).trim().includes(${JSON.stringify(name)}))
          if (!e || e.disabled) return null
          e.scrollIntoView({ block: 'nearest' })
          const r = e.getBoundingClientRect()
          return [r.x + r.width / 2, r.y + r.height / 2]
        }`
      )
    return until(
      async () => {
        const at = await spot()
        const settled = at && last === String(at)
        last = String(at)
        return settled && at
      },
      async () => `no "${name}" (${selector}) in:\n${await text()}`
    )
  }

  async function click(name, selector = 'button') {
    const [x, y] = await locate(name, selector)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      const button = type === 'mouseMoved' ? 'none' : 'left'
      await page.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1 })
    }
    await sleep(100)
  }

  async function press(code, { key, keyCode, ctrl = false }) {
    const event = { code, key, windowsVirtualKeyCode: keyCode, modifiers: ctrl ? 2 : 0 }
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
    await sleep(100)
  }

  const app = {
    page,
    main,
    /** Resolves once the app has quit. It won't while a debugger is attached, so this detaches. */
    async exit() {
      main.close()
      await exited
    },
    query,
    exec,
    text,
    click,
    space: () => press('Space', { key: ' ', keyCode: 32 }),
    undoKey: () => press('KeyZ', { key: 'z', keyCode: 90, ctrl: true }),
    enter: () => press('Enter', { key: 'Enter', keyCode: 13 }),

    /** Waits for the text to show up. */
    see: (expected) =>
      until(
        async () => (await text()).includes(expected),
        async () => `no "${expected}" in:\n${await text()}`
      ),
    /** Replaces what's in a text field. */
    async fill(label, value, selector = 'input') {
      await click(label, selector)
      await page.evaluate('document.activeElement.select()')
      await page.send('Input.insertText', { text: value })
      await sleep(100)
    },
    /** Moves a slider. */
    slide: (label, value) =>
      query$(
        `input[aria-label="${label}"]`,
        `([e]) => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${value}')
          e.dispatchEvent(new Event('input', { bubbles: true }))
        }`
      ),
    async pickDay(name) {
      // By typing: the list scrolls under the mouse as it moves.
      await click('Day to practice')
      await sleep(DROPDOWN_MS)
      for (const key of name) {
        await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key })
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key })
      }
      await app.enter()
      await until(
        async () =>
          (await query$('main ol', `([e]) => e?.closest('section').innerText`))?.startsWith(name),
        async () => `${name} wasn't picked:\n${await text()}`
      )
      // Space is left alone until the list has closed.
      await until(
        async () => (await query$('[role=listbox]', '(els) => els.length')) === 0,
        () => 'the day list stayed open'
      )
    },
    /** Swaps what's in a slot; resolves to everything that was offered. */
    async swap(from, to) {
      await click(`Swap ${from}`)
      await locate(to, '[role=option]')
      const offered = await query$('[role=option]', `(els) => els.map(${oneLine})`)
      await click(to, '[role=option]')
      return offered
    },
    async reload() {
      await page.evaluate('window.stale = true; location.reload()')
      await until(
        () => page.evaluate('!window.stale && !!window.api').catch(() => false),
        () => 'the page did not reload'
      )
      await app.see('Observations').catch(() => {}) // not there on a rest day
    },

    /** The practice header: today's days, done and suggested. */
    header: () => query$('main header', `([e]) => (${oneLine})(e.firstElementChild)`),
    /** The rows of the day being practiced, e.g. '1 G1 1:00'. */
    slots: () => query$('main ol li', `(els) => els.map(${oneLine})`),
    clock: () =>
      query$('[aria-label="Time remaining"], [aria-label="Time played"]', `([e]) => e?.innerText`),

    /** Every session as 'day:logs', oldest first. */
    sessions: () =>
      query(
        `SELECT day_name || ':' || COUNT(l.id) AS s FROM PracticeSession p
         LEFT JOIN ExerciseLog l ON l.session_id = p.id GROUP BY p.id ORDER BY p.id`
      ).map((r) => r.s),
    /** The newest session's logs as 'exercise:status:instrument'. */
    logs: () =>
      query(
        `SELECT exercise_name || ':' || status || ':' || COALESCE(instrument_id, '-') AS l
         FROM ExerciseLog WHERE session_id = (SELECT MAX(id) FROM PracticeSession) ORDER BY id`
      ).map((r) => r.l),
    setting: (key) => query('SELECT value FROM Setting WHERE key = ?', key)[0]?.value,

    async close() {
      proc.kill()
      await exited
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    }
  }
  // Clicks sent while the window is still opening and maximizing get lost.
  await until(
    () =>
      main.evaluate(
        `process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].isMaximized()`
      ),
    () => 'the window did not open'
  )
  await app.see('Suggested:')
  await sleep(500)
  return app
}
