import { followSettings, type EngineModeSettings } from '../src/engine';
import { voice as sing, VOICE_RATE } from '../tests/voice';
import type { Case, Sound, Span } from './case';

/**
 * Made-up instruments, whose true pitch is known. Every sound is random but repeatable: its number is its seed.
 * They are no substitute for recordings, but they cover far more pitches, levels, rooms and mistunings.
 */
const PER_FAMILY = 24;
const LEAD = 0.3;
/** Seconds from the middle of the sound that Follow listens to until it is shown. */
const LAG = 0.05;

type Rand = () => number;
function random(seed: number): Rand {
  let s = seed >>> 0;
  // mulberry32
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r: Rand, a: number, b: number) => a + (b - a) * r();
const whole = (r: Rand, a: number, b: number) => Math.floor(between(r, a, b + 1));
const db = (level: number) => 10 ** (level / 20);
const pick = <T>(r: Rand, list: readonly T[]) => list[Math.floor(r() * list.length)]!;
const normal = (r: Rand) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

interface Voice {
  amps: number[];
  /** B in f = n f0 √(1 + B n²). */
  stretch: number;
  /** Decay per second of the fundamental, and how much faster each overtone goes. */
  decay: number;
  damping: number;
}

/** A plucked string, brighter or duller, plucked at a random place along it. */
function plucked(r: Rand, midi: number): Voice {
  const at = between(r, 0.08, 0.45);
  const slope = between(r, 0.8, 2);
  const amps = Array.from({ length: 14 }, (_, i) => (Math.abs(Math.sin((i + 1) * Math.PI * at)) + 0.02) / (i + 1) ** slope);
  return { amps, stretch: 1e-5 * 10 ** between(r, 0, 1), decay: between(r, 0.4, 1.2) * 2 ** ((midi - 50) / 24), damping: between(r, 0.05, 0.3) };
}

/** A struck piano string. The lowest have almost no fundamental, and the highest are very stiff. */
function struck(r: Rand, midi: number): Voice {
  const slope = between(r, 0.5, 1.5);
  const bass = Math.max(0, (45 - midi) / 24);
  const amps = Array.from({ length: 14 }, (_, i) => db(-30 * bass * Math.max(0, 1 - i / 3) + between(r, -5, 5)) / (i + 1) ** slope);
  return { amps, stretch: 2e-4 * 2 ** (Math.max(0, midi - 48) / 10) * between(r, 0.6, 1.5), decay: between(r, 0.4, 0.9) * 2 ** ((midi - 50) / 24), damping: between(r, 0.05, 0.2) };
}

interface Hit {
  at: number;
  to: number;
  midi: number;
  voice: Voice;
  level: number;
  /** Cents from the note at each moment. */
  cents: (t: number) => number;
  /** Cents sharp at the moment of the pluck, and how long that lasts. */
  bend: number;
  bendSeconds: number;
  /** Cents of random wander from moment to moment. */
  jitter: number;
}

interface Room {
  hiss: number;
  /** Low noise, and mains hum. */
  rumble: number;
  hum: number;
}

const quietRoom = (r: Rand): Room => ({ hiss: between(r, -75, -60), rumble: between(r, -75, -60), hum: -120 });
const loudRoom = (r: Rand): Room => ({ hiss: between(r, -58, -46), rumble: between(r, -52, -38), hum: between(r, -65, -48) });

/** The hits are summed, each stopped in about 30 ms when its time is up. */
function render(r: Rand, rate: number, seconds: number, hits: Hit[], room: Room): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  let low = 0;
  const humHz = pick(r, [50, 60]);
  for (let i = 0; i < out.length; i++) {
    low += (normal(r) - low) * 0.008;
    out[i] = db(room.hiss) * normal(r) + db(room.rumble) * 15 * low + db(room.hum) * Math.sin((2 * Math.PI * humHz * i) / rate);
  }
  for (const hit of hits) {
    const { amps, stretch, decay, damping } = hit.voice;
    const base = 440 * 2 ** ((hit.midi - 69) / 12);
    const parts = amps
      .map((amp, i) => ({ amp, ratio: (i + 1) * Math.sqrt((1 + stretch * (i + 1) ** 2) / (1 + stretch)), phase: 2 * Math.PI * r(), decay: decay * (1 + damping * i) }))
      .filter((p) => p.ratio * base < Math.min(12000, rate * 0.45));
    const norm = db(hit.level) / Math.sqrt(parts.reduce((s, p) => s + p.amp ** 2, 0));
    let turn = 0;
    let jitter = 0;
    const start = Math.round(hit.at * rate);
    const end = Math.min(out.length, Math.round((hit.to + 0.15) * rate));
    for (let i = start; i < end; i++) {
      const s = (i - start) / rate;
      if ((i - start) % 735 === 0) jitter = hit.jitter * normal(r);
      const cents = hit.cents(i / rate) + hit.bend * Math.exp(-s / hit.bendSeconds) + jitter;
      turn += (2 * Math.PI * base * 2 ** (cents / 1200)) / rate;
      let wave = 0;
      for (const p of parts) wave += p.amp * Math.exp(-p.decay * s) * Math.sin(p.ratio * turn + p.phase);
      out[i]! += norm * Math.min(1, s / 0.003) * Math.exp(-30 * Math.max(0, i / rate - hit.to)) * wave;
    }
  }
  return out;
}

const spanOf = (h: Hit, turning = false): Span => ({ from: h.at, to: h.to, midi: h.midi, cents: h.cents, turning });
const RATES = [44100, 48000] as const;

/** The same string `times` times, tuned by `tuning` at each pluck. */
function repeats(r: Rand, midi: number, voice: Voice, times: number, level: number, tuning: (k: number) => number): Hit[] {
  let at = LEAD;
  return Array.from({ length: times }, (_, k) => {
    const from = at;
    at += between(r, 0.8, 1.6);
    const cents = tuning(k);
    return { at: from, to: at, midi, voice, level: level + between(r, -4, 4), cents: () => cents, bend: between(r, -0.5, 5), bendSeconds: between(r, 0.05, 0.2), jitter: between(r, 0, 0.3) };
  });
}

/** A mistuning that is usually small, and never so large that the note could be called its neighbour. */
const mistuned = (r: Rand) => Math.max(-40, Math.min(40, 14 * normal(r)));

function finish(r: Rand, hits: Hit[], room: Room, turning = false): Sound {
  const rate = pick(r, RATES);
  return { samples: render(r, rate, hits.at(-1)!.to, hits, room), rate, spans: hits.map((h) => spanOf(h, turning)), silent: [[0, LEAD]] };
}

const families: Record<string, (r: Rand) => Sound> = {
  'plucked strings': (r) => {
    const midi = whole(r, 28, 79);
    const off = mistuned(r);
    return finish(r, repeats(r, midi, plucked(r, midi), 3, between(r, -32, -12), () => off), quietRoom(r));
  },
  'piano keys': (r) => {
    const midi = whole(r, 21, 108);
    const off = mistuned(r);
    return finish(r, repeats(r, midi, struck(r, midi), 2, between(r, -32, -12), () => off), quietRoom(r));
  },
  'no fundamental': (r) => {
    const midi = whole(r, 21, 72);
    const off = mistuned(r);
    const voice = plucked(r, midi);
    voice.amps[0] = 0;
    return finish(r, repeats(r, midi, voice, 2, between(r, -30, -12), () => off), quietRoom(r));
  },
  'soft, in a noisy room': (r) => {
    const midi = whole(r, 28, 79);
    const off = mistuned(r);
    return finish(r, repeats(r, midi, plucked(r, midi), 3, between(r, -34, -22), () => off), loudRoom(r));
  },
  'one string after another': (r) => {
    let at = LEAD;
    const hits = Array.from({ length: 4 }, (): Hit => {
      const midi = whole(r, 33, 76);
      const from = at;
      at += between(r, 0.7, 1.4);
      const off = mistuned(r);
      return { at: from, to: at, midi, voice: plucked(r, midi), level: between(r, -26, -12), cents: () => off, bend: between(r, 0, 5), bendSeconds: between(r, 0.05, 0.2), jitter: 0.2 };
    });
    // Two of the same in a row would be one string played twice, which has its own family.
    for (const [i, h] of hits.entries()) if (h.midi === hits[i - 1]?.midi) h.midi += 5;
    return finish(r, hits, quietRoom(r));
  },
  'peg turned while ringing': (r) => {
    const midi = whole(r, 33, 76);
    const off = mistuned(r) / 2;
    const by = pick(r, [-1, 1]) * 2 * 20 ** r();
    const [start, over] = [LEAD + between(r, 1, 1.6), 0.1 * 20 ** r()];
    const cents = (t: number) => off + by * Math.min(1, Math.max(0, (t - start) / over));
    return finish(r, [{ at: LEAD, to: start + over + 2, midi, voice: { ...plucked(r, midi), decay: 0.5 }, level: between(r, -22, -12), cents, bend: between(r, 0, 4), bendSeconds: 0.1, jitter: between(r, 0.1, 0.6) }], quietRoom(r), true);
  },
  'peg turned between plucks': (r) => {
    const midi = whole(r, 33, 76);
    const off = mistuned(r) / 2;
    const by = pick(r, [-1, 1]) * 2 * 15 ** r();
    return finish(r, repeats(r, midi, plucked(r, midi), 4, between(r, -24, -12), (k) => off + (k >= 2 ? by : 0)), quietRoom(r));
  },
  'half a note out': (r) => {
    const midi = whole(r, 28, 76);
    const off = pick(r, [-1, 1]) * between(r, 30, 50);
    return finish(r, repeats(r, midi, plucked(r, midi), 2, between(r, -28, -12), () => off), quietRoom(r));
  },
  'left to fade': (r) => {
    const midi = whole(r, 33, 76);
    const off = mistuned(r);
    const [hit] = repeats(r, midi, plucked(r, midi), 1, between(r, -24, -14), () => off);
    return finish(r, [{ ...hit!, to: LEAD + 6 }], quietRoom(r));
  },
  'nobody playing': (r) => {
    const rate = pick(r, RATES);
    return { samples: render(r, rate, 3, [], r() < 0.5 ? quietRoom(r) : { ...loudRoom(r), hum: -120 }), rate, spans: [], silent: [[0, 3]] };
  },
};

/** These show the pitch as it moves, so only the note and the distance from the true pitch count. */
const otherModes: Record<string, [EngineModeSettings, (r: Rand) => Sound]> = {
  'Follow: singing': [followSettings, (r) => {
    const from = whole(r, 43, 74);
    const to = from + pick(r, [0, 0, 2, -3, 5, 7, -12]);
    const slide = between(r, 0.05, 0.6);
    const off = between(r, -0.35, 0.35);
    const { samples, pitchAt } = sing(3.5, (t) => from + off + (to - from) * Math.min(1, Math.max(0, (t - 1.5) / slide)), {
      rate: between(r, 4.5, 6.5), depth: between(r, 0, 60), tremoloDb: between(r, 0, 4), breath: 0.001 * 6 ** r(),
    });
    const span = (a: number, b: number, midi: number): Span => ({ from: a, to: b, midi, cents: (t) => (pitchAt(t) - midi) * 100, turning: true });
    return { samples, rate: VOICE_RATE, lag: LAG, spans: from === to ? [span(0.05, 3.5, from)] : [span(0.05, 1.5, from), span(1.5 + slide, 3.5, to)] };
  }],
  'Follow: plucked strings': [followSettings, (r) => still(families['plucked strings']!(r))],
  'Follow: piano keys': [followSettings, (r) => still(families['piano keys']!(r))],
};
const still = (sound: Sound): Sound => ({ ...sound, lag: LAG, spans: sound.spans.map((s) => ({ ...s, turning: true })) });

const all = [
  ...Object.entries(families).map(([family, make]) => ({ family, make, settings: undefined })),
  ...Object.entries(otherModes).map(([family, [settings, make]]) => ({ family, make, settings })),
];

export const synthetic: Case[] = all.flatMap(({ family, make, settings }, f) =>
  Array.from({ length: PER_FAMILY }, (_, i) => ({
    id: `${family} ${i}`,
    family,
    group: settings ? ('Follow' as const) : (/^peg turned/.test(family) ? 'made-up pegs' as const : 'made-up notes' as const),
    heldOut: i % 2 === 1,
    seconds: 4,
    settings,
    make: () => make(random(1000 * (f + 1) + i)),
  })),
);
