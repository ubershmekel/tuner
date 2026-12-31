import { Mic } from './audio/mic';
import type { EngineSettings } from './audio/messages';
import { noteName, withSteadiness, type TrackedPitch } from './engine';
import { Diagnostics } from './ui/diagnostics';
import { modes, ModePicker, type ModeId } from './ui/modes';
import { NoteView } from './ui/note-view';
import { PitchGraph, signed, tuningOf } from './ui/pitch-graph';
import { A4_MAX, A4_MIN, loadSettings, saveSettings } from './ui/settings';
import { StringProgress, StringRow } from './ui/strings';
import { Zoom } from './ui/zoom';

const SILENCE_MS = 3000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const settings = loadSettings();
const mic = new Mic(engineSettings());
const diagnostics = new Diagnostics(mic);
const graph = new PitchGraph();
const zoom = new Zoom();
const noteView = new NoteView();
const strings = new StringProgress();
const stringRow = new StringRow($('strings'));
const dialog = $<HTMLDialogElement>('settings');
const micCheck = $<HTMLDetailsElement>('mic-check');

let pitch: TrackedPitch | null = null;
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
    diagnostics.reset();
    arrivedAt = lastNonZero = performance.now();
  }
};

mic.onMessage = (m) => {
  diagnostics.add(m);
  if (m.type === 'spectrum') return;
  const now = performance.now();
  if (m.level > -Infinity) lastNonZero = now;
  arrivedAt = now;
  pitch = m.pitch;
  if (!pitch) return;
  graph.add(pitch);
  if (settings.mode === 'tune') strings.update(pitch.note, pitch.cents, pitch.live, pitch.time);
};

$('start').addEventListener('click', () => void mic.start());

let shownNote: number | null = null;

function renderReadout(): void {
  $('readout').classList.toggle('stale', !listening || !pitch?.live);
  if (!pitch) {
    if (shownNote === null) setText('direction', modes[settings.mode].prompt);
    return;
  }
  const { note, text, state } = settings.mode === 'follow' ? followReadout(pitch) : tuneReadout(pitch);
  if (note !== shownNote) {
    shownNote = note;
    showNote(note);
  }
  setText('direction', text);
  setText('hz', `${pitch.hz.toFixed(1)} Hz`);
  $('app').dataset['tuning'] = state;
}

function setText(id: string, text: string): void {
  if ($(id).textContent !== text) $(id).textContent = text;
}

function tuneReadout({ note, cents }: TrackedPitch) {
  const state = tuningOf(cents);
  const off = Math.abs(Math.round(cents));
  const text = { low: `▼ ${off} cents too low`, high: `▲ ${off} cents too high`, good: '✓ In tune' }[state];
  return { note, text, state };
}

/** Names the held note and its average, so vibrato does not make them flicker. In between, shows the moving pitch. */
function followReadout({ note, cents }: TrackedPitch) {
  const { holding } = graph.held;
  if (!holding) return { note, text: `${signed(cents)} cents`, state: 'none' };
  return { note: holding.note, text: `Average ${signed((holding.pitch - holding.note) * 100)} cents`, state: 'average' };
}

/** The old note slides out to the left while the new one slides in. */
function showNote(midi: number): void {
  const { name, octave } = noteName(midi);
  const incoming = document.createElement('span');
  incoming.append(name[0]!);
  if (name.length > 1) incoming.append(Object.assign(document.createElement('sup'), { textContent: name.slice(1) }));
  incoming.append(Object.assign(document.createElement('sub'), { textContent: String(octave) }));
  const box = $('note');
  box.querySelectorAll('.leaving').forEach((old) => old.remove());
  for (const old of box.children) {
    old.className = 'leaving';
    old.ariaHidden = 'true';
    old.addEventListener('animationend', () => old.remove(), { once: true });
  }
  box.append(incoming);
}

let lastFrame = performance.now();

function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, now - lastFrame) / 1000);
  lastFrame = now;
  if (listening && pitch?.live) {
    // Readings arrive in small bursts, so run on the clock between them and never step back.
    edge = Math.max(edge, graph.end + Math.max(0, Math.min(0.1, (now - arrivedAt) / 1000)));
  }
  renderReadout();
  const canvas = $<HTMLCanvasElement>('graph');
  if (settings.mode === 'follow') {
    const extent = graph.extent();
    if (extent) noteView.update(extent.low, extent.high, extent.latest, dt);
    graph.drawNotes(canvas, edge, noteView);
  } else {
    zoom.update(pitch?.live ? pitch.cents : null, dt);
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

// Mode and settings
const picker = new ModePicker($('open-modes'), $<HTMLDialogElement>('modes'), (mode: ModeId) => {
  if (mode === 'tune' && settings.mode !== 'tune') graph.startTune();
  settings.mode = mode;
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
