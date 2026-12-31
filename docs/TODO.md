# Status and to do

## Done
- Mic test page. The owner compared its pitch with another tuner app and they agreed. It now lives in Settings → Mic check.
- Pitch engine and its tests.
- Tune mode, with Hz and an optional string row.
- Publishing to https://ubershmekel.github.io/tuner/ on every push to `main`.

## Next
1. **Owner to confirm Tune on the phone**, especially that E2 and E4 now hold as they fade, and that plucking the same string again no longer nudges the reading.
2. **Follow** mode, plus the mode picker with captions. The picker was left out until there were two modes. `tuneSettings` in `src/engine/tracker.ts` is the only preset so far.
   - Check voice and vibrato. Three limits in `src/engine/engine.ts` were tuned on plucked strings only and may be wrong for a voice: `STEP_CENTS`, `DAMPED_DB` and `FADED_DB`.
   - `PitchGraph` draws cents from the locked note. Follow needs a scale that scrolls across notes.
3. **Measure** mode. `raw-local/horns-test-video.MOV` has not been opened yet. Judging by its name, it may be useful for testing.
4. **Spectrum** mode. `drawSpectrum` in `src/ui/canvas.ts` is a plain starting point: no peak labels, harmonic marks, freeze, peak hold or overlay.
5. **Offline install (PWA):** manifest with portrait orientation, icons, service worker. Phones refuse service workers on the self-signed `npm run phone` address, so test on the GitHub Pages site. It is served from `/tuner/`, so mind the paths and scope.

## Open questions for the owner
- Commit the 16 short clips in `raw-local/flac` (2 MB)? Then GitHub would test real guitar sound before publishing. Listen to them for voices first. To add them: `git add -f raw-local/flac`.
- A pitch sitting at 2 cents off flickers between green and blue or red on the graph. It follows the exact ±2 rule. Add a little slack?

## Not tested on a real phone
- Detection time since the sustain stage was added. It was 0.43 ms on the owner's iPhone before. On the PC it is now 0.7–1.1 ms.
- Calls, app switching, locking the phone, and whether the screen stays awake.
- Android, and Safari itself. The owner's iPhone report came from Chrome on iOS 27.

## Learned from real recordings
Every recording and what it checks is listed in `tests/clips.ts`. A test fails if one in `raw-local` is missing from the list.

- iPhone reports 48 kHz and echo cancellation off. It does not report noise suppression or auto gain.
- The owner's room has a rumble around 55–60 Hz at about −50 dB. The raw detector reads it as A1 when a string fades, so new notes must stand out from learned noise.
- As E2 and G3 fade, the second partial outlasts the fundamental, so the raw detector jumps up an octave.
- Damping a string smears the last readings by 10 cents or more, so the engine freezes instead.
- A pluck bends the string by 1 to 4 cents, mostly sharp, and takes about half a second to settle. `pluckCents` and `settleSeconds` in `tuneSettings` make Tune doubt small shifts for that long when the same note is plucked again. On `guitar-5plucks.wav` the average nudge fell from 1.25 to 0.19 cents. The cost: a 3 cent retune between plucks takes about 0.5 s to show. The first pluck of a new string still shows its bend.
- Touching a ringing string can bend its pitch about +8 cents just before it stops. That is real, not an error.
- `raw-local/guitar-notes-long.wav` was made from the `.mp4` beside it: `ffmpeg -i guitar-notes-long.mp4 -ac 1 -c:a pcm_s16le guitar-notes-long.wav`. `guitar-5plucks.wav` was made the same way.
