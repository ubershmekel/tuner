# Needle lab

Tune has several *needles*: ways to turn what is heard into what is displayed. They share everything else, such as naming the note and measuring its overtones. They are in [src/engine/needles](../src/engine/needles). The app uses the one named in `tuneSettings`, in [config.ts](../src/engine/config.ts).

| Needle | What it does |
|---|---|
| `stepping` | The old one. Waits for a lasting change, then jumps. The owner found it unusable. Kept to compare with |
| `gliding` | The one the app uses. Always moves, quickly when far away and gently when close. Looks back over 0.17 s |
| `remembering` | A tiny neural network that remembers the whole note. Trained on made-up strings and the recordings. Good on ordinary pegs, but loses the pitch in fast slides. The owner tried it on a guitar and did not like it, so the app does not use it |

[docs/TODO.md](../docs/TODO.md) has the results.

Two algorithms have no needle, and Settings offers them too: `original`, the first version of Tune, and `fft`, a plain FFT with no smoothing. `npm run score -- gliding original fft` compares them. Settings has sliders for their times. To score what somebody likes, add the times: `gliding:0.05` is the finger guard, and `original:0.2:0.08` the median and easing.

`npm run score -- all` plays every recording and made-up instrument through each needle and algorithm. That is the score that counts. The tools here are quicker, for working on a needle. They need the recordings in `raw-local`.

```sh
npm run lab -- traces       # once, and after changing how notes are named or measured
npm run lab -- compare      # every needle on the traces, in seconds; add files of neural weights to try them
npm run lab -- fit 1 40     # search for gliding's constants: a seed, seconds, and a recording to leave out
python lab/train_neural.py new-weights.json 330 --memory   # needs numpy and torch
```

## Before believing a better score

- **Leave a recording out** of fitting or training, and look at the score on that one.
- **Look at it move.** Left free, the search made `gliding` freeze for small changes and then jump, which is what the owner complained about. It scored well because a frozen needle holds still. That is why the constants have limits in `fit-gliding.ts`.
