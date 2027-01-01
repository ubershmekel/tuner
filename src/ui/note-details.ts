import {
  BENDING_CENTS, findPeaks, fundamentalPeak, strongest, strongestOvertones, type Measurement, type Peak, type Spectrum,
} from '../engine';
import { signed } from './text';

const OVERTONES = 6;

/** The pitch and spectrum of one held sound, in either the graph or the saved list. */
export function noteDetails(measurement: Measurement, spectrum: Spectrum | null, note: string, cents: number): HTMLElement {
  const { hz, spreadCents, seconds } = measurement;
  const details = element('div', 'note-details');
  details.append(
    element('strong', '', `${note} · ${hz.toFixed(2)} Hz`),
    element('p', '', `${signed(cents, 1)} cents, ${seconds > 0 ? `varies ±${spreadCents.toFixed(1)} cents over ${seconds.toFixed(1)} s` : 'saved as shown'}`),
  );
  if (!spectrum) {
    details.append(element('p', 'hint', 'No spectrum is available for this note yet.'));
    return details;
  }

  const peaks = findPeaks(spectrum.db, spectrum.binHz);
  const [top] = strongest(peaks, 1);
  const fundamental = fundamentalPeak(peaks, hz);
  const overtones = strongestOvertones(peaks, hz, OVERTONES);
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const title of ['Component', 'Pitch', 'dBFS', 'Relative']) {
    head.append(Object.assign(element('th', '', title), { scope: 'col' }));
  }
  const body = table.createTBody();
  const add = (label: string, peak: Peak | null, relative?: number) => {
    const row = body.insertRow();
    const name = Object.assign(element('th', '', label), { scope: 'row' });
    if (peak && peak.hz === top?.hz) name.append(element('small', '', 'Strongest'));
    row.append(name);
    const values = peak
      ? [`${peak.hz.toFixed(1)} Hz`, `${signed(peak.db, 1)}`, `${signed(relative ?? peak.db - top!.db, 1)} dB`]
      : ['Not detected', '—', '—'];
    for (const value of values) row.insertCell().textContent = value;
  };
  add('Fundamental', fundamental);
  for (const o of overtones) add(`×${o.ratio.toFixed(3)}`, o, o.relativeDb);
  if (top && top !== fundamental && !overtones.some((o) => o.hz === top.hz)) add('Other peak', top);

  details.append(
    element('p', 'hint', 'Relative levels use the strongest detected peak as 0 dB. dBFS is the recorded level, where 0 is full scale.'),
    table,
  );
  if (overtones.length === 0) details.append(element('p', 'hint', 'No overtones stood out.'));
  if (spreadCents > BENDING_CENTS) details.append(element('p', 'hint', 'The pitch moved a lot, so the overtones are rough.'));
  return details;
}

export const element = (tag: string, className: string, textContent = ''): HTMLElement =>
  Object.assign(document.createElement(tag), { className, textContent });
