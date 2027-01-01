# Status and to do

## Done
- Mic test page. The owner compared its pitch with another tuner app and they agreed. It now lives in Settings → Mic check.
- Pitch engine and its tests.
- Tune mode, with Hz and an optional string row.
- Follow mode and the mode picker with captions. Follow labels held notes with name and Hz, and keeps visible held notes in frame across wide pitch jumps.
- Publishing to https://ubershmekel.github.io/tuner/ on every push to `main`.

- Note details: tapping a yellow line in Follow shows that sound's pitch, spread and overtones, with levels in dBFS and relative to the strongest peak.
- Spectrum mode: named peaks, marks at exact multiples, freeze, peak hold, tap a peak, and compare with a sound saved from note details. Saved sounds survive a reload.
- New Tune engine and display. All 53 notes in the three recordings are right, each within 0.22 s. The owner tried it and found it stuck and jumpy, so the part that moves the reading was replaced:
- **Tune follows the peg at once.** The old needle heard the pitch within about 0.05 s, but held the display still for 0.3 to 0.7 s and then jumped. Three needles were compared. The score is now **1.05**, from 2.44 for the old one (`npm run score -- all`, lower is better). It is on a new scale, because it now includes tuning sessions, so it cannot be compared with older scores in git. See "Needles compared".
- Settings → Tune algorithm switches between the hand-written and the neural needle, even while a string rings. The report in Mic check says which was used.
- Spectrogram mode: overtones over time, freeze, and tap a line for its pitch. A column takes about 2 ms on the PC, 30 times a second, and only while this mode is open.
- Measure mode removed. Follow has the same note details, and saves sounds for Spectrum.

## Next
1. **Owner to try both Tune algorithms on the phone**, on guitar first, then piano. Which is better? If one clearly is, make it the default and consider removing the other. For each: does it follow each nudge at once, and is it still steady enough? `nearSeconds` in [config.ts](../src/engine/config.ts) is the setting between the two. At 0.65 it was calmer, but fell behind the peg.
2. **Replace the pass/fail pitch tests with a loss over a large corpus.** The owner has decided that yes/no tests for pitch are wrong, and that no single check should be relied on. A first version is on the local branch `corpus-score` (not pushed, not merged): 601 sounds, made of 432 seeded random ones with known pitch, half of them held out, and the real recordings played plain, at 48 kHz, with hiss, and shifted by known cents. First run: loss 3.08, held-out 3.12, in 99 s. Left to do:
   - It deletes `scripts/score.ts`, which has since been rewritten, so merging will conflict. Move the tuning sessions, the made-up strings and the choice of needle into it.
   - Fix the type error in `score/case.ts` (`findLastIndex` needs a newer `lib`), and get the run under a minute.
   - Check the scorer itself before trusting it. `Follow: singing` averages 22 cents of error, probably because it compares each reading with the pitch at the end of its window instead of the middle. Look into `left to fade 4` (60.96) too.
   - Save a baseline (`npm run score -- --save`), then score the old engine (`bf5cf1b`) on the same corpus.
   - Remove the pitch tests it replaces: `clip-checks`, `clips`, `cuts`, `steady-*`, `keys-*`, `peg-turns`, `plucks`, `synthetic-*`, including those marked `it.fails`. `follow` and `held-sounds` import `folder` from `clip-checks`. Keep yes/no tests for things that are yes or no, such as the display and saved captures. Decide which pitch checks in `follow`, `held-sounds` and `sustain` go too.
   - GitHub only runs `npm test`, so give it one check that the loss over the made-up sounds has not got clearly worse than the baseline.
   - Update the test targets in SPEC.md and the "never loosen a test" rule in AGENTS.md to match.
3. **More recordings**, ideally kept aside to check changes rather than tune to: another guitar, a bass or ukulele, soft plucks, fingers landing on strings, and a noisy room. The neural needle needs these most.
4. **Owner to try Follow with a real voice**, and record some singing for `raw-local`: a held note, vibrato, a slide and an octave leap. So far it has only been tested on a synthetic voice (`tests/voice.ts`), the horn video and the guitar recordings.
5. **Owner to try Follow's note details and Spectrum with real horns.** Hold each note steady for a second or more. The horns in the video mostly bend, which smears their overtones.
6. **Owner to try Spectrogram.** Is waiting in silence right, or should it always scroll? Are 12 seconds and 60 dB the right amounts?
7. **Offline install (PWA):** manifest with portrait orientation, icons, service worker. Phones refuse service workers on the self-signed `npm run phone` address, so test on the GitHub Pages site. It is served from `/tuner/`, so mind the paths and scope.

## Needles compared
Loss by sound, from `npm run score -- all`. Lower is better. "Made up" means synthesised, because there is no recording.

| | `stepping`, the old one | `gliding`, the default | `remembering`, neural |
|---|---|---|---|
| Guitar tuned up and down | 3.61 | 1.08 | **0.89** |
| Guitar and piano held | **0.90** | 1.42 | 1.06 |
| Made-up strings: bass, ukulele, piano, and others | 2.80 | **0.66** | 0.73 |
| All | 2.44 | 1.05 | **0.89** |

The neural one has heard these recordings in training, so that is not a fair win. On recordings left out of its training (`npm run lab -- compare`):

| | `gliding` | `remembering`, never heard it |
|---|---|---|
| `guitar-tune-up` | 1.19 | **1.05** |
| `guitar-tune-down` | **0.85** | 0.86 |
| `guitar-fixture-hard-plucks` | **1.44** | 2.36 |
| `piano-fixture` | 1.29 | 1.28 |

So it is no better yet at following, and wobbles more on hard plucks it does not know. `gliding` is the default until real use or more recordings change that. Its few constants were also fitted to these recordings, so it has a small advantage too.

## Open questions for the owner
- **Are the old stillness limits still wanted?** They were set before the owner asked for immediate feedback, and a needle that follows at once misses some of them. They are kept as they were and marked `it.fails`, each with a ceiling so that it cannot get worse. Most of the movement is the string settling after a pluck.

  | Check | Limit | Now |
  |---|---|---|
  | Guitar plucked hard, all plucks of a string: E2, A2, E4 | 1 cent | up to 1.03, 1.7, 1.7 |
  | The same, G3 | 2 cents | 4.0 |
  | Piano: E4, E1, B0 | 1.5 cents | up to 1.9, 1.6, 1.6 |
  | Piano C1 | 1.5 cents | up to 6.4 |
  | `guitar-5plucks`: D3 agrees with the plain detector | 0.5 cents | 1.4 |
  | Made-up noise: worst wander in 200 tries | 0.5 cents | 1.1, typically 0.5 |
- Commit the 16 short clips in `raw-local/flac` (2 MB)? Then GitHub would test real guitar sound before publishing. Listen to them for voices first. To add them: `git add -f raw-local/flac`.
- A capture is laid over the live spectrum at the level it was recorded, so a horn blown louder sits higher. Line up their strongest peaks instead?

## Not tested on a real phone
- Follow, Spectrum, Spectrogram and the mode picker.
- Tune's new needles, and choosing between them.
- Detection time. It was 0.43 ms on the owner's iPhone in the first version. On the PC, Tune now takes about 2.3 ms, up from 0.7–1.1. The target is under 8 ms on the phone: see Settings → Mic check.
- Calls, app switching, locking the phone, and whether the screen stays awake.
- Android, and Safari itself. The owner's iPhone report came from Chrome on iOS 27.

## Learned from real recordings
Every recording and what it checks is listed in `tests/clips.ts`. A test fails if one in `raw-local` is missing from the list.

- iPhone reports 48 kHz and echo cancellation off. It does not report noise suppression or auto gain.
- The owner's room has a rumble around 55–60 Hz at about −50 dB. The raw detector reads it as A1 when a string fades, so new notes must stand out from learned noise.
- As E2 and G3 fade, the second partial outlasts the fundamental, so the raw detector jumps up an octave.
- Damping a string smears the last readings by 10 cents or more, so the engine freezes instead.
- A pluck bends the string by 1 to 4 cents, mostly sharp, and takes about half a second to settle. Tune shows a little of that.
- Steadiness costs speed, and the owner prefers speed. In the two recorded tunings the reading is on average 0.8 cents from the true pitch, which was found by also listening to the sound after each moment.
- A string halfway between two notes used to match neither, and showed an octave too low for 2 s. Overtones may now be up to 55 cents from a note.
- A finger touching a ringing string moves its overtones by different amounts, and a peg moves them all together. That is how a needle tells them apart (`doubts.ts`).
- Below 80 Hz the engine listens over 0.19 s instead of 0.09. On a made-up bass, the reading is 3 to 4 cents behind while the peg turns, and the first low E takes about 0.4 s to appear.
- Handling a guitar before the first pluck can show a low note's name for up to half a second, without a reading. It happened at the start of `guitar-tune-up.wav`.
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
