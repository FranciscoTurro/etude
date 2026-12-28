import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { openApp, until } from './app.mjs'

let app
before(async () => (app = await openApp()))
after(() => app.close())

test('time up logs the exercise and queues the next one', async () => {
  await app.click('Run the clock only while playing', '[role=switch]')
  await app.pickDay('Quick')
  await app.space()
  await app.see('Playing')
  await until(
    () => app.logs().join() === 'Short:completed:1',
    () => `logs are ${app.logs()}`
  )
  await app.see('Press Space to start')
  assert.equal(await app.clock(), '1:00') // the next one starts from its own time
})

test('Space pauses and resumes', async () => {
  await app.space()
  await until(async () => (await app.clock()) === '0:59', app.clock)
  await app.space()
  await app.see('Paused')
  const paused = await app.clock()
  await sleep(1300)
  assert.equal(await app.clock(), paused)
  await app.space()
  await until(async () => (await app.clock()) < paused, app.clock)
})

test('Space is left alone while typing', async () => {
  await app.fill('Observations for G1', 'a', 'textarea')
  await app.space()
  assert.doesNotMatch(await app.text(), /Paused/)
  await app.page.evaluate('document.activeElement.blur()')
})

test('Ctrl+Z goes back to the exercise where it was, paused', async () => {
  await app.click('Finish')
  await app.see('Session complete')
  assert.deepEqual(app.logs(), ['Short:completed:1', 'G1:completed:1'])
  await app.undoKey()
  await app.see('Paused')
  assert.deepEqual(app.logs(), ['Short:completed:1'])
  assert.notEqual(await app.clock(), '1:00')
})

test('a session survives a trip to the library', async () => {
  const before = await app.clock()
  await app.click('Library')
  await app.click('Practice')
  await app.see('End session')
  assert.equal(await app.clock(), before)
})

test('the clock waits for sound above the threshold', async () => {
  await app.click('End session')
  await app.click('End session', '[role=alertdialog] button')
  await app.pickDay('GtrA')
  await app.click('Run the clock only while playing', '[role=switch]')
  await app.slide('Sound threshold', 0)
  await until(
    () => app.setting('audio_threshold_db:1') === '0',
    () => 'threshold not saved'
  )
  await app.reload() // forgets the sound heard before
  await app.space()
  await app.see('Waiting for sound')
  await sleep(1300)
  assert.equal(await app.clock(), '1:00')
})

test('no errors in the page', () => assert.deepEqual(app.page.exceptions, []))
