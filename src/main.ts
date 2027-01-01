import { Mic } from './audio/mic';
import type { EngineSettings } from './audio/messages';
import { measureHeldNote, noteName, SoundMeter, withSteadiness, type HeldNote, type Measurement, type Spectrum, type TrackedPitch } from './engine';
import { algorithmOf, algorithms, describeAlgorithm, knobIds, knobs, standardKnobs, type AlgorithmId } from './ui/algorithms';
import { CaptureList, Captures, type Capture } from './ui/captures';
import { Diagnostics } from './ui/diagnostics';
import { modes, ModePicker, type ModeId } from './ui/modes';
import { noteDetails } from './ui/note-details';
import { NoteView } from './ui/note-view';
import { PitchGraph } from './ui/pitch-graph';
import { A4_MAX, A4_MIN, loadSettings, saveSettings } from './ui/settings';
import { SpectrogramView } from './ui/spectrogram-view';
import { SpectrumView } from './ui/spectrum-view';
import { StringProgress, StringRow } from './ui/strings';
import { signed } from './ui/text';
import { Verdict, type Shown } from './ui/verdict';
import { Zoom } from './ui/zoom';

const SILENCE_MS = 3000;
/** Spectrum can still save a held note until something else has sounded for this long, which is about when that counts as held. */
const SINCE_HELD_SECONDS = 0.4;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const settings = loadSettings();
const mic = new Mic(engineSettings());
const diagnostics = new Diagnostics(mic, () => describeAlgorithm(settings.algorithm, settings.knobs));
const graph = new PitchGraph();
const zoom = new Zoom();
const noteView = new NoteView();
const meter = new SoundMeter();
const captures = new Captures();
const spectrumView = new SpectrumView();
const spectrogramView = new SpectrogramView();
const strings = new StringProgress();
const stringRow = new StringRow($('strings'));
const dialog = $<HTMLDialogElement>('settings');
const canvas = $<HTMLCanvasElement>('graph');
const micCheck = $<HTMLDetailsElement>('mic-check');

const verdict = new Verdict();
/** What is on the screen. The letter, verdict, Hz and graph are all drawn from this, in the same frame. */
let pitch: Shown | null = null;
let listening = false;
/** The start button reloads the page, because starting again cannot work. */
let mustReload = false;
let lastNonZero = 0;

let arrivedAt = 0;
/** Graph time at the right edge. */
let edge = 0;

function engineSettings(): EngineSettings {
  const { mode, steadiness } = settings;
  const tracker = mode === 'tune' ? algorithmOf(settings.algorithm).settings(settings.knobs, steadiness) : withSteadiness(modes[mode].tracker, steadiness);
  return { tracker, a4: settings.a4, spectrogram: settings.mode === 'spectrogram' };
}

/** The view of the modes that show overtones, or null in the others. */
function overtoneView(): SpectrumView | SpectrogramView | null {
  return settings.mode === 'spectrum' ? spectrumView : settings.mode === 'spectrogram' ? spectrogramView : null;
}

mic.onStatus = (status) => {
  listening = status.state === 'listening';
  mustReload = status.state === 'stopped' && status.reload;
  const gate = $('gate');
  const start = $<HTMLButtonElement>('start');
  gate.hidden = listening;
  gate.classList.toggle('stopped', status.state === 'stopped');
  start.disabled = status.state === 'starting';
  if (status.state === 'starting') {
    start.textContent = 'Starting…';
    $('gate-text').textContent = 'Allow the microphone if the browser asks.';
  } else if (status.state === 'stopped') {
    start.textContent = mustReload ? 'Reload' : 'Restart';
    $('gate-text').textContent = status.reason;
  } else if (listening) {
    pitch = null;
    graph.held.release();
    meter.restart();
    diagnostics.reset();
    arrivedAt = lastNonZero = performance.now();
  }
};

mic.onMessage = (m) => {
  diagnostics.add(m);
  if (m.type === 'spectrum') {
    meter.addSpectrum(m.time, m.seconds, m.db, m.binHz);
    if (settings.mode === 'spectrum') spectrumView.addSpectrum(m.db, m.binHz, m.time);
    return;
  }
  if (m.type === 'column') {
    if (settings.mode === 'spectrogram') spectrogramView.addColumn(m.levels, m.time, m.sounding);
    return;
  }
  const now = performance.now();
  if (m.level > -Infinity) lastNonZero = now;
  arrivedAt = now;
  pitch = m.pitch && verdict.judge(m.pitch);
  if (!pitch) return;
  graph.add(pitch, settings.a4);
  meter.track(graph.held.holding, graph.audioOffset);
  overtoneView()?.addPitch(pitch);
  if (settings.mode === 'tune') strings.update(pitch.note, pitch.cents, pitch.live && pitch.settled, pitch.time);
};

$('start').addEventListener('click', () => (mustReload ? location.reload() : void mic.start()));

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
  const view = overtoneView();
  const shown = view ? view.pitch : pitch;
  if (!shown) return null;
  const words = { tune: tuneReadout, follow: followReadout, spectrum: spectrumReadout, spectrogram: spectrumReadout }[settings.mode](shown as Shown);
  return { detail: `${shown.hz.toFixed(1)} Hz`, fresh: listening && shown.live && !view?.frozen, ...words };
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
  const hz = graph.referenceOf(holding) * 2 ** ((holding.pitch - 69) / 12);
  return { note: holding.note, text: `Average ${signed((holding.pitch - holding.note) * 100)} cents`, detail: `${hz.toFixed(1)} Hz`, state: 'average' };
}

function spectrumReadout({ note, cents, hz }: TrackedPitch) {
  return { note, text: `${hz.toFixed(1)} Hz`, detail: `${signed(cents)} cents`, state: 'none' };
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

let lastFrame = performance.now();

function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, now - lastFrame) / 1000);
  lastFrame = now;
  if (listening && pitch?.live && pitch.settled) {
    // Readings arrive in small bursts, so run on the clock between them and never step back.
    edge = Math.max(edge, graph.end + Math.max(0, Math.min(0.1, (now - arrivedAt) / 1000)));
  }
  renderReadout();
  const view = overtoneView();
  if (view) {
    saveSound.disabled = !(spectrumView.picture ?? (view.frozen ? frozenSound : lastHeld()));
    view.draw(canvas, settings.a4);
    const [first, second] = view.describe(settings.a4) ?? [view === spectrumView ? 'Tap a peak for details' : 'Tap a line for its pitch', ''];
    const [line1, line2] = $('peak-detail').children;
    if (line1!.textContent !== first) line1!.textContent = first;
    if (line2!.textContent !== second) line2!.textContent = second;
  } else if (settings.mode === 'follow') {
    const extent = graph.extent(edge);
    if (extent) noteView.update(extent.low, extent.high, dt);
    graph.drawNotes(canvas, edge, noteView);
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
  if (capturesDialog.open) captureList.render(settings.a4);
  setText('open-captures', `Saved (${captures.list.length})`);
  renderOverlay();
}

// Spectrum and Spectrogram
const overlay = $<HTMLSelectElement>('overlay');

/** Fills the list of captures to compare with. Called whenever they may have changed, including their names. */
function renderOverlay(): void {
  const { list } = captures;
  const chosen = list.find((c) => c.id === spectrumView.overlay?.id) ?? null;
  spectrumView.overlay = chosen;
  overlay.replaceChildren(
    new Option(chosen ? 'Stop comparing' : 'Compare', ''),
    ...list.map((c) => new Option(c.name, String(c.id), false, c === chosen)),
  );
  overlay.disabled = list.length === 0;
  $('legend').hidden = !chosen;
  if (chosen) $('legend').querySelector('.saved')!.textContent = `${chosen.name}, ${chosen.hz.toFixed(1)} Hz`;
}

function renderSpectrumButtons(): void {
  $('freeze').ariaPressed = String(!!overtoneView()?.frozen);
  $('peak-hold').ariaPressed = String(spectrumView.holding);
}

overlay.addEventListener('change', () => {
  spectrumView.overlay = captures.list.find((c) => String(c.id) === overlay.value) ?? null;
  renderOverlay();
});
$('freeze').addEventListener('click', () => {
  const view = overtoneView();
  view?.setFrozen(!view.frozen);
  const held = lastHeld();
  frozenSound = held && soundOf(held);
  renderSpectrumButtons();
});
$('peak-hold').addEventListener('click', () => {
  spectrumView.setHolding(!spectrumView.holding);
  renderSpectrumButtons();
});
const noteDialog = $<HTMLDialogElement>('note-details');
const saveNote = $<HTMLButtonElement>('save-note');
const saveSound = $<HTMLButtonElement>('save-sound');
const savedNotes = new WeakMap<HeldNote, Capture>();

interface Sound {
  measurement: Measurement;
  spectrum: Spectrum | null;
}
/** The last held note when Freeze was tapped, in case that was after it stopped. */
let frozenSound: Sound | null = null;

function soundOf(held: HeldNote): Sound {
  return { measurement: measureHeldNote(held, graph.referenceOf(held)), spectrum: meter.spectrum(held) };
}

/** The last held note, unless something else has sounded since. Graph time stands still in silence. */
function lastHeld(): HeldNote | null {
  return meter.sound && graph.end - meter.sound.to < SINCE_HELD_SECONDS ? meter.sound : null;
}

/** A still picture is saved as it looks. A live one never stands still, so the average of the note is saved instead. */
function soundToSave(): Sound | null {
  const held = lastHeld();
  return spectrumView.picture ?? (spectrumView.frozen ? frozenSound : held && soundOf(held));
}

/** Saves what is shown, and compares with it at once. */
saveSound.addEventListener('click', () => {
  const sound = soundToSave();
  if (!sound?.spectrum) return;
  spectrumView.overlay = captures.add(sound.measurement, sound.spectrum);
  renderCaptures();
});

function inspectNote(held: HeldNote): void {
  const { measurement, spectrum } = soundOf(held);
  const { name, octave } = noteName(held.note);
  $('note-detail-body').replaceChildren(noteDetails(measurement, spectrum, `${name}${octave}`, (held.pitch - held.note) * 100));
  const previous = savedNotes.get(held);
  const saved = previous && captures.list.includes(previous) ? previous : null;
  saveNote.hidden = !spectrum;
  saveNote.disabled = !!saved;
  saveNote.textContent = saved ? `Saved as ${saved.name}` : 'Save for Spectrum';
  saveNote.onclick = () => {
    if (!spectrum) return;
    const sound = captures.add(measurement, spectrum);
    savedNotes.set(held, sound);
    saveNote.textContent = `Saved as ${sound.name}`;
    saveNote.disabled = true;
    renderCaptures();
  };
  noteDialog.showModal();
}

canvas.addEventListener('click', (e) => {
  overtoneView()?.tap(e.offsetX, e.offsetY);
  if (settings.mode !== 'follow') return;
  const held = graph.noteAt(e.offsetX, e.offsetY);
  if (held) inspectNote(held);
});
$('close-note-details').addEventListener('click', () => noteDialog.close());
$('open-captures').addEventListener('click', () => {
  capturesDialog.showModal();
  renderCaptures();
});
$('close-captures').addEventListener('click', () => capturesDialog.close());
capturesDialog.addEventListener('close', renderOverlay);
renderCaptures();

// Mode and settings
const picker = new ModePicker($('open-modes'), $<HTMLDialogElement>('modes'), (mode: ModeId) => {
  if (mode === 'tune' && settings.mode !== 'tune') graph.startTune();
  if (mode !== settings.mode) for (const view of [spectrumView, spectrogramView]) view.reset();
  settings.mode = mode;
  renderSpectrumButtons();
  renderOverlay();
  applySettings();
});
const a4Input = $<HTMLInputElement>('a4');
const steadiness = $<HTMLInputElement>('steadiness');
const algorithmInputs = (Object.keys(algorithms) as AlgorithmId[]).map((id) => {
  const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'algorithm', value: id });
  input.addEventListener('change', () => {
    settings.algorithm = id;
    applySettings();
  });
  const label = document.createElement('label');
  label.append(input, algorithms[id].name);
  $('algorithm').querySelector('.choices')!.append(label);
  return input;
});
const knobRows = knobIds.map((id) => {
  const { name, hint, max, step } = knobs[id];
  const row = document.createElement('div');
  const input = Object.assign(document.createElement('input'), { id: `knob-${id}`, type: 'range', min: '0', max: String(max), step: String(step) });
  const value = document.createElement('output');
  const label = Object.assign(document.createElement('label'), { htmlFor: input.id });
  label.append(name, value);
  row.append(label, input, Object.assign(document.createElement('p'), { className: 'hint', textContent: hint }));
  input.addEventListener('input', () => {
    settings.knobs = { ...settings.knobs, [id]: input.valueAsNumber };
    applySettings();
  });
  $('knobs').append(row);
  return { id, row, input, value };
});
$('reset-knobs').addEventListener('click', () => {
  settings.knobs = standardKnobs;
  applySettings();
});
const showStrings = $<HTMLInputElement>('show-strings');
const pauseInSilence = $<HTMLInputElement>('pause-in-silence');

function applySettings(): void {
  picker.show(settings.mode);
  $('graph').ariaLabel = modes[settings.mode].graphLabel;
  a4Input.value = String(settings.a4);
  steadiness.value = String(settings.steadiness);
  for (const input of algorithmInputs) input.checked = input.value === settings.algorithm;
  setText('algorithm-hint', algorithms[settings.algorithm].hint);
  const used = algorithmOf(settings.algorithm).knobs;
  for (const { id, row, input, value } of knobRows) {
    row.hidden = !used.includes(id);
    input.value = String(settings.knobs[id]);
    value.textContent = `${settings.knobs[id].toFixed(2)} s`;
  }
  $('reset-knobs').hidden = used.every((id) => settings.knobs[id] === knobs[id].standard);
  showStrings.checked = settings.showStrings;
  pauseInSilence.checked = spectrogramView.pauseInSilence = settings.pauseInSilence;
  $('strings').hidden = !settings.showStrings || settings.mode !== 'tune';
  $('app').dataset['mode'] = settings.mode;
  $('spectrum-controls').hidden = !overtoneView();
  $('held-note-hint').hidden = settings.mode !== 'follow';
  $('clear-ticks').hidden = !settings.showStrings;
  mic.configure(engineSettings());
  saveSettings(settings);
}

function setA4(hz: number): void {
  if (Number.isFinite(hz) && hz > 0) {
    const a4 = Math.round(Math.min(A4_MAX, Math.max(A4_MIN, hz)) * 10) / 10;
    if (a4 !== settings.a4) graph.held.release();
    settings.a4 = a4;
  }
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
pauseInSilence.addEventListener('change', () => {
  settings.pauseInSilence = pauseInSilence.checked;
  applySettings();
});
$('clear-ticks').addEventListener('click', () => strings.ticked.clear());
applySettings();
