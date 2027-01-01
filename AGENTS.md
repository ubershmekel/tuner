# Notes for agents

See [README.md](README.md) for the commands and how the code is organised.

- [docs/SPEC.md](docs/SPEC.md): what the owner asked for, including later changes. Read it before building a mode.
- [docs/TODO.md](docs/TODO.md): what is done, what is next, open questions. Keep it up to date.

## Working rules

- Never loosen a test to make it pass. If a target is unrealistic, show the owner the numbers.
- Never commit anything from `raw-local`.
- Commit at each working step, but do not push unless asked. A push to `main` publishes the site.
- Show the owner each mode before starting the next, and say what could not be tested without a real phone.

## Running tests on Windows

If every test file fails with "Vitest failed to find the current suite", the working directory has a lowercase drive letter (`e:\`). Run from `E:\...` instead: `cd /e/dev/apps/tuner` in Git Bash, or `Set-Location E:\dev\apps\tuner` in PowerShell. The code is not at fault.

## Checking the UI

Unit tests do not cover drawing. After changing the graph or readout, run the browser check against a dev server and look at the screenshots:

```sh
npx vite --port 5199 --strictPort
npm run check:browser -- http://localhost:5199/ <screenshot folder>
```

It takes about 40 seconds, in real time, so do not run it beside the tests. It uses `raw-local/guitar-fixture.wav` as the microphone. `raw-local` is not in git, so other machines must pass their own WAV file as a third argument. Follow and Spectrum are checked with `raw-local/horns-test-video.wav`, or a fourth argument, and Spectrogram with both. Put screenshots outside the repo. If files may change while it runs, point it at a built copy (`vite build`, `vite preview`), because the dev server reloads the page on every edit.

## Scoring the pitch engine

`npm run score` prints one loss for Tune, about 30 seconds, and `npm run score -- all` compares every needle. After changing the engine or [config.ts](src/engine/config.ts), compare it with the last score in [docs/TODO.md](docs/TODO.md). The owner treats this as a loss to reduce, not a set of tests that must all pass.

Never trade following the peg for steadiness. A frozen needle scores well for holding still, and the owner called the version that did that garbage. Before trusting a better score, leave a recording out of the fitting, and plot what is shown against the true pitch. See [lab/README.md](lab/README.md).

## Recordings

When the owner adds a recording to `raw-local`, list it in [tests/clips.ts](tests/clips.ts) with what it should show. Every clip gets the shared checks: right notes, shown quickly, held steady.

`npm run cut-clips` cuts short FLAC clips, listed in the same file, into `raw-local/flac`. The owner has not decided whether to commit them, so do not. If they say yes, `git add -f raw-local/flac` is all it takes: the tests already look there.

## Pitch graph

- `SPAN_SECONDS` in [pitch-graph.ts](src/ui/pitch-graph.ts) sets the scroll speed: more seconds across is slower.
- Graph time is not audio time. It only advances while a note is live, and silences are cut to `MAX_GAP_SECONDS`. This is deliberate: the graph should not scroll when no note is sounding.
