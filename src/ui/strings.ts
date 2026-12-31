import { noteName } from '../engine';

const STANDARD = [40, 45, 50, 55, 59, 64];
const TICK_CENTS = 3;
const TICK_SECONDS = 0.7;

/** Ticks each standard-tuning string once it has been held in tune. */
export class StringProgress {
  readonly ticked = new Set<number>();
  private heldFrom: number | null = null;
  private note = 0;

  update(note: number, cents: number, live: boolean, time: number): void {
    if (!live || note !== this.note || Math.abs(cents) > TICK_CENTS) this.heldFrom = null;
    this.note = note;
    if (!live || !STANDARD.includes(note) || Math.abs(cents) > TICK_CENTS) return;
    this.heldFrom ??= time;
    if (time - this.heldFrom >= TICK_SECONDS) this.ticked.add(note);
  }
}

/** The row of strings. It only reports: the tuner finds the string by itself. */
export class StringRow {
  private items = new Map<number, HTMLLIElement>();

  constructor(list: HTMLElement) {
    for (const midi of STANDARD) {
      const li = document.createElement('li');
      const { name, octave } = noteName(midi);
      li.innerHTML = `<span>${name}</span><small>${octave}</small><i aria-hidden="true">✓</i>`;
      list.append(li);
      this.items.set(midi, li);
    }
  }

  render(ticked: ReadonlySet<number>, current: number | null): void {
    for (const [midi, li] of this.items) {
      const { name, octave } = noteName(midi);
      li.classList.toggle('done', ticked.has(midi));
      li.classList.toggle('current', midi === current);
      const label = `${name}${octave}${ticked.has(midi) ? ', in tune' : ''}`;
      if (li.ariaLabel !== label) li.ariaLabel = label;
    }
  }
}
