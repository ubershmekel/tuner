// Drives the page in the installed Chrome at phone size, with a WAV file as the microphone.
// Usage: node scripts/browser-check.mjs <url> <screenshot folder> [wav] [wav for Follow, Measure and Spectrum]
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const [url, shots, wav = 'raw-local/guitar-fixture.wav', followWav = 'raw-local/horns-test-video.wav'] = process.argv.slice(2);
if (!url || !shots) throw new Error('Usage: browser-check.mjs <url> <screenshot folder> [wav] [wav for Follow]');
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ignoreHTTPSErrors: true };
const text = (page, id) => page.locator(`#${id}`).innerText();

async function open(name, args, options = {}) {
  const browser = await chromium.launch({ channel: 'chrome', args });
  const context = await browser.newContext({ ...phone, ...options });
  const page = await context.newPage();
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`${name} console: ${m.text()}`));
  page.on('pageerror', (e) => console.log(`${name} PAGE ERROR: ${e}`));
  page.on('request', (r) => new URL(r.url()).origin !== new URL(url).origin && !/^(data|blob):/.test(r.url()) && console.log(`${name} OUTSIDE REQUEST: ${r.url()}`));
  await page.goto(url);
  return { browser, page };
}

/** Watches every painted frame for a letter that does not match the Hz, or two letters at once. Assumes A4 is 440 Hz. */
async function watchFrames(page) {
  await page.evaluate(() => {
    const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
    const seen = (window.frames_ = { count: 0, settling: 0, wrong: [], changes: [] });
    const text = (id) => document.getElementById(id).textContent;
    const look = () => {
      requestAnimationFrame(look);
      const note = text('note');
      if (!note) return;
      seen.count++;
      const [, name, octave] = /^(.*?)(-?\d)$/.exec(note) ?? [];
      const hz = parseFloat(text('hz'));
      if (seen.changes.at(-1) !== note) seen.changes.push(note);
      if (document.getElementById('note').children.length !== 1) seen.wrong.push(`two letters: ${note}`);
      if (!hz) return void seen.settling++;
      const cents = 100 * (69 + 12 * Math.log2(hz / 440) - (names.indexOf(name) + 12 * (Number(octave) + 1)));
      const said = /(\d+) cents too (low|high)/.exec(text('direction'));
      const rounding = 0.05 * (1731 / hz); // the Hz are shown to one decimal, which is coarse for low notes
      const agrees = said ? Math.abs(cents - said[1] * (said[2] === 'low' ? -1 : 1)) < 1 + rounding : Math.abs(cents) < 3.5 + rounding;
      if (Math.abs(cents) > 70 || !agrees) seen.wrong.push(`${note} ${hz} Hz ${text('direction')}`);
    };
    look();
  });
  return async () => {
    const { count, settling, wrong, changes } = await page.evaluate(() => window.frames_);
    console.log(`frames: ${count}, of which ${settling} still settling. Notes: ${changes.join(' ')}`);
    console.log(`frames whose letter, verdict and Hz disagree: ${wrong.length} ${[...new Set(wrong)].slice(0, 5).join('; ')}`);
  };
}

async function listen() {
  const { browser, page } = await open('listen', [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(wav)}`,
  ]);
  await page.screenshot({ path: `${shots}/idle.png` });
  const report = await watchFrames(page);
  console.log('strings hidden by default:', await page.locator('#strings').isHidden());
  await page.tap('#start');
  const line = async () => `${(await text(page, 'note')).replace(/\s/g, '')} ${await text(page, 'direction')} ${await text(page, 'hz')}`;
  const wanted = { low: /too low/, high: /too high/, good: /In tune/ };
  for (let i = 1; i <= 66; i++) {
    await page.waitForTimeout(500);
    const now = await line();
    if (i % 2 === 0) console.log(`listen ${i / 2}s: ${now}`);
    for (const [name, pattern] of Object.entries(wanted)) {
      if (i > 5 && pattern.test(now)) {
        await page.screenshot({ path: `${shots}/${name}.png` });
        delete wanted[name];
      }
    }
    if (i === 16) {
      await page.tap('#open-settings');
      await page.check('#show-strings');
      await page.tap('#close-settings');
    }
    if (i === 24) {
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${shots}/landscape.png` });
      console.log('still listening after rotating:', await page.locator('#gate').isHidden());
      await page.setViewportSize({ width: 390, height: 844 });
    }
  }
  await page.screenshot({ path: `${shots}/end.png` });
  await report();
  console.log('ticked:', (await page.locator('#strings .done').allInnerTexts()).join(' ').replace(/\s+/g, ' '));
  await page.tap('#open-settings');
  await page.tap('#a4-up');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${shots}/settings.png` });
  await page.tap('#mic-check summary');
  await page.waitForTimeout(600);
  await page.locator('#mic-check').screenshot({ path: `${shots}/mic-check.png` });
  await page.tap('#copy');
  console.log(await page.locator('#report').inputValue());
  await page.reload();
  console.log('strings still shown after reload:', await page.locator('#strings').isVisible());
  console.log('A4 after reload:', await page.locator('#a4').inputValue());
  await browser.close();
}

async function follow() {
  const { browser, page } = await open('follow', [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(followWav)}`,
  ]);
  await page.tap('#open-modes');
  await page.screenshot({ path: `${shots}/modes.png` });
  await page.tap('#modes [data-mode=follow]');
  await page.waitForTimeout(200);
  console.log('follow prompt:', await text(page, 'direction'));
  await page.tap('#start');
  for (let i = 1; i <= 23; i++) {
    await page.waitForTimeout(1000);
    console.log(`follow ${i}s: ${(await text(page, 'note')).replace(/\s/g, '')} ${await text(page, 'direction')} ${await text(page, 'hz')}`);
    if (i % 5 === 0) await page.screenshot({ path: `${shots}/follow-${i}.png` });
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/follow-landscape.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.tap('#open-modes');
  await page.tap('#modes [data-mode=tune]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/follow-to-tune.png` });
  console.log('still listening after changing mode:', await page.locator('#gate').isHidden());
  await page.tap('#open-modes');
  await page.tap('#modes [data-mode=follow]');
  await page.reload();
  console.log('mode after reload:', await text(page, 'open-modes'));
  await browser.close();
}

async function measure() {
  const { browser, page } = await open('measure', [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(followWav)}`,
  ]);
  await page.tap('#open-modes');
  await page.tap('#modes [data-mode=measure]');
  console.log('nothing to capture yet:', await page.locator('#capture').isDisabled());
  await page.tap('#start');
  let saved = 0;
  for (let i = 1; i <= 44; i++) {
    await page.waitForTimeout(500);
    const button = await text(page, 'capture');
    if (i % 2 === 0) console.log(`measure ${i / 2}s: ${(await text(page, 'note')).replace(/\s/g, '')} ${await text(page, 'direction')} | ${await text(page, 'hz')} | ${button}`);
    if (i % 12 === 0) await page.screenshot({ path: `${shots}/measure-${i / 2}.png` });
    if (saved < 3 && button.startsWith('Capture ')) {
      await page.tap('#capture');
      if (++saved === 1) await page.screenshot({ path: `${shots}/measure-saved.png` });
    }
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/measure-landscape.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.tap('#open-captures');
  await page.fill('#capture-list input >> nth=0', 'Long horn');
  await page.screenshot({ path: `${shots}/captures.png` });
  await page.tap('#capture-list button >> nth=1');
  await page.tap('#capture-list button >> nth=1');
  await page.tap('#close-captures');
  await page.reload();
  console.log('captures after deleting one of three and reloading:', await text(page, 'open-captures'));
  await page.tap('#open-captures');
  console.log('first one is named:', await page.locator('#capture-list input').first().inputValue());
  await browser.close();
}

async function spectrum() {
  const { browser, page } = await open('spectrum', [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(followWav)}`,
  ]);
  const pick = async (mode) => {
    await page.tap('#open-modes');
    await page.tap(`#modes [data-mode=${mode}]`);
  };
  const shot = (name) => page.screenshot({ path: `${shots}/spectrum-${name}.png` });
  const detail = async () => (await text(page, 'peak-detail')).replace(/\n+/g, ' | ');
  await pick('spectrum');
  console.log('nothing to compare yet:', await page.locator('#overlay').isDisabled());
  await pick('measure');
  await page.tap('#start');
  const started = Date.now();
  await page.waitForFunction(() => document.querySelector('#capture').textContent.startsWith('Capture '), null, { polling: 50 });
  await page.tap('#capture');
  await pick('spectrum');
  // The horn is steady about here, so the picture shows what a held note looks like.
  await page.waitForTimeout(12_450 - (Date.now() - started));
  await page.tap('#freeze');
  await shot('frozen');
  const { x, y, width, height } = await page.locator('#graph').boundingBox();
  const places = [0.29, 0.43, 0.51, 0.57]; // 220 Hz and its multiples
  for (const at of places) {
    await page.touchscreen.tap(x + width * at, y + height / 2);
    await page.waitForTimeout(100);
    console.log(`tapped at ${at}: ${await detail()}`);
  }
  await shot('tapped');
  const before = await detail();
  await page.waitForTimeout(1500);
  console.log('frozen stays the same:', before === (await detail()));
  await page.selectOption('#overlay', { index: 1 });
  await page.waitForTimeout(100);
  await shot('compare');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(300);
  await shot('landscape');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(300);
  await shot('desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.tap('#freeze');
  await page.tap('#peak-hold');
  await page.waitForTimeout(6000);
  await shot('peak-hold');
  await pick('tune');
  await pick('spectrum');
  console.log('freeze and hold off after leaving:', await page.locator('#spectrum-controls [aria-pressed=false]').count() === 2);
  await browser.close();
}

async function denied() {
  const { browser, page } = await open('denied', ['--use-fake-device-for-media-stream', '--deny-permission-prompts']);
  await page.tap('#start');
  await page.waitForTimeout(1500);
  console.log('denied:', await text(page, 'gate-text'), '|', await text(page, 'start'));
  await browser.close();
}

/** Suspends the audio with no way to resume, like a phone call would, then taps Restart. */
async function interrupted() {
  const { browser, page } = await open('interrupted', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  await page.evaluate(() => {
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor() {
        super();
        window.lastContext = this;
      }
    };
  });
  await page.tap('#start');
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    window.lastContext.resume = async () => {};
    return window.lastContext.suspend();
  });
  await page.waitForTimeout(3500);
  console.log('interrupted:', await text(page, 'gate-text'), '|', await text(page, 'start'));
  await page.tap('#start');
  await page.waitForTimeout(1500);
  console.log('listening after Restart:', await page.locator('#gate').isHidden());
  await browser.close();
}

const results = await Promise.allSettled([listen(), follow(), measure(), spectrum(), denied(), interrupted()]);
for (const r of results) if (r.status === 'rejected') console.error(r.reason);
if (results.some((r) => r.status === 'rejected')) process.exitCode = 1;
