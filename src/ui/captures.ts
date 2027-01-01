import { nearestNote, type Measurement, type Spectrum } from '../engine';
import { element, noteDetails } from './note-details';

export interface Capture extends Measurement {
  id: number;
  name: string;
  spectrum: Spectrum & { db: number[] };
}

const KEY = 'tuner-captures';
const CONFIRM_MS = 3000;

/** The saved captures, newest first. They survive a reload. */
export class Captures {
  readonly list: Capture[] = load();
  /** False once the browser has refused to store them. */
  stored = true;

  /** Adding the same sound again gives the capture that is already there. */
  add(measurement: Measurement, spectrum: Spectrum): Capture {
    // A tenth of a dB is plenty, and keeps each capture to about 20 kB.
    const db = Array.from(spectrum.db, (v) => Math.round(v * 10) / 10);
    const same = this.list.find((c) =>
      c.hz === measurement.hz && c.seconds === measurement.seconds && c.spectrum.db.length === db.length && c.spectrum.db.every((v, k) => v === db[k]));
    if (same) return same;
    const id = Math.max(0, ...this.list.map((c) => c.id)) + 1;
    const capture = { ...measurement, id, name: `Sound ${id}`, spectrum: { db, binHz: spectrum.binHz } };
    this.list.unshift(capture);
    this.save();
    return capture;
  }

  remove(id: number): void {
    const at = this.list.findIndex((c) => c.id === id);
    if (at >= 0) this.list.splice(at, 1);
    this.save();
  }

  rename(id: number, name: string): void {
    const capture = this.list.find((c) => c.id === id);
    if (capture && name.trim()) capture.name = name.trim();
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
      this.stored = true;
    } catch {
      this.stored = false;
    }
  }
}

function load(): Capture[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isCapture) : [];
  } catch {
    return [];
  }
}

export function isCapture(value: unknown): value is Capture {
  const c = value as Capture | null;
  const numbers = [c?.id, c?.hz, c?.spreadCents, c?.seconds, c?.spectrum?.binHz];
  return numbers.every(Number.isFinite) && typeof c?.name === 'string' && Array.isArray(c.spectrum.db) && c.spectrum.db.every(Number.isFinite);
}

/** The list of captures, for comparing them and tidying up. */
export class CaptureList {
  constructor(
    private readonly box: HTMLElement,
    private readonly captures: Captures,
    private readonly onChange: () => void,
  ) {}

  render(a4: number): void {
    const { list, stored } = this.captures;
    const items: HTMLElement[] = list.map((c) => this.item(c, a4));
    if (list.length === 0) items.push(element('p', 'hint', 'Play a note in Spectrum and tap Save, or tap a yellow line in Follow.'));
    if (!stored) items.unshift(element('p', 'hint', 'This browser could not save the sounds after the page closes.'));
    this.box.replaceChildren(...items);
  }

  private item(c: Capture, a4: number): HTMLElement {
    const name = Object.assign(document.createElement('input'), { value: c.name, maxLength: 40, ariaLabel: 'Name' });
    name.addEventListener('change', () => {
      // Leaves the list as it is: redrawing it would swallow the tap that ended the edit.
      this.captures.rename(c.id, name.value);
      name.value = c.name;
    });
    const top = element('div', 'title');
    top.append(name, this.deleteButton(c));

    const { name: note, octave, cents } = nearestNote(c.hz, a4);
    const item = element('article', '');
    item.append(top, noteDetails(c, c.spectrum, `${note}${octave}`, cents));
    return item;
  }

  /** Asks for a second tap, because there is no undo. */
  private deleteButton(c: Capture): HTMLButtonElement {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary', textContent: 'Delete' });
    button.ariaLabel = `Delete ${c.name}`;
    let asked = false;
    button.addEventListener('click', () => {
      if (asked) {
        this.captures.remove(c.id);
        this.onChange();
        return;
      }
      asked = true;
      button.textContent = button.ariaLabel = 'Tap to confirm';
      setTimeout(() => {
        asked = false;
        button.textContent = 'Delete';
        button.ariaLabel = `Delete ${c.name}`;
      }, CONFIRM_MS);
    });
    return button;
  }
}
