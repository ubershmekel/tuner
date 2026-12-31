import { Mic } from './audio/mic';
import type { EngineSettings } from './audio/messages';
import { noteName, tuneSettings, withSteadiness, type TrackedPitch } from './engine';
import { Diagnostics } from './ui/diagnostics';
import { PitchGraph, tuningOf } from './ui/pitch-graph';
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
const strings = new StringProgress();
const stringRow = new StringRow($('strings'));
const dialog = $<HTMLDialogElement>('settings');
const micCheck = $<HTMLDetailsElement>('mic-check');

let pitch: TrackedPitch | null = null;
let listening = false;
let lastNonZero = 0;

// Audio time restarts with the mic, so graph time is offset to keep old history in place.
let offset = 0;
let audioTime = 0;
let arrivedAt = 0;
let edge = 0;

function engineSettings(): EngineSettings {
  return { tracker: withSteadiness(tuneSettings, settings.steadiness), a4: settings.a4 };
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
    offset = edge + (edge > 0 ? 0.5 : 0);
    audioTime = 0;
    arrivedAt = lastNonZero = performance.now();
  }
};

mic.onMessage = (m) => {
  diagnostics.add(m);
  if (m.type === 'spectrum') return;
  const now = performance.now();
  if (m.level > -Infinity) lastNonZero = now;
  audioTime = m.time;
  arrivedAt = now;
  pitch = m.pitch;
  if (!pitch) return;
  graph.add({ ...pitch, time: pitch.time + offset });
  strings.update(pitch.note, pitch.cents, pitch.live, pitch.time);
};

$('start').addEventListener('click', () => void mic.start());

let shownNote: number | null = null;

function renderReadout(): void {
  $('readout').classList.toggle('stale', !listening || !pitch?.live);
  if (!pitch) return;
  if (pitch.note !== shownNote) {
    shownNote = pitch.note;
    showNote(pitch.note);
  }
  const tuning = tuningOf(pitch.cents);
  const cents = Math.abs(Math.round(pitch.cents));
  const text = { low: `▼ ${cents} cents too low`, high: `▲ ${cents} cents too high`, good: '✓ In tune' }[tuning];
  if ($('direction').textContent !== text) $('direction').textContent = text;
  const hz = `${pitch.hz.toFixed(1)} Hz`;
  if ($('hz').textContent !== hz) $('hz').textContent = hz;
  $('tune').dataset['tuning'] = tuning;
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
  if (listening) {
    // Readings arrive in small bursts, so run on the clock between them and never step back.
    edge = Math.max(edge, offset + audioTime + Math.max(0, Math.min(0.1, (now - arrivedAt) / 1000)));
  }
  renderReadout();
  zoom.update(pitch?.live ? pitch.cents : null, dt);
  graph.draw($<HTMLCanvasElement>('graph'), edge, zoom.range);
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

// Settings
const a4Input = $<HTMLInputElement>('a4');
const steadiness = $<HTMLInputElement>('steadiness');
const showStrings = $<HTMLInputElement>('show-strings');

function applySettings(): void {
  a4Input.value = String(settings.a4);
  steadiness.value = String(settings.steadiness);
  showStrings.checked = settings.showStrings;
  $('strings').hidden = $('clear-ticks').hidden = !settings.showStrings;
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
