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
- **Tune follows the peg at once.** The old needle heard the pitch within about 0.05 s, but held the display still for 0.3 to 0.7 s and then jumped.
- **Tune no longer skips the middle of a quick turn.** The owner tried both algorithms and found that the neural one "skips the middle, doesn't move smoothly with the peg". The guard against finger noise, which both share, took a quick peg for a glitch: it froze for 0.2 to 0.3 s and jumped 20 to 40 cents. Now a pitch is believed if all its overtones moved together. Going from one note to the next no longer starts afresh either. The choice of algorithm has left Settings. The neural needle stays for comparison.
- Strings about half a note out of tune now appear. B3 45 cents flat used to show nothing at all.
- **Pitch is judged by one loss**, `npm run score`, over 374 sounds. It replaces the pass/fail pitch tests. A test on GitHub checks that the loss over a sample of made-up sounds has not got clearly worse than `score/baseline.json`.
- Spectrogram mode: overtones over time, freeze, and tap a line for its pitch. Settings chooses whether it pauses in silence. A column takes about 2 ms on the PC, 30 times a second, and only while this mode is open.
- **Settings → Tune algorithm** offers three to compare: the rules (`gliding`), the original first version, and a raw FFT with no smoothing. Sliders change their times. See "Original and raw FFT".
- Measure mode removed. Follow has the same note details, and saves sounds for Spectrum.

## Next
1. **Owner to compare the three algorithms on the phone**, and say which feels best, with quick clicks of the peg and wide turns. Then keep one, or soften the rules. Mic check's report names the algorithm and times in use. `nearSeconds` in [config.ts](../src/engine/config.ts) trades steadiness for speed.
2. **Make the loss feel what the owner feels.** They want sticking and then jumping, time stuck, and average error to count for more. After they have tried the sliders, so that their choice can check the new loss:
   - Jumping after standing still is not counted at all, except as cents skipped in quick pegs.
   - Quick pegs with a hand on the string are one of 14 made-up families, which is 2% of the loss. Halving their loss moves the total by less than 0.1.
3. **Lower the loss where it is highest.** See "The loss now". In order:
   - A hand resting on the string while the peg turns. The needle stands still for up to half a second, because the overtones no longer agree. The sound is made up, and how rough a real hand is, is a guess: **a recording of it would help most**.
   - Soft plucks in a noisy room, where the reading wobbles.
   - Strings left to fade, which drift by about 3 cents.
   - Follow on a wide vibrato, which reads up to 15 cents off. Probably the reading flattens the swing, but nobody has checked.
4. **More recordings**, ideally kept aside to check changes rather than tune to: another guitar, a bass or ukulele, soft plucks, fingers landing on strings, and a noisy room. The neural needle needs these most.
5. **Owner to try Follow with a real voice**, and record some singing for `raw-local`: a held note, vibrato, a slide and an octave leap. So far it has only been tested on a synthetic voice (`tests/voice.ts`), the horn video and the guitar recordings.
6. **Owner to try Follow's note details and Spectrum with real horns.** Hold each note steady for a second or more. The horns in the video mostly bend, which smears their overtones.
7. **Owner to try Spectrogram.** Are 12 seconds and 60 dB the right amounts?
8. **Offline install (PWA):** manifest with portrait orientation, icons, service worker. Phones refuse service workers on the self-signed `npm run phone` address, so test on the GitHub Pages site. It is served from `/tuner/`, so mind the paths and scope.

## The loss now
From `npm run score -- all`. Lower is better. "Made up" is synthesised, so its true pitch is known.

| | `stepping`, the oldest | `gliding` as published before | `gliding` now | `remembering`, neural, now |
|---|---|---|---|---|
| Guitar tuned up and down | 3.61 | 1.08 | 1.05 | **0.88** |
| Real notes, held and fading | **1.97** | 2.39 | 2.20 | 2.27 |
| Made up | 9.55 | 7.19 | **2.38** | 3.68 |
| — quick pegs | 30.04 | 13.98 | 2.33 | **1.54** |
| — sliding from 400 to 200 Hz | 50.00 | 40.00 | **8.86** | 26.51 |
| **Loss** | 5.04 | 3.56 | **1.88** | 2.28 |
| Held-out made-up sounds | 1.78 | 1.51 | 1.45 | **1.36** |

- The owner suggested the slide from 400 to 200 Hz. It was the first sound to show what they felt.
- The neural needle gains as much from the repaired guard as `gliding` does, and is better on ordinary pegs. It still loses the pitch in fast slides. It was also trained on these guitar and piano recordings, so its scores there are not a fair win.
- The fastest slide, 4 s, ends quicker than the needle is allowed to move (`mostSpeed`), so a pure tone at that speed is lost for a moment.

### Original and raw FFT
The owner suspects the original was better: the reading sometimes sticks at, say, −5 cents and then jumps to +5.

| | Rules | Original | Raw FFT |
|---|---|---|---|
| Guitar tuned up and down | **1.05** | 1.70 | 29.54 |
| Real notes | **2.20** | 4.67 | 14.53 |
| Made up | **2.39** | 8.88 | 4.46 |
| **Loss** | **1.88** | 5.08 | 16.17 |
| Held-out | **1.45** | 4.35 | 4.56 |

- The sticking is real in one case. With a made-up hand on the string and a quick peg, the rules stood still and then jumped 28 times in 12 sounds, and the original 3 times. Most of it is the finger guard in `doubts.ts`, which ignores scattered overtones for up to 0.2 s, and then the needle catches up at 360 cents a second.
- What the sliders do, in the same 12 sounds and in the whole score:

| | Jumps | Average cents off | Loss, all sounds |
|---|---|---|---|
| Rules, guard 0.2 s, as designed | 28 | 5.1 | **1.88** |
| Rules, guard 0.05 s | 28 | 4.6 | not scored |
| Rules, guard 0 | 8 | 2.9 | 2.45 |
| Original, median 0.1 s and easing 0.08 s, as designed | 3 | 5.2 | 5.08 |
| Original, median 0.2 s and easing 0.08 s | 6 | 7.0 | not scored |
| Original, both 0.04 s | 2 | 2.6 | 4.88 |
| Original, both 0 | 0 | 1.4 | 6.12 |

- Without the guard, real notes get worse (3.83 against 2.20), mostly as strings fade or are touched. So the guard is worth keeping, but it should let a turning peg through.
- In the two recorded tunings no algorithm stuck and jumped while a string rang. The rules jumped 7 times just after a new pluck, and the original 2, because it eases to the new pitch.
- There the original is about as close to the true pitch: 0.65 cents off against 0.79 tuning up, 0.71 against 0.69 tuning down. But that truth comes from the same detector as the original, which favours it.
- The original loses wide quick turns, and much of the piano. The raw FFT is the best at quick pegs, and never named a wrong note while a string rang in the tunings, but flickers between names as strings are stopped and plucked.

## Open questions for the owner
- Commit the 16 short clips in `raw-local/flac` (2 MB)? Then GitHub could test real guitar sound before publishing, once `score/recordings.ts` reads them. Listen to them for voices first.
- A capture is laid over the live spectrum at the level it was recorded, so a horn blown louder sits higher. Line up their strongest peaks instead?

## Not tested on a real phone
- Follow, Spectrum, Spectrogram and the mode picker.
- Tune's repaired needle, the original and the raw FFT.
- Detection time. It was 0.43 ms on the owner's iPhone in the first version. On the PC, Tune now takes about 2.3 ms, up from 0.7–1.1. The target is under 8 ms on the phone: see Settings → Mic check.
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
