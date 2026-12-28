import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { openApp, until } from './app.mjs'

let app
before(async () => (app = await openApp()))
after(() => app.close())

async function playDay(name) {
  await app.pickDay(name)
  await app.click('Finish')
  await app.click('Finish')
  await app.see('Session complete')
}

test('another day uses up a suggestion, first one for the same instrument', async () => {
  assert.match(await app.header(), /Suggested: ?GtrA ?BassI$/)
  await playDay('GtrB')
  assert.match(await app.header(), /GtrB Suggested: ?BassI$/)
  await playDay('BassII')
  assert.match(await app.header(), /GtrB ?BassII$/)
})

test('history only shows what was played', async () => {
  await app.reload()
  await app.see("Today's practice is done")
  assert.deepEqual(app.sessions(), ['GtrA:1', 'GtrB:2', 'BassII:2'])
  await app.click('History')
  await app.click('Day')
  await app.see('BassII')
  const text = await app.text()
  assert.match(text, /GtrB/)
  assert.doesNotMatch(text, /Nothing logged|GtrA|BassI\b/)
})

test('progress, stats and the summary', async () => {
  await app.click('Progress')
  for (const range of ['30d', '1y', 'All']) {
    await app.click(range)
    await app.see('Latest')
  }
  await app.click('Stats')
  await app.see('Removed instruments')
  assert.match(await app.page.evaluate('window.api.data.summary()'), /of the last 28 days/)
})

test('closing mid-session can quit without recording', async () => {
  // The dialog is native, so it's replaced by one that answers on its own.
  const answerWith = (button) =>
    app.main.evaluate(`{
      const { dialog } = process.mainModule.require('electron')
      dialog.showMessageBoxSync = (_, options) => {
        globalThis.buttons = options.buttons
        return options.buttons.indexOf('${button}')
      }
    }`)
  const closeWindow = () =>
    app.main.evaluate(
      `process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].close()`
    )
  await app.click('Practice')
  await app.pickDay('GtrA')
  await app.click('Finish')
  await app.see('Completed')

  await answerWith('Keep practicing')
  await closeWindow()
  assert.deepEqual(await app.main.evaluate('globalThis.buttons'), [
    'Quit',
    'Keep practicing',
    'Quit without recording'
  ])
  assert.equal(app.sessions().at(-1), 'GtrA:1')
  assert.deepEqual(app.page.exceptions, [])

  await answerWith('Quit without recording')
  void closeWindow()
  await until(() => app.sessions().length === 3, app.sessions)
  await app.exit()
})
