# Status and to do

## Done
- Mic test page. The owner compared its pitch with another tuner app and they agreed. It now lives in Settings → Mic check.
- Pitch engine and its tests.
- Tune mode, with Hz and an optional string row.
- Follow mode and the mode picker with captions. Follow and Measure label held notes with name and Hz, and keep visible held notes in frame across wide pitch jumps.
- Publishing to https://ubershmekel.github.io/tuner/ on every push to `main`.

- Measure mode: averages a held sound. Tapping a yellow line in Follow or Measure shows that sound's pitch, spread and overtones, with levels in dBFS and relative to the strongest peak.
- Spectrum mode: named peaks, marks at exact multiples, freeze, peak hold, tap a peak, and compare with a sound saved from note details. Saved sounds survive a reload.
- New Tune engine and display. All 53 notes in the three recordings are right, each within 0.22 s. The score went from 5.82 to 0.71 (`npm run score`, lower is better). The owner has not tried it yet.

## Next
1. **Owner to confirm Tune by ear and on the phone**, on guitar and piano: is it steady, does it follow a peg quickly enough, and does it sound in tune?
2. **Replace the pass/fail pitch tests with a loss over a large corpus.** The owner has decided that yes/no tests for pitch are wrong, and that no single check should be relied on. A first version is on the local branch `corpus-score` (not pushed, not merged): 601 sounds, made of 432 seeded random ones with known pitch, half of them held out, and the real recordings played plain, at 48 kHz, with hiss, and shifted by known cents. First run: loss 3.08, held-out 3.12, in 99 s. Left to do:
   - Fix the type error in `score/case.ts` (`findLastIndex` needs a newer `lib`), and get the run under a minute.
   - Check the scorer itself before trusting it. `Follow: singing` averages 22 cents of error, probably because it compares each reading with the pitch at the end of its window instead of the middle. Look into `left to fade 4` (60.96) too.
   - Save a baseline (`npm run score -- --save`), then score the old engine (`bf5cf1b`) on the same corpus.
   - Remove the pitch tests it replaces: `clip-checks`, `clips`, `cuts`, `steady-*`, `keys-*`, `peg-turns`, `plucks`, `synthetic-*`, including the 14 marked `it.fails`. `follow` and `measure` import `folder` from `clip-checks`. Keep yes/no tests for things that are yes or no, such as the display and saved captures. Decide which pitch checks in `follow`, `measure` and `sustain` go too.
   - GitHub only runs `npm test`, so give it one check that the loss over the made-up sounds has not got clearly worse than the baseline.
   - Update the test targets in SPEC.md and the "never loosen a test" rule in AGENTS.md to match.
3. **More recordings**, ideally kept aside to check changes rather than tune to: another guitar, a bass or ukulele, soft plucks, slow and quick peg turns while the string rings, and a noisy room.
4. **Owner to try Follow with a real voice**, and record some singing for `raw-local`: a held note, vibrato, a slide and an octave leap. So far it has only been tested on a synthetic voice (`tests/voice.ts`), the horn video and the guitar recordings.
5. **Owner to try Measure and Spectrum with real horns.** Hold each note steady for a second or more. The horns in the video mostly bend, which smears their overtones.
6. **Offline install (PWA):** manifest with portrait orientation, icons, service worker. Phones refuse service workers on the self-signed `npm run phone` address, so test on the GitHub Pages site. It is served from `/tuner/`, so mind the paths and scope.

## Open questions for the owner
- Commit the 16 short clips in `raw-local/flac` (2 MB)? Then GitHub would test real guitar sound before publishing. Listen to them for voices first. To add them: `git add -f raw-local/flac`.
- A capture is laid over the live spectrum at the level it was recorded, so a horn blown louder sits higher. Line up their strongest peaks instead?

## Not tested on a real phone
- Follow, Measure, Spectrum and the mode picker.
- Detection time. It was 0.43 ms on the owner's iPhone in the first version. On the PC, Tune now takes about 2 ms, up from 0.7–1.1. The target is under 8 ms on the phone: see Settings → Mic check.
- Calls, app switching, locking the phone, and whether the screen stays awake.
- Android, and Safari itself. The owner's iPhone report came from Chrome on iOS 27.

## Learned from real recordings
Every recording and what it checks is listed in `tests/clips.ts`. A test fails if one in `raw-local` is missing from the list.

- iPhone reports 48 kHz and echo cancellation off. It does not report noise suppression or auto gain.
- The owner's room has a rumble around 55–60 Hz at about −50 dB. The raw detector reads it as A1 when a string fades, so new notes must stand out from learned noise.
- As E2 and G3 fade, the second partial outlasts the fundamental, so the raw detector jumps up an octave.
- Damping a string smears the last readings by 10 cents or more, so the engine freezes instead.
- A pluck bends the string by 1 to 4 cents, mostly sharp, and takes about half a second to settle. Tune's hold keeps that off the screen: on `guitar-5plucks.wav` plucking again nudges the reading by 0.09 cents at most. The first pluck of a new string still shows some of its bend.
- Steadiness costs speed. After a half-second peg turn on a ringing string, the reading is 1.7 cents off on average over the next 2 s; the old engine managed 0.3 but moved with every pluck. Using a short median while the pitch is changing brought this down from 3.0 at no cost in steadiness.
- Piano strings from about E4 up have clearly stretched overtones. Guitar strings here do not, and correcting for stretch that is not there shifted B3 by 2 cents, so it is only corrected when it explains most of the disagreement between overtones.
- The bottom of the piano has almost no fundamental, and ripples beside a strong peak can look like A0's overtones, so the namer ignores them.
- Vibrato blurs its own partials, so the partials stage loses it and Tune goes blank for a wide one. Follow only uses the partials once a sound has faded by `fadedDb`, and lets a loud sound start a note without them.
- When loudness swings with the vibrato, the detector hears the louder half more, and the average came out up to 23 cents off. Timing each reading by the middle of its energy (`age`) brings it within 5.
- Follow does not hide a hand stopping a string, so its sag shows as a short dip before the next pluck. After a string has faded, room rumble can still show as a brief A1.
- Touching a ringing string can bend its pitch about +8 cents just before it stops. That is real, not an error.
- `raw-local/guitar-notes-long.wav` was made from the `.mp4` beside it: `ffmpeg -i guitar-notes-long.mp4 -ac 1 -c:a pcm_s16le guitar-notes-long.wav`. `guitar-5plucks.wav` and `horns-test-video.wav` were made the same way.
- The horns in the video bend by 16 to 64 cents while they are held. The spectrum covers 0.34 s and the pitch average other moments, so overtones are compared with the fundamental's own peak in the same spectrum. That puts the two steadiest within 10 cents of exact multiples. Past `BENDING_CENTS` the capture says its overtones are rough: in the worst one they are 125 cents out.
- On a phone an octave of the spectrum is about 53 px wide, so an overtone 20 cents off is only 1 px from its mark. That is why tapping a peak gives the distance in cents.
- Peak hold over a sliding note leaves wide humps, which mostly do not count as peaks and get no label.
