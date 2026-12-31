import { Mic } from './audio/mic';
import type { EngineSettings } from './audio/messages';
import { noteName, SoundMeter, withSteadiness, type HeldNote, type TrackedPitch } from './engine';
import { CaptureList, Captures } from './ui/captures';
import { Diagnostics } from './ui/diagnostics';
import { modes, ModePicker, type ModeId } from './ui/modes';
import { NoteView } from './ui/note-view';
import { PitchGraph } from './ui/pitch-graph';
import { A4_MAX, A4_MIN, loadSettings, saveSettings } from './ui/settings';
import { SpectrumView } from './ui/spectrum-view';
import { StringProgress, StringRow } from './ui/strings';
import { signed } from './ui/text';
import { Verdict, type Shown } from './ui/verdict';
import { Zoom } from './ui/zoom';

const SILENCE_MS = 3000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const settings = loadSettings();
const mic = new Mic(engineSettings());
const diagnostics = new Diagnostics(mic);
const graph = new PitchGraph();
const zoom = new Zoom();
const noteView = new NoteView();
/** Measure looks closer than Follow, to show how steady a held sound is. */
const measureView = new NoteView(1, 0.6);
let meter = new SoundMeter();
const captures = new Captures();
const spectrumView = new SpectrumView();
const strings = new StringProgress();
const stringRow = new StringRow($('strings'));
const dialog = $<HTMLDialogElement>('settings');
const micCheck = $<HTMLDetailsElement>('mic-check');

const verdict = new Verdict();
/** What is on the screen. The letter, verdict, Hz and graph are all drawn from this, in the same frame. */
let pitch: Shown | null = null;
let listening = false;
let lastNonZero = 0;

let arrivedAt = 0;
/** Graph time at the right edge. */
let edge = 0;

function engineSettings(): EngineSettings {
  return { tracker: withSteadiness(modes[settings.mode].tracker, settings.steadiness), a4: settings.a4 };
}

mic.onStatus = (status) => {
  listening = status.state === 'listening';
  const gate = $('gate');
  const start = $<HTMLButtonElement>('start');
  gate.hidden = listening;
  gate.classList.toggle('stopped', status.state === 'stopped');
  start.disabled = status.state === 'starting';
  if (status.state === 'starting') {
    start.textContent = 'Starting…';
    $('gate-text').textContent = 'Allow the microphone if the browser asks.';
  } else if (status.state === 'stopped') {
    start.textContent = 'Restart';
    $('gate-text').textContent = status.reason;
  } else if (listening) {
    pitch = null;
    meter.restart();
    diagnostics.reset();
    arrivedAt = lastNonZero = performance.now();
  }
};

mic.onMessage = (m) => {
  diagnostics.add(m);
  if (m.type === 'spectrum') {
    if (settings.mode === 'measure') meter.addSpectrum(m.time, m.seconds, m.db, m.binHz);
    if (settings.mode === 'spectrum') spectrumView.addSpectrum(m.db, m.binHz, m.time);
    return;
  }
  const now = performance.now();
  if (m.level > -Infinity) lastNonZero = now;
  arrivedAt = now;
  pitch = m.pitch && verdict.judge(m.pitch);
  if (!pitch) return;
  graph.add(pitch);
  if (settings.mode === 'spectrum') spectrumView.addPitch(pitch);
  if (settings.mode === 'measure' && pitch.heard) meter.addPitch(pitch.heard.time, hzOf(pitch.heard.pitch));
  if (settings.mode === 'tune') strings.update(pitch.note, pitch.cents, pitch.live && pitch.settled, pitch.time);
};

$('start').addEventListener('click', () => void mic.start());

const hzOf = (midi: number) => settings.a4 * 2 ** ((midi - 69) / 12);
const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / settings.a4);

let shownNote: number | null = null;

function renderReadout(): void {
  const readout = readoutNow();
  $('readout').classList.toggle('stale', !readout?.fresh);
  if (!readout) {
    if (shownNote === null) setText('direction', modes[settings.mode].prompt);
    return;
  }
  const { note, text, detail, state } = readout;
  if (note !== shownNote) {
    shownNote = note;
    showNote(note);
  }
  setText('direction', text);
  setText('hz', detail);
  $('app').dataset['tuning'] = state;
}

interface ReadoutText {
  note: number;
  text: string;
  detail: string;
  state: string;
  /** False dims it, because it is only being held. */
  fresh: boolean;
}

function readoutNow(): ReadoutText | null {
  const measured = settings.mode === 'measure' ? measureReadout() : null;
  if (measured) return measured;
  const shown = settings.mode === 'spectrum' ? spectrumView.pitch : pitch;
  if (!shown) return null;
  const words = { tune: tuneReadout, follow: followReadout, measure: movingReadout, spectrum: movingReadout }[settings.mode](shown as Shown);
  return { detail: `${shown.hz.toFixed(1)} Hz`, fresh: listening && shown.live && !spectrumView.frozen, ...words };
}

function setText(id: string, text: string): void {
  if ($(id).textContent !== text) $(id).textContent = text;
}

function tuneReadout({ note, cents, tuning }: Shown): Partial<ReadoutText> & Pick<ReadoutText, 'note' | 'text' | 'state'> {
  if (!tuning) return { note, text: 'Listening…', detail: '', state: 'none' };
  const off = Math.abs(Math.round(cents));
  const text = { low: `▼ ${off} cents too low`, high: `▲ ${off} cents too high`, good: '✓ In tune' }[tuning];
  return { note, text, state: tuning };
}

/** Names the held note and its average, so vibrato does not make them flicker. In between, shows the moving pitch. */
function followReadout({ note, cents }: TrackedPitch) {
  const { holding } = graph.held;
  if (!holding) return { note, text: `${signed(cents)} cents`, state: 'none' };
  return { note: holding.note, text: `Average ${signed((holding.pitch - holding.note) * 100)} cents`, state: 'average' };
}

/** Spectrum, and Measure while the pitch is still moving. */
function movingReadout({ note, cents, hz }: TrackedPitch) {
  return { note, text: `${hz.toFixed(1)} Hz`, detail: `${signed(cents)} cents`, state: 'none' };
}

/** The held sound's average. It stays, undimmed, after the sound ends, because it is the result. */
function measureReadout(): ReadoutText | null {
  const { measurement } = meter;
  if (!measurement || (listening && pitch?.live && !meter.holding)) return null;
  const midi = midiOf(measurement.hz);
  // A little slack, so an average midway between two notes does not flicker.
  const note = shownNote !== null && Math.abs(midi - shownNote) < 0.55 ? shownNote : Math.round(midi);
  const { hz, spreadCents, seconds } = measurement;
  return {
    note,
    text: `Average ${hz.toFixed(2)} Hz`,
    detail: `${signed((midi - note) * 100, 1)} cents, varies ±${spreadCents.toFixed(1)}, ${seconds.toFixed(1)} s`,
    state: 'average',
    fresh: true,
  };
}

/** Swaps the letter at once. A crossfade would show two notes, one of which does not match the Hz below. */
function showNote(midi: number): void {
  const { name, octave } = noteName(midi);
  const letter = document.createElement('span');
  letter.append(name[0]!);
  if (name.length > 1) letter.append(Object.assign(document.createElement('sup'), { textContent: name.slice(1) }));
  letter.append(Object.assign(document.createElement('sub'), { textContent: String(octave) }));
  $('note').replaceChildren(letter);
}

const hzLabel = (held: HeldNote) => `${hzOf(held.pitch).toFixed(1)} Hz`;

/** The sound that was captured last, and what it was saved as. */
let captured: { sound: object | null; name: string } | null = null;

/** Names the pitch it will save, because that may be an earlier sound than the one just heard. */
function renderCapture(): void {
  const done = captured !== null && captured.sound === meter.sound;
  const { measurement } = meter;
  $<HTMLButtonElement>('capture').disabled = done || !measurement;
  setText('capture', done ? `Saved as ${captured!.name}` : measurement ? `Capture ${measurement.hz.toFixed(2)} Hz` : 'Capture');
}

let lastFrame = performance.now();

function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, now - lastFrame) / 1000);
  lastFrame = now;
  if (listening && pitch?.live && pitch.settled) {
    // Readings arrive in small bursts, so run on the clock between them and never step back.
    edge = Math.max(edge, graph.end + Math.max(0, Math.min(0.1, (now - arrivedAt) / 1000)));
  }
  renderReadout();
  const canvas = $<HTMLCanvasElement>('graph');
  if (settings.mode === 'spectrum') {
    spectrumView.draw(canvas, settings.a4);
    const [first, second] = spectrumView.describe(settings.a4) ?? ['Tap a peak for details', ''];
    const [line1, line2] = $('peak-detail').children;
    if (line1!.textContent !== first) line1!.textContent = first;
    if (line2!.textContent !== second) line2!.textContent = second;
  } else if (settings.mode !== 'tune') {
    const measuring = settings.mode === 'measure';
    const view = measuring ? measureView : noteView;
    const extent = graph.extent();
    if (extent) view.update(extent.low, extent.high, extent.latest, dt);
    graph.drawNotes(canvas, edge, view, measuring ? hzLabel : undefined);
    if (measuring) renderCapture();
  } else {
    zoom.update(pitch?.live && pitch.settled ? pitch.cents : null, dt);
    graph.draw(canvas, edge, zoom.range);
  }
  stringRow.render(strings.ticked, pitch?.live ? pitch.note : null);
  if (dialog.open && micCheck.open) diagnostics.draw(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

setInterval(() => {
  if (dialog.open) diagnostics.renderText();
  if (listening && performance.now() - lastNonZero > SILENCE_MS) {
    mic.stop('The microphone is sending pure silence. It may be muted, or in use by another app.');
  }
}, 500);

// Captures
const capturesDialog = $<HTMLDialogElement>('captures');
const captureList = new CaptureList($('capture-list'), captures, renderCaptures);

function renderCaptures(): void {
  captureList.render(settings.a4);
  setText('open-captures', `Saved (${captures.list.length})`);
  renderOverlay();
}

// Spectrum
const overlay = $<HTMLSelectElement>('overlay');

/** Fills the list of captures to compare with. Called whenever they may have changed, including their names. */
function renderOverlay(): void {
  const { list } = captures;
  const chosen = list.find((c) => c.id === spectrumView.overlay?.id) ?? null;
  spectrumView.overlay = chosen;
  overlay.replaceChildren(
    new Option(chosen ? 'Stop comparing' : list.length > 0 ? 'Compare' : 'No captures', ''),
    ...list.map((c) => new Option(c.name, String(c.id), false, c === chosen)),
  );
  overlay.disabled = list.length === 0;
  $('legend').hidden = !chosen;
  if (chosen) $('legend').querySelector('.saved')!.textContent = `${chosen.name}, ${chosen.hz.toFixed(1)} Hz`;
}

function renderSpectrumButtons(): void {
  $('freeze').ariaPressed = String(spectrumView.frozen);
  $('peak-hold').ariaPressed = String(spectrumView.holding);
}

overlay.addEventListener('change', () => {
  spectrumView.overlay = captures.list.find((c) => String(c.id) === overlay.value) ?? null;
  renderOverlay();
});
$('freeze').addEventListener('click', () => {
  spectrumView.setFrozen(!spectrumView.frozen);
  renderSpectrumButtons();
});
$('peak-hold').addEventListener('click', () => {
  spectrumView.setHolding(!spectrumView.holding);
  renderSpectrumButtons();
});
$('graph').addEventListener('click', (e) => settings.mode === 'spectrum' && spectrumView.tap(e.offsetX));

$('capture').addEventListener('click', () => {
  const { measurement, sound } = meter;
  const spectrum = meter.spectrum();
  if (!measurement || !spectrum) return;
  captured = { sound, name: captures.add(measurement, spectrum).name };
  renderCaptures();
});
$('open-captures').addEventListener('click', () => {
  renderCaptures();
  capturesDialog.showModal();
});
$('close-captures').addEventListener('click', () => capturesDialog.close());
renderCaptures();

// Mode and settings
const picker = new ModePicker($('open-modes'), $<HTMLDialogElement>('modes'), (mode: ModeId) => {
  if (mode === 'tune' && settings.mode !== 'tune') graph.startTune();
  if (mode === 'measure' && settings.mode !== 'measure') meter = new SoundMeter();
  if (mode !== settings.mode) spectrumView.reset();
  settings.mode = mode;
  renderSpectrumButtons();
  renderOverlay();
  applySettings();
});
const a4Input = $<HTMLInputElement>('a4');
const steadiness = $<HTMLInputElement>('steadiness');
const showStrings = $<HTMLInputElement>('show-strings');

function applySettings(): void {
  picker.show(settings.mode);
  $('graph').ariaLabel = modes[settings.mode].graphLabel;
  a4Input.value = String(settings.a4);
  steadiness.value = String(settings.steadiness);
  showStrings.checked = settings.showStrings;
  $('strings').hidden = !settings.showStrings || settings.mode !== 'tune';
  $('app').dataset['mode'] = settings.mode;
  $('spectrum-controls').hidden = settings.mode !== 'spectrum';
  $('measure-controls').hidden = settings.mode !== 'measure';
  $('clear-ticks').hidden = !settings.showStrings;
  mic.configure(engineSettings());
  saveSettings(settings);
}

function setA4(hz: number): void {
  if (Number.isFinite(hz) && hz > 0) settings.a4 = Math.round(Math.min(A4_MAX, Math.max(A4_MIN, hz)) * 10) / 10;
  applySettings();
}

$('open-settings').addEventListener('click', () => {
  diagnostics.renderText();
  dialog.showModal();
});
$('close-settings').addEventListener('click', () => dialog.close());
$('a4-down').addEventListener('click', () => setA4(settings.a4 - 1));
$('a4-up').addEventListener('click', () => setA4(settings.a4 + 1));
a4Input.addEventListener('change', () => setA4(a4Input.valueAsNumber));
steadiness.addEventListener('input', () => {
  settings.steadiness = steadiness.valueAsNumber;
  applySettings();
});
showStrings.addEventListener('change', () => {
  settings.showStrings = showStrings.checked;
  applySettings();
});
$('clear-ticks').addEventListener('click', () => strings.ticked.clear());
applySettings();
