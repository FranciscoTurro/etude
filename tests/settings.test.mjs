import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { openApp, until } from './app.mjs'

let app
before(async () => (app = await openApp()))
after(() => app.close())

const waitForSetting = (key, value) =>
  until(
    () => app.setting(key) === value,
    () => `${key} is ${app.setting(key)}, expected ${value}`
  )
const lastBpm = () => app.query('SELECT bpm FROM ExerciseLog ORDER BY id DESC LIMIT 1')[0].bpm

test("a BPM over the limit isn't logged", async () => {
  await app.pickDay('BassI')
  await app.fill('Metronome BPM', '1200')
  await app.click('Finish')
  await app.see('Completed')
  assert.equal(lastBpm(), 70) // the exercise's own
  const error = await app.page.evaluate(`window.api.sessions
    .log({ sessionId: 2, exerciseId: 1, exerciseName: 'x', instrumentId: 1, status: 'completed',
           bpm: 1200, secondsAllocated: 1, finishesSession: false })
    .then(() => null, (e) => e.message)`)
  assert.match(error, /between 1 and 400/)
})

test("if the last exercise can't be saved, trying again logs it once", async () => {
  app.exec(`CREATE TRIGGER no_finish BEFORE UPDATE OF finished_at ON PracticeSession
            BEGIN SELECT RAISE(ABORT, 'nope'); END`)
  await app.fill('Metronome BPM', '95')
  await app.click('Finish')
  await app.see("Couldn't save this exercise")
  assert.deepEqual(app.logs(), ['B1:completed:2'])
  app.exec('DROP TRIGGER no_finish')
  await app.click('Finish')
  await app.see('Session complete')
  assert.deepEqual(app.logs(), ['B1:completed:2', 'B2:completed:2'])
  assert.equal(lastBpm(), 95)
})

test('practice settings are saved and come back', async () => {
  await app.pickDay('GtrA')
  await app.slide('Sound threshold', -30)
  await app.pickDay('BassI') // each instrument has its own
  await app.slide('Sound threshold', -20)
  await app.slide('Metronome volume', 25)
  await app.click('Metronome on')
  await waitForSetting('audio_threshold_db:1', '-30')
  await waitForSetting('audio_threshold_db:2', '-20')
  await waitForSetting('metronome_volume', '25')
  await waitForSetting('metronome_enabled', '0')
  await app.reload()
  await app.see('Metronome off')
  await app.see('-30 dB')
  await app.see('25%')
})

test('exercises without a BPM use the metronome tempo', async () => {
  await app.pickDay('GtrB')
  await app.click('Finish')
  await app.see('Not logged')
  await app.fill('Metronome BPM', '133')
  await waitForSetting('metronome_bpm', '133')
})

test('instruments can be added, renamed and deleted', async () => {
  const instruments = () => app.query('SELECT id, name FROM Instrument ORDER BY id')
  await app.click('Settings')
  await app.fill('New instrument', 'Piano')
  await app.click('Add')
  await until(() => instruments().length === 3, instruments)
  assert.equal(instruments()[2].id, 10) // not 3..9: old logs were played on 9
  await app.click('Delete Bass')
  await app.see('2 exercises use it')
  await app.fill('Name of Piano', 'Drums')
  await app.enter()
  await until(() => instruments()[2].name === 'Drums', instruments)
  await app.fill('New instrument', 'gUITAR')
  await app.click('Add')
  await app.see('already an instrument with that name')
  await app.click('Delete Drums')
  await until(() => instruments().length === 2, instruments)
  assert.deepEqual(app.page.exceptions, [])
})
