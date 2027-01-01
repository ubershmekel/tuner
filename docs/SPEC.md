# Spec

The owner's original request, lightly condensed, with later decisions marked **Update**.

A fast, ad-free tuner in the browser for iPhone, Android and desktop. Main use: tuning a guitar. Also: seeing what pitch I'm singing, and measuring the pitch and overtones of a 3D-printed horn.

It replaces an app whose readout jumps on every pluck and whose wide green zone hides whether you're slightly flat or sharp. The two things that matter most are a steady reading and an obvious "too low" or "too high".

## Stack
- TypeScript, Vite, Canvas 2D, no UI framework. Vitest.
- AudioWorklet captures samples. Detection runs in a Web Worker.
- Installable PWA that works offline. No ads, accounts, analytics or network calls. Audio never leaves the device.
- The pitch engine is a separate module with no DOM or Web Audio dependencies: samples and sample rate in; frequency, confidence and level out. It may later be ported to Rust, or the app wrapped with Capacitor.

## Audio
- Request the mic from a tap, with echoCancellation, noiseSuppression and autoGainControl false. Don't use `exact`, and don't assume the browser obeyed.
- Use the AudioContext's real sample rate. Never hard-code it.
- Handle denied permission, interruptions and returning from the background with clear messages and a one-tap restart.
- Keep the screen awake while listening, where supported.

## Pitch engine
- FFT-accelerated YIN or McLeod with sub-sample interpolation. At least 60–1500 Hz, about 60 readings per second.
- Attack: detect each pluck and smooth the previous reading for about 100 ms, or at least show the pluck visually.
- **Update:** plucking the same string again must not nudge the reading, because that makes tuning harder.
- Smoothing: median over about 100 ms, reset when the note changes so it never lags across strings.
- Note lock: a new note or octave must persist briefly before the display switches. Watch for octave errors as a string fades. Or animate one leaving as the other comes in.
- Fade: when confidence or level drops, freeze the last good reading and dim it. Avoid chasing noise.
- These values are configurable per mode, plus one user-facing "Steadiness" slider.
- **Update:** keep detecting a fading note for as long as possible while ignoring the noise.

- **Update:** in Tune, **feedback must be immediate**. Every nudge of a peg shows at once, and keeps moving in the direction the peg is turned until it reaches the note. The owner found the version that held still and then jumped unusable. In order: the right note (A0 to C8), follows the peg, steady when nobody touches it, sounds right to the owner, and honest (no verdict until there is one). Being steady must never mean being stuck. Improvement is measured by `npm run score`, in which real tunings, real notes, made-up pegs and made-up notes each count for a quarter. Average error, jumping and time stuck all count.
- **Update:** `guitar-tune-up.wav` and `guitar-tune-down.wav` are what a tuning sounds like: each string is plucked again and again and nudged almost only one way.
- **Update:** there is room for several algorithms, including small neural networks, so they can be compared on the same sounds. See [lab/README.md](../lab/README.md). The owner tried the neural one on a real guitar and did not like it, so Settings no longer offers it.
- **Update:** the owner compared the algorithms on their phone. Sticking and then jumping is worse than a little wobble, so the needle may never wait. The original algorithm stays as an option, with sliders for its median and easing, and the raw FFT does not. These choices belong folded away at the bottom of Settings.
- **Update:** notes are named by their overtones, and stretched overtones are corrected, in every mode. Only Tune smooths its reading this much. Piano bass about 8 cents flat and treble slightly sharp are normal, and are not corrected.
- **Update:** a finger touching a string is not a pluck, and a stopped string keeps its last reading, dimmed.

## Modes
Named after the goal, not the instrument. Show the caption in the mode picker.

| Mode | Caption | Behaviour |
|---|---|---|
| Tune | Get to a note | Follows the peg at once, ignores plucks and noise. Locks to the nearest note |
| Follow | Watch the pitch move | Light smoothing so vibrato and slides survive. Scrolls across notes. Shows the average of each held note |
| Spectrum | See the overtones | Live spectrum, described below |
| Spectrogram | Watch the overtones move | Spectrum over time, described below |

Tune and Follow share one graph and differ in how it reacts.

- **Update:** there was a fourth mode, Measure. The owner had it removed, because it did not make sense beside Follow, which gives the same note details.

- **Update:** the row of guitar strings, each ticked once held within ±3 cents, is a setting. Off by default, and remembered.
- **Update:** the main page must be clean and simple. Diagnostics and performance metrics belong in Settings.

## Pitch graph
- Time runs left to right, newest at the right. Pitch is vertical, so above the centre line always means too high.
- In Tune, the target is a bold centre line. Fill the gap between it and the pitch line: blue when low, red when high.
- Keep the colour strong until within ±2 cents, then turn green. Never rely on colour alone; position must tell the same story.
- Zoom in smoothly as the pitch nears the target, so the last 5 cents fill much of the screen. Add hysteresis so the zoom doesn't flicker, and show the scale.
- The note name is readable from arm's length. Whole cents in Tune; Hz and decimals in note details.
- **Update:** Tune shows Hz too.
- **Update:** the letter, verdict, Hz and graph all show the same value in the same frame, with no crossfade. They are neutral while a note settles. Green starts within ±2 cents and ends past ±3.
- **Update:** the graph scrolls slowly, and pauses while no note is sounding.
- **Update:** in Follow, each labeled yellow line shows the note name and Hz. Tap the line to inspect that sound's mean pitch, duration, spread, fundamental and overtones. The view fits held notes and sustained traces across the visible time window, even across a wide pitch jump.
- **Update:** note details give both recorded levels in dBFS and relative levels. The strongest detected peak is 0 dB relative to itself. Note details can also save a sound for comparison in Spectrum.

## Spectrum mode
- Logarithmic frequency axis, about 50 Hz to 8 kHz, level in dB. Longer FFT window than the pitch detector (around 16384 samples).
- Label the strongest peaks with Hz, note and cents.
- Mark where exact multiples of the detected fundamental would fall, to show how far real overtones stray. Find peaks independently; don't assume they are harmonic.
- Freeze, peak hold, tap a peak for details, and overlay a saved sound to compare two horns.
- **Update:** Spectrum has its own Save button, so a comparison can start there and not only from Follow. While live it saves the average of the last held note, as Follow does, even just after the note stops. While frozen or holding peaks it saves the curve on screen. The saved sound is overlaid at once.
- **Update:** every tap of Save must save, however short the note was. A note too short or sliding to count as held is saved as it was at the last moment it sounded. Save is off only until the first note.
- Say in the UI that levels are relative, because the mic and browser affect them.

## Spectrogram mode
**Update:** the owner asked for a spectrogram mode. Except where marked, these details were chosen while building it, and the owner has not confirmed them:
- Time runs left to right over 12 seconds, newest at the right, like the pitch graph. Frequency is vertical, logarithmic, 50 Hz to 8 kHz. Brighter is louder, in one hue.
- **Update:** whether it pauses in silence or always scrolls is a setting, decided by the owner. It pauses by default. Any sound clearly louder than the room moves it, not only notes. A dotted line marks each pause.
- Brightness covers 60 dB, down from the loudest sound on screen.
- Freeze, and tap a line for its rough pitch. Exact pitches belong in Spectrum and Follow.

## Layout
- Phone in portrait first. Landscape and desktop must also work.
- Set portrait in the manifest, but iPhone browsers may ignore it. Rotating must never restart audio or lose history. Don't fake a lock by counter-rotating the page.
- Dark theme, A4 reference adjustable (default 440 Hz), settings remembered.

## Test targets
- **Update:** pitch is judged by one loss over many sounds, real and made up, not by pass or fail. `npm run score` gives it, and lower is better. What each fault costs is in `score/case.ts`: a second of a wrong note is as bad as 10 cents of needless movement. Following a peg counts as much as holding still.
- Yes-or-no tests are for things that are yes or no, such as the display and saved captures.
- Detection under 8 ms per reading on a mid-range phone, with the timing shown in a debug panel.

## Not in version 1
Reference tone playback, chord detection, accounts, app store builds.

## Order of work
Mic test page, engine and tests, Tune, Follow, Spectrum. Check each in a real browser at phone size.
