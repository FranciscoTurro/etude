<p align="center">
  <img src="build/icon.png" alt="" width="96" />
</p>

<h1 align="center">Etude</h1>

<p align="center">A desktop practice timer for musicians. The clock only runs while you're actually playing.</p>

![The practice screen in the middle of an exercise](docs/screenshots/practice.png)

I wanted something that runs my practice routine for me: what to play today, for how long, and at what tempo, without losing count when I stop to look at my hands or check my phone. Etude listens through your microphone, so the timer pauses when you go quiet and picks up again when you start playing.

It logs every session, so you can also see whether the tempos are going up. Everything stays in a local database on your computer, with no account.

## What it does

### Practice

- **Sound-activated clock.** The clock runs while the mic hears something above a threshold you set (one per instrument), and stops 5 seconds after you go quiet. You can turn this off with the Listen switch, and it also just runs if there's no mic.
- **Runs the routine.** It counts down each exercise, plays a chime when time is up and queues the next one. Space starts and pauses.
- **Metronome.** It clicks at the exercise's BPM, with its own volume and on/off switch right under the clock. Pausing silences it too.
- **Tempo logging.** Nudge the BPM mid-exercise and that's the tempo that gets logged.
- **Notes per exercise.** Your observations for the current exercise stay on screen while you play.
- **Swap on the spot.** Change any exercise for another one for the same instrument, or for a song. It's just for that session: the saved day stays as it was.
- **False starts don't count.** End a session with less than half of it done and it asks whether to record it.
- **Dark mode**, for the late sessions.

<img src="docs/screenshots/practice-dark.png" alt="The practice screen in dark mode" />

### Plan

- **Exercises and songs.** Exercises have a set duration. Songs are untimed: the clock counts up until you hit Finish.
- **Days.** A day is an ordered list of slots, built by dragging things around.
- **Alternatives.** Put several exercises in one slot and it comes up with the one you've done least recently.
- **Song slots.** A song slot rotates through every song you have, so new ones join automatically. You can also search for a specific one.
- **Instruments.** Every exercise is for one instrument, and a day can mix them. It starts with guitar and bass; add, rename or remove them in Settings. Songs go with any: when one comes up you pick what you're playing it on, and that's what gets logged.
- **Week.** Assign one or more days to each weekday (say, a morning and an evening one). They're suggestions: the next one is waiting when you open the app, but you can play any other day instead, and the history only shows what you played.
- **Not in use.** Exercises that aren't on any day in your week get tagged, so you can spot what's fallen out of the routine.

![The library, with the week schedule and practice days](docs/screenshots/library.png)

<table>
  <tr>
    <td><img src="docs/screenshots/day-editor.png" alt="Editing a practice day by dragging exercises into slots" /></td>
    <td><img src="docs/screenshots/song-picker.png" alt="Searching for a song to play" /></td>
  </tr>
</table>

### Track

- **Progress.** A BPM chart for each exercise and song, listed by most played or A–Z.
- **Day.** Pick any day you practiced and see the whole session: each exercise in order, its tempo and how it compares with last time, how long it took, and where the time went.
- **Stats.** Totals by week, month and year, streaks, an activity heatmap, your biggest BPM gains and the exercises you keep skipping.

![The BPM progress chart for one exercise](docs/screenshots/progress.png)

<details>
<summary>The full stats page</summary>

![The stats page](docs/screenshots/stats.png)

</details>

<sub>The data in these screenshots is made up.</sub>

### Talk it over with an AI

Settings has a **practice summary**: your week, plus how the last four weeks went (days practiced, tempo trends, what you skip), as a short Markdown text. Copy it or download it as a `.md`, paste it into any AI chat and ask for suggestions.

## Building it

You'll need [Node.js](https://nodejs.org) and npm. I build it with Node 24 on Windows.

```bash
git clone https://github.com/FranciscoTurro/etude.git
cd etude
npm install
npm run dev
```

`npm install` also downloads Electron and sets up `better-sqlite3`, a native module. If that step fails, you're probably missing a C++ build toolchain.

To package it:

```bash
npm run build:win     # installer, in dist/
npm run build:unpack  # no installer, just a runnable folder in dist/
```

`build:mac` and `build:linux` exist too, but I only use and test it on Windows, so expect some rough edges there. The Windows build isn't code signed, so SmartScreen may warn you the first time you run it.

Run `npm run typecheck` to check types and `npm run format` to format the code. `npm test` builds the app and clicks through it with a temporary database, so your own data isn't touched. A few app windows open while it runs.

## Your data

Everything lives in one SQLite file, `etude.db`, in Electron's user data folder:

| OS      | Location                              |
| ------- | ------------------------------------- |
| Windows | `%APPDATA%\etude`                     |
| macOS   | `~/Library/Application Support/etude` |
| Linux   | `~/.config/etude`                     |

Settings has Export and Import buttons, which save or restore all of it as a single file. That's the way to move to another computer.

To try the app without touching your real data, point it at another folder by setting `ETUDE_DATA_DIR` before launching.

## How it's built

Electron, React 19, TypeScript, Tailwind CSS, [Base UI](https://base-ui.com) and [shadcn/ui](https://ui.shadcn.com), [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) and [Recharts](https://recharts.org), bundled with [electron-vite](https://electron-vite.org).

```
src/
  main/       Electron main process: window, IPC, and the database (queries and migrations)
  preload/    The API the UI gets to call
  renderer/   The React app: practice, library and history screens
  shared/     Types and validation used by both sides
tests/        End-to-end tests that drive the built app
```

The mic level and the metronome both use the Web Audio API. Metronome clicks are scheduled on the audio clock rather than with timers, so the beat shouldn't drift.
