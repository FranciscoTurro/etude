import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { openApp, until } from './app.mjs'

// The tests in a file share one app and build on each other, in order.
let app
before(async () => (app = await openApp()))
after(() => app.close())

const waitForLogs = (expected) =>
  until(
    () => app.logs().join() === expected.join(),
    () => `logs are ${app.logs()}, expected ${expected}`
  )

test('opening an older database drops its empty sessions', () => {
  assert.deepEqual(app.sessions(), ['GtrA:1'])
})

test('a session that ends with nothing logged leaves no trace', async () => {
  await app.click('Play', 'button[title=Space]')
  await app.see('End session')
  assert.deepEqual(app.sessions(), ['GtrA:1', 'GtrA:0'])
  assert.equal((await app.page.evaluate('window.api.history.sessions()')).length, 1)
  await app.click('End session')
  await app.see("Nothing's done yet")
  await app.click('End session', '[role=alertdialog] button')
  await until(
    () => app.sessions().length === 1,
    () => `sessions are ${app.sessions()}`
  )
})

test('swaps offer the same instrument and songs, and can be taken back', async () => {
  const offered = (await app.swap('G1', 'G3')).join()
  assert.match(offered, /G2.*G4.*SongX.*SongY/)
  assert.doesNotMatch(offered, /B1|G1/)
  await until(async () => (await app.slots())[0].startsWith('1 G3'), app.slots)

  await app.swap('G4', 'SongY')
  await until(async () => (await app.slots())[3].startsWith('4 SongY'), app.slots)

  const songSlot = (await app.swap('SongX', 'G4')).join() // a Song slot takes exercises too
  assert.doesNotMatch(songSlot, /B1/)
  await until(async () => (await app.slots())[2].startsWith('3 G4'), app.slots)
  assert.equal((await app.swap('G4', 'Back to'))[0], 'Back to Song')
  await until(async () => (await app.slots())[2].startsWith('3 Song '), app.slots)
})

test('swapping mid-exercise logs nothing for the old one', async () => {
  await app.click('Play', 'button[title=Space]')
  await app.click('Pause', 'button[title=Space]')
  await app.swap('G3', 'G4')
  await app.see('Press Space to start')
  assert.deepEqual(app.logs(), [])
  await app.click('Finish')
  await waitForLogs(['G4:completed:1'])
})

test('undo keeps the swap', async () => {
  await app.click('Undo')
  await waitForLogs([])
  assert.match((await app.slots())[0], /^1 G4/)
  await app.click('Finish')
  await waitForLogs(['G4:completed:1'])
})

test('ending asks whether to record only under half done', async () => {
  await app.click('End session')
  await app.see('You completed 1 of 4')
  await app.click('Keep going')
  await app.click('Finish')
  await waitForLogs(['G4:completed:1', 'G2:completed:1'])
  await app.click('End session')
  await app.see('End this session?')
  await app.click('Keep going')
})

test('finishing the day offers the next suggestion and leaves the saved day alone', async () => {
  await app.click('Skip')
  await app.click('Finish')
  await app.see('Session complete')
  await waitForLogs([
    'G4:completed:1',
    'G2:completed:1',
    'Song playing:skipped:-',
    'SongY:completed:1'
  ])
  assert.deepEqual(
    app.query('SELECT exercise_id AS id FROM DayExercise WHERE day_id = 1').map((r) => r.id),
    [1, 2, null, 4]
  )
  await app.click('Next: BassI')
  await until(async () => /GtrA Suggested: ?BassI$/.test(await app.header()), app.header)
})

test("a session that isn't recorded is deleted and suggested again", async () => {
  await app.click('Skip')
  await waitForLogs(['B1:skipped:2'])
  await app.click('End session')
  await app.click("Don't record")
  await until(() => app.sessions().length === 2, app.sessions)
  await until(async () => /Suggested: ?BassI$/.test(await app.header()), app.header)
})

test('skipping to the end asks whether to record', async () => {
  await app.click('Skip')
  await app.click('Skip')
  await app.see('Session complete')
  await app.see('Record this session?')
  await app.click("Don't record")
  await until(() => app.sessions().length === 2, app.sessions)
})

test('alternatives, songs and what a song is played on', async () => {
  await app.pickDay('Choices')
  await app.click('G2', '[role=radio]')
  await app.click('Finish')
  await waitForLogs(['G2:completed:1'])
  await app.click('Song to play')
  await app.click('SongY', '[role=option]')
  await app.click('Bass', '[aria-label="Instrument for this song"] button')
  await app.click('Finish')
  await waitForLogs(['G2:completed:1', 'SongY:completed:2'])
})

test('notes and starting BPM edited mid-session are saved and shown', async () => {
  await app.pickDay('BassII')
  await app.click('Play', 'button[title=Space]')
  await app.fill('Observations for B2', 'loose wrist', 'textarea')
  await app.fill('Metronome BPM', '95')
  await app.click('Make 95 the starting BPM')
  await until(
    () => {
      const [e] = app.query('SELECT description, bpm FROM Exercise WHERE id = 6')
      return e.description === 'loose wrist' && e.bpm === 95
    },
    () => JSON.stringify(app.query('SELECT * FROM Exercise WHERE id = 6'))
  )
})

test('no errors in the page', () => assert.deepEqual(app.page.exceptions, []))
