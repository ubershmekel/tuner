# Status and to do

## Done
- Mic test page. The owner compared its pitch with another tuner app and they agreed. It now lives in Settings → Mic check.
- Pitch engine and its tests.
- Tune mode, with Hz and an optional string row.
- Follow mode and the mode picker with captions. Follow labels held notes with name and Hz, and keeps visible held notes in frame across wide pitch jumps.
- Publishing to https://ubershmekel.github.io/tuner/ on every push to `main`.

- Note details: tapping a yellow line in Follow shows that sound's pitch, spread and overtones, with levels in dBFS and relative to the strongest peak.
- Spectrum mode: named peaks, marks at exact multiples, freeze, peak hold, tap a peak, and compare with a saved sound. Save in Spectrum takes the last note, however short, or the picture if it is frozen or holding peaks, and overlays it at once. Note details in Follow can save one too. Saved sounds survive a reload.
- New Tune engine and display. All 53 notes in the three recordings are right, each within 0.22 s. The owner tried it and found it stuck and jumpy, so the part that moves the reading was replaced:
- **Tune follows the peg at once.** The old needle heard the pitch within about 0.05 s, but held the display still for 0.3 to 0.7 s and then jumped.
- **Tune no longer skips the middle of a quick turn.** The owner tried both algorithms and found that the neural one "skips the middle, doesn't move smoothly with the peg". The guard against finger noise, which both share, took a quick peg for a glitch: it froze for 0.2 to 0.3 s and jumped 20 to 40 cents. Now a pitch is believed if all its overtones moved together. Going from one note to the next no longer starts afresh either. The choice of algorithm has left Settings. The neural needle stays for comparison.
- Strings about half a note out of tune now appear. B3 45 cents flat used to show nothing at all.
- **Pitch is judged by one loss**, `npm run score`, over 374 sounds. It replaces the pass/fail pitch tests. A test on GitHub checks that the loss over a sample of made-up sounds has not got clearly worse than `score/baseline.json`.
- Spectrogram mode: overtones over time, freeze, and tap a line for its pitch. Settings chooses whether it pauses in silence. A column takes about 2 ms on the PC, 30 times a second, and only while this mode is open.
- **Tune no longer waits and then jumps.** The finger guard held the needle for up to 0.2 s. It is gone: each overtone now counts by how steady it has been (`trust.ts`), and the needle slows when they are all unsure.
- **The loss counts sticking and jumping**, as the owner asked. See "The loss now".
- Settings → Tune algorithm, folded away at the bottom, offers the rules or the original, whose median and easing have sliders.
- Measure mode removed. Follow has the same note details, and saves sounds for Spectrum.

## Next
1. **Owner to try the new needle on the phone**, with quick clicks of the peg, a hand on the strings, plucking again after a turn, and strings left to fade. Does it still jump?
2. **Lower the loss where it is highest.** See "The loss now". In order:
   - Soft plucks in a noisy room, where a few sounds jump to another note.
   - Quick pegs, where the needle is 2 to 3 cents behind. A hand on the string is made up, and how rough a real hand is, is a guess: **a recording of it would help most**.
   - Strings left to fade, which drift by about 3 cents.
   - Follow on a wide vibrato, which reads up to 15 cents off. Probably the reading flattens the swing, but nobody has checked.
3. **More recordings**, ideally kept aside to check changes rather than tune to: another guitar, a bass or ukulele, soft plucks, fingers landing on strings, and a noisy room. The neural needle needs these most.
4. **Owner to try Follow with a real voice**, and record some singing for `raw-local`: a held note, vibrato, a slide and an octave leap. So far it has only been tested on a synthetic voice (`tests/voice.ts`), the horn video and the guitar recordings.
5. **Owner to try Follow's note details and Spectrum with real horns.** Hold each note steady for a second or more. The horns in the video mostly bend, which smears their overtones.
6. **Owner to try Spectrogram.** Are 12 seconds and 60 dB the right amounts?
7. **Offline install (PWA):** manifest with portrait orientation, icons, service worker. Phones refuse service workers on the self-signed `npm run phone` address, so test on the GitHub Pages site. It is served from `/tuner/`, so mind the paths and scope.

## The loss now
From `npm run score`. Lower is better. It adds up each sound's faults: what each costs is in `score/case.ts`. Since the owner compared settings by hand, it also counts cents jumped (2 each) and seconds stuck (10 each), and turning pegs are a group of their own. So these are not comparable with older numbers.

| | New needle | Before, guard 0.2 s | Before, guard 0 | Original | Raw FFT |
|---|---|---|---|---|---|
| Guitar tuned up and down | 1.32 | **1.09** | 1.42 | 1.89 | 29.74 |
| Real notes | **2.07** | 2.62 | 5.24 | 5.76 | 27.78 |
| Made-up pegs | 2.84 | 6.27 | 2.95 | 18.57 | **2.65** |
| — hand on the string | 3.65 | 20.39 | 5.16 | 26.44 | **3.23** |
| Made-up notes | **2.31** | 2.39 | 3.32 | 5.07 | 9.60 |
| **Loss** | **2.14** | 3.09 | 3.23 | 7.82 | 17.44 |
| Held-out made-up notes | 1.61 | **1.55** | 1.85 | 3.88 | 5.19 |

- The owner tried all but the new needle on their phone. Guard 0 was the best, "but sometimes jumped". The original was consistent, but every pluck pushed the pitch up. The raw FFT was "hot garbage", so Settings no longer offers it. They could not tell a guard of 0.2 s from 0.4.
- The loss cannot tell guard 0 from 0.2, though the owner clearly could. One comparison is too little to fit the costs to.
- Most of the jumps without the guard came as strings fade: one or two overtones stay true while the rest turn to noise, and the median went with the noise.
- The new needle is slightly worse than the guard of 0.2 s on the recorded tunings (0.1 cent more error) and on held-out notes.
- The owner suggested the slide from 400 to 200 Hz. The fastest, 4 s, ends quicker than the needle is allowed to move (`mostSpeed`).
- Follow's loss is higher than before only because jumps now count.

## Open questions for the owner
- Commit the 16 short clips in `raw-local/flac` (2 MB)? Then GitHub could test real guitar sound before publishing, once `score/recordings.ts` reads them. Listen to them for voices first.
- A capture is laid over the live spectrum at the level it was recorded, so a horn blown louder sits higher. Line up their strongest peaks instead?

## Not tested on a real phone
- Follow, Spectrum, Spectrogram and the mode picker.
- Tune's new needle. The one before it was tried on the owner's iPhone.
- Detection time. It was 0.43 ms on the owner's iPhone in the first version. The last one took 4.7 ms on average there, and 8.0 at most. The target is under 8 ms: see Settings → Mic check.
- Calls, app switching, locking the phone, and whether the screen stays awake.
- Android, and Safari itself. The owner's iPhone report came from Chrome on iOS 27.

## Learned from real recordings
Every recording and its notes are listed in `tests/recordings.ts` and `tests/tuning-sessions.ts`. A test fails if one in `raw-local` is missing from the list.

- iPhone reports 48 kHz and echo cancellation off. It does not report noise suppression or auto gain.
- The owner's room has a rumble around 55–60 Hz at about −50 dB. The raw detector reads it as A1 when a string fades, so new notes must stand out from learned noise.
- As E2 and G3 fade, the second partial outlasts the fundamental, so the raw detector jumps up an octave.
- Damping a string smears the last readings by 10 cents or more, so the engine freezes instead.
- A pluck bends the string by 1 to 4 cents, mostly sharp, and takes about half a second to settle. Tune shows a little of that.
- Steadiness costs speed, and the owner prefers speed. In the two recorded tunings the reading is on average 0.8 cents from the true pitch, which was found by also listening to the sound after each moment.
- A string halfway between two notes used to match neither, and showed an octave too low for 2 s. Overtones may now be up to 55 cents from a note.
- A finger touching a ringing string moves its overtones by different amounts, and a peg moves them all together. `doubts.ts` and `trust.ts` use that.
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
