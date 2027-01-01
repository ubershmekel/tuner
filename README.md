# Tuner Audio Tools (TAT)

A guitar tuner that runs in the browser, on a phone or a computer. Play a note and it shows how far off you are.

**[Open the tuner](https://ubershmekel.github.io/tuner/)**

<img src="docs/screenshot.png" width="300" alt="The tuner showing a note, how many cents off it is, and a graph of the pitch over the last few seconds">

- **Four modes.**
  - *Tune* gets you to a note.
  - *Follow* shows your pitch moving across notes, for singing, slides and vibrato. It zooms to fit the recent held notes and sustained pitch trace. Yellow lines show the average pitch of each held note with its name and frequency. Tap one for its duration, pitch variation and overtone levels.
  - *Spectrum* shows the overtones live, names the strongest, and marks where exact multiples of the pitch would fall. Freeze it, hold the peaks, or tap Save to compare the last note you held with the next. Sounds can also be saved from note details in Follow.
  - *Spectrogram* shows the overtones over time, for plucks, decays and bends. Brighter is louder. Tap a line for its pitch.
- **Finds the note by itself.** There is no need to pick a string, and it works for any note on a piano.
- **Shows pitch over time.** The graph zooms in as you get close. Blue is too low, red is too high, and green is within 2 cents. Once green, it stays green until 3 cents off.
- **Follows your hand.** In Tune, the reading moves as soon as you turn the peg, and ignores the wobble of a pluck, a finger on the string, and the fade.
- **Keeps audio on your device.** No sound is recorded or uploaded. Saved measurements and spectra are stored only in your browser.

Settings has the A4 reference (400 to 480 Hz), how steady the reading is, which algorithm Tune uses, whether Spectrogram pauses in silence, and an optional row of guitar strings that get ticked off once they are in tune. If something seems wrong, **Mic check** in Settings shows what the microphone is picking up.

## Development

You need Node.js 24.

```sh
npm install
npm run dev      # http://localhost:5180
npm test
npm run build    # type-checks, then writes dist/
npm run score    # one number for how well the pitch engine does; lower is better
npm run score -- all   # the same for every version of Tune, side by side
```

Browsers only allow the microphone on HTTPS or localhost. To try a build on a phone, run `npm run phone` and open `https://<your computer's IP>:5443` on the same network. The certificate is self-signed, so the browser will warn you first.

`npm run check:browser -- <url> <screenshot folder> <recording.wav> <recording for the other modes.wav>` drives a running copy in your installed Chrome, using a WAV file as the microphone.

`node scripts/share-images.mjs` redraws the picture shown when the link is shared, and `favicon.ico`. Run it after changing `public/favicon.svg`.

Pitch is not tested with pass or fail. `npm run score` plays 374 sounds through the engine: recorded tunings, other recordings, and made-up instruments whose true pitch is known. It adds up what went wrong: wrong notes, lagging behind a peg, skipping over part of a turn, sticking, jumping, needless movement, and cents off. It takes a bit over a minute and compares the result with [score/baseline.json](score/baseline.json), and `npm run score -- --save` makes a new baseline. What each fault costs is in [score/case.ts](score/case.ts). Use it after changing [config.ts](src/engine/config.ts), or to compare needles. [lab/README.md](lab/README.md) explains how to make and train new ones.

`npm test` covers what is yes or no, and checks that the loss over a sample of made-up sounds has not got clearly worse. The guitar and piano recordings are not in the repo. Without them, the tests and the score use only the other sounds.

Every push to `main` is tested and published to GitHub Pages.

## How it works

1. An audio worklet passes microphone samples to a web worker, so detection never blocks the page.
2. [note-namer.ts](src/engine/note-namer.ts) names the note in every mode, by finding the piano key whose overtones best explain the sound.
3. Tune: [overtones.ts](src/engine/overtones.ts) measures each overtone by itself, [stretch.ts](src/engine/stretch.ts) allows for stiff strings, whose overtones run sharp, and a needle from [needles](src/engine/needles) decides how the display moves. [tune-tracker.ts](src/engine/tune-tracker.ts) puts them together. Settings also offers the first version, which uses step 4 with `originalSettings`.
4. The other modes: [pitch-detector.ts](src/engine/pitch-detector.ts) finds the pitch with the McLeod method, a normalised autocorrelation, [sustain.ts](src/engine/sustain.ts) follows the overtones of a fading note, and [tracker.ts](src/engine/tracker.ts) smooths the reading.
5. [held.ts](src/engine/held.ts) finds held notes and averages them, for Follow.
6. [sound-meter.ts](src/engine/sound-meter.ts) averages the spectrum of a held note, and [peaks.ts](src/engine/peaks.ts) finds the overtones in it.
7. [spectrogram.ts](src/engine/spectrogram.ts) makes each column of the spectrogram, with a long window for low notes and shorter ones for high notes.

The numbers to tune are all in [config.ts](src/engine/config.ts). Everything in [src/engine](src/engine) is plain TypeScript with no browser dependencies: samples in, notes out.

## License

[MIT](LICENSE)
