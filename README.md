# Tuner

A guitar tuner that runs in the browser, on a phone or a computer. Play a note and it shows how far off you are.

**[Open the tuner](https://ubershmekel.github.io/tuner/)**

<img src="docs/screenshot.png" width="300" alt="The tuner showing a note, how many cents off it is, and a graph of the pitch over the last few seconds">

- **Four modes.**
  - *Tune* gets you to a note.
  - *Follow* shows your pitch moving across notes, for singing, slides and vibrato, and averages each note you hold.
  - *Measure* tells you what a sound is: its average pitch, how much it varies and its strongest overtones. Capture sounds to compare them.
  - *Spectrum* shows the overtones live, names the strongest, and marks where exact multiples of the pitch would fall. Freeze it, hold the peaks, or lay a capture over it.
- **Finds the note by itself.** There is no need to pick a string, and it works for any note from about 50 to 1600 Hz.
- **Shows pitch over time.** The graph zooms in as you get close. Blue is too low, red is too high, and green is within 2 cents.
- **Follows a string as it fades**, and ignores the wobble right after a pluck.
- **Keeps audio on your device.** No sound is recorded or uploaded. Captures are stored only in your browser.

Settings has the A4 reference (400 to 480 Hz), how steady the reading is, and an optional row of guitar strings that get ticked off once they are in tune. If something seems wrong, **Mic check** in Settings shows what the microphone is picking up.

## Development

You need Node.js 24.

```sh
npm install
npm run dev      # http://localhost:5180
npm test
npm run build    # type-checks, then writes dist/
```

Browsers only allow the microphone on HTTPS or localhost. To try a build on a phone, run `npm run phone` and open `https://<your computer's IP>:5443` on the same network. The certificate is self-signed, so the browser will warn you first.

`npm run check:browser -- <url> <screenshot folder> <recording.wav> <recording for the other modes.wav>` drives a running copy in your installed Chrome, using a WAV file as the microphone.

Some tests use guitar recordings that are not in the repo. They are skipped when the files are missing. The rest use generated sounds.

Every push to `main` is tested and published to GitHub Pages.

## How it works

1. An audio worklet passes microphone samples to a web worker, so detection never blocks the page.
2. [pitch-detector.ts](src/engine/pitch-detector.ts) finds the pitch with the McLeod method, a normalised autocorrelation.
3. [sustain.ts](src/engine/sustain.ts) follows the note's overtones once the string gets too quiet for that.
4. [tracker.ts](src/engine/tracker.ts) decides which note to show and smooths the reading. It also holds the settings of each mode.
5. [held.ts](src/engine/held.ts) finds held notes and averages them, for Follow and Measure.
6. [sound-meter.ts](src/engine/sound-meter.ts) averages the spectrum of a held note, and [peaks.ts](src/engine/peaks.ts) finds the overtones in it.

Everything in [src/engine](src/engine) is plain TypeScript with no browser dependencies: samples in, notes out.

## License

[MIT](LICENSE)
