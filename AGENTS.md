# Notes for agents

See [README.md](README.md) for the commands and how the code is organised.

## Running tests on Windows

If every test file fails with "Vitest failed to find the current suite", the working directory has a lowercase drive letter (`e:\`). Run from `E:\...` instead: `cd /e/dev/apps/tuner` in Git Bash, or `Set-Location E:\dev\apps\tuner` in PowerShell. The code is not at fault.

## Checking the UI

Unit tests do not cover drawing. After changing the graph or readout, run the browser check against a dev server and look at the screenshots:

```sh
npx vite --port 5199 --strictPort
npm run check:browser -- http://localhost:5199/ <screenshot folder>
```

It takes about 40 seconds and uses `raw-local/guitar-fixture.wav` as the microphone. `raw-local` is not in git, so other machines must pass their own WAV file as a third argument. Put screenshots outside the repo.

## Pitch graph

- `SPAN_SECONDS` in [pitch-graph.ts](src/ui/pitch-graph.ts) sets the scroll speed: more seconds across is slower.
- Graph time is not audio time. It only advances while a note is live, and silences are cut to `MAX_GAP_SECONDS`. This is deliberate: the graph should not scroll when no note is sounding.
