import { followSettings, spectrumSettings, tuneSettings, type EngineModeSettings } from '../engine';

export type ModeId = 'tune' | 'follow' | 'spectrum' | 'spectrogram';

export interface Mode {
  name: string;
  caption: string;
  tracker: EngineModeSettings;
  /** Shown before the first note. */
  prompt: string;
  graphLabel: string;
}

export const modes: Record<ModeId, Mode> = {
  tune: {
    name: 'Tune',
    caption: 'Get to a note',
    tracker: tuneSettings,
    prompt: 'Play a note',
    graphLabel: 'Pitch over time. Above the centre line is too high, below is too low.',
  },
  follow: {
    name: 'Follow',
    caption: 'Watch the pitch move',
    tracker: followSettings,
    prompt: 'Sing or play',
    graphLabel: 'Pitch over time. Tap a yellow line for details about that held note.',
  },
  spectrum: {
    name: 'Spectrum',
    caption: 'See the overtones',
    tracker: spectrumSettings,
    prompt: 'Play a note',
    graphLabel: 'Live spectrum, 50 Hz to 8 kHz, with the strongest peaks named. Tap a peak for details.',
  },
  spectrogram: {
    name: 'Spectrogram',
    caption: 'Watch the overtones move',
    tracker: spectrumSettings,
    prompt: 'Sing or play',
    graphLabel: 'Spectrum over time, 50 Hz to 8 kHz, newest at the right. Brighter is louder. Tap a line for its pitch.',
  },
};

/** The button that names the current mode, and the list it opens. */
export class ModePicker {
  private readonly items = new Map<ModeId, HTMLButtonElement>();

  constructor(
    private readonly button: HTMLElement,
    private readonly dialog: HTMLDialogElement,
    onPick: (id: ModeId) => void,
  ) {
    for (const [id, mode] of Object.entries(modes) as [ModeId, Mode][]) {
      const item = document.createElement('button');
      item.type = 'button';
      item.dataset['mode'] = id;
      item.append(
        Object.assign(document.createElement('strong'), { textContent: mode.name }),
        Object.assign(document.createElement('span'), { textContent: mode.caption }),
      );
      item.addEventListener('click', () => {
        dialog.close();
        onPick(id);
      });
      dialog.append(item);
      this.items.set(id, item);
    }
    button.addEventListener('click', () => dialog.showModal());
    // The dialog has no padding, so a tap that lands on the dialog itself is on the backdrop.
    dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  }

  show(id: ModeId): void {
    this.button.querySelector('span')!.textContent = modes[id].name;
    for (const [key, item] of this.items) {
      if (key === id) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    }
    if (this.dialog.open) this.dialog.close();
  }
}
