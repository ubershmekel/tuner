import { glide } from '../config';
import { median } from '../stats';
import { Doubts } from './doubts';
import { limit } from './limit';
import type { Hearing, Needle } from './needle';

/** Weights by [output][input]. */
interface Layer {
  weights: number[][];
  biases: number[];
}

/** As lab/train_neural.py writes them. */
export interface NeuralWeights {
  layers: Layer[];
  /** If it has a memory: how much of each cell to replace, and with what. */
  gate?: Layer;
  fill?: Layer;
}

const HISTORY = 8;
const OVERTONES = 5;

interface Heard {
  time: number;
  cents: number;
  scatter: number;
  level: number;
}

const clip = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

/**
 * A tiny neural network decides how the needle moves: which of the latest readings to believe, how far ahead of them
 * the pitch is, and how quickly to go there. lab/train_neural.py trains it, and must compute the same inputs.
 */
export class NeuralNeedle implements Needle {
  value: number | null = null;
  settled = false;
  private recent: Heard[] = [];
  private lastTime = 0;
  /** Since the note began. */
  private memory: number[];
  private readonly doubts = new Doubts();

  constructor(private readonly net: NeuralWeights) {
    this.memory = this.blank();
  }

  centre: number | null = null;

  begin(): void {
    this.interrupt();
    this.value = this.centre = null;
    this.settled = false;
    this.memory = this.blank();
  }

  private blank(): number[] {
    return (this.net.gate?.biases ?? []).map(() => 0);
  }

  shift(by: number): void {
    if (this.value !== null) this.value += by;
    if (this.centre !== null) this.centre += by;
    this.recent = this.recent.map((r) => ({ ...r, cents: r.cents + by }));
    this.doubts.shift(by);
  }

  interrupt(): void {
    this.recent = [];
    this.doubts.reset();
  }

  hear(hearing: Hearing): void {
    const now = hearing.combine(hearing.heard);
    this.move(hearing, now);
    this.centre = this.doubts.together || this.value === null ? now : this.value;
  }

  private move({ time, heard, flatten, level, sinceAttack, soft, slowness }: Hearing, now: number): void {
    const dt = Math.min(0.1, time - this.lastTime);
    this.lastTime = time;
    const flat = flatten(heard);
    if (this.doubts.judge(time, now, flat.map((o) => o.cents), level, glide.doubtSeconds) !== 'believe') return;
    const scatter = median(flat.map((o) => Math.abs(o.cents - now)));
    this.recent.unshift({ time, cents: now, scatter, level });
    if (this.recent.length > HISTORY) this.recent.pop();
    if (this.value === null) {
      if (this.recent.length < 3) return;
      this.value = median(this.recent.map((r) => r.cents));
      this.settled = true;
    }
    const at = (i: number): Heard => this.recent[Math.min(i, this.recent.length - 1)]!;
    const loudest = Math.max(...flat.map((o) => o.db));
    const inputs = [
      ...Array.from({ length: HISTORY - 1 }, (_, i) => clip((at(i + 1).cents - now) / 5, 5)),
      ...[0, 1, 2].map((i) => clip(at(i).scatter / 3, 5)),
      clip((time - at(4).time) * 10, 5),
      clip((level - at(3).level) / 3, 5),
      clip((level - at(7).level) / 3, 5),
      Math.exp(-sinceAttack / 0.15),
      Math.exp(-sinceAttack / 0.5),
      soft ? 1 : 0,
      this.recent.length / HISTORY,
      clip((this.value - now) / 10, 5),
      Math.tanh(this.value - now),
    ];
    for (let n = 1; n <= OVERTONES; n++) {
      const o = flat.find((f) => f.n === n);
      inputs.push(o ? clip((o.cents - now) / 5, 5) : 0, o ? 1 + clip((o.db - loudest) / 35, 1) : 0);
    }
    const out = this.run(inputs);
    const beliefs = out.slice(2, 2 + HISTORY).map(Math.exp);
    const total = beliefs.reduce((a, b) => a + b, 0);
    const believed = beliefs.reduce((sum, b, i) => sum + (b / total) * at(i).cents, 0);
    const goal = believed + 4 * Math.tanh(out[1]!);
    const quickness = 1 / (1 + Math.exp(-out[0]!));
    this.value += limit((1 - (1 - quickness) ** (1 / slowness)) * (goal - this.value), dt);
  }

  private run(inputs: number[]): number[] {
    const { layers, gate, fill } = this.net;
    let values = inputs;
    if (gate && fill) {
      const all = [...inputs, ...this.memory];
      const replace = apply(gate, all).map((v) => 1 / (1 + Math.exp(-v)));
      const fresh = apply(fill, all).map(Math.tanh);
      this.memory = this.memory.map((old, i) => old + replace[i]! * (fresh[i]! - old));
      values = [...inputs, ...this.memory];
    }
    for (const layer of layers.slice(0, -1)) values = apply(layer, values).map(Math.tanh);
    return apply(layers.at(-1)!, values);
  }
}

const apply = ({ weights, biases }: Layer, values: number[]): number[] =>
  weights.map((row, i) => row.reduce((sum, w, j) => sum + w * values[j]!, biases[i]!));
