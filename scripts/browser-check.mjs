// Drives the page in the installed Chrome at phone size, with a WAV file as the microphone.
// Usage: node scripts/browser-check.mjs <url> <screenshot folder> [wav] [wav for the other modes]
import assert from 'node:assert/strict';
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
  await page.evaluate(() => {
    window.followOverflow = 0;
    const check = () => {
      const root = document.documentElement;
      window.followOverflow = Math.max(window.followOverflow, root.scrollWidth - root.clientWidth);
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
  for (let i = 1; i <= 23; i++) {
    await page.waitForTimeout(1000);
    console.log(`follow ${i}s: ${(await text(page, 'note')).replace(/\s/g, '')} ${await text(page, 'direction')} ${await text(page, 'hz')}`);
    if (i % 5 === 0) await page.screenshot({ path: `${shots}/follow-${i}.png` });
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/follow-landscape.png` });
  assert.equal(await page.evaluate(() => window.followOverflow), 0, 'Follow should fit the viewport on every frame');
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

/** Use the painted yellow bars so the browser check also covers canvas hit testing. */
function yellowLines(minimum) {
  const canvas = document.querySelector('#graph');
  const { width, height } = canvas;
  const { x, y } = canvas.getBoundingClientRect();
  const scale = devicePixelRatio;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const yellow = (col, row) => {
    const i = (row * width + col) * 4;
    return data[i] === 242 && data[i + 1] === 184 && data[i + 2] === 75 && data[i + 3] === 255;
  };
  const bars = [];
  const above = Math.round(scale);
  for (let row = above; row < height; row += above) {
    let start = -1;
    for (let col = 0; col <= width; col++) {
      if (col < width && yellow(col, row) && yellow(col, row - above)) {
        if (start < 0) start = col;
      } else if (start >= 0) {
        if (col - start >= 6 * scale) {
          const middle = x + (start + col) / (2 * scale);
          const tapY = y + row / scale;
          if (!bars.some((bar) => Math.abs(bar.x - middle) < 3 && Math.abs(bar.y - tapY) < 4)) bars.push({ x: middle, y: tapY });
        }
        start = -1;
      }
    }
  }
  return bars.length >= minimum && bars.sort((a, b) => a.x - b.x);
}

async function tapHeldNote(page, index = 0, minimum = 1) {
  const bars = await (await page.waitForFunction(yellowLines, minimum, { polling: 100 })).jsonValue();
  const { x, y } = bars.at(index);
  await page.touchscreen.tap(x, y);
  await page.locator('#note-details').waitFor({ state: 'visible' });
  return text(page, 'note-detail-body');
}

/** Taps the lines of held notes in Follow, and saves one. */
async function noteDetails() {
  const { browser, page } = await open('note details', [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(followWav)}`,
  ]);
  await page.tap('#open-modes');
  assert.deepEqual(await page.locator('#modes strong').allInnerTexts(), ['Tune', 'Follow', 'Spectrum', 'Spectrogram']);
  await page.tap('#modes [data-mode=follow]');
  await page.tap('#start');
  await page.waitForFunction(yellowLines, 2, { polling: 250 });
  const old = await tapHeldNote(page, 0, 2);
  assert.match(old, /Fundamental/);
  assert.match(old, /Strongest\s+[\d.]+ Hz\s+[+−\d.]+\s+0\.0 dB/);
  await page.screenshot({ path: `${shots}/note-details.png` });
  await page.tap('#save-note');
  await page.tap('#close-note-details');
  const newest = await tapHeldNote(page, -1, 2);
  assert.notEqual(old.split('\n')[0], newest.split('\n')[0], 'Each line must show the measurement for that sound');
  await page.tap('#close-note-details');
  await page.reload();
  await page.tap('#open-modes');
  await page.tap('#modes [data-mode=spectrum]');
  await page.tap('#open-captures');
  assert.equal(await page.locator('#capture-list input').count(), 1);
  await page.fill('#capture-list input >> nth=0', 'Long horn');
  await page.screenshot({ path: `${shots}/captures.png` });
  await page.tap('#capture-list button');
  await page.tap('#capture-list button');
  await page.tap('#close-captures');
  await page.reload();
  assert.equal(await text(page, 'open-captures'), 'Saved (0)');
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
  assert.ok(await page.locator('#save-sound').isDisabled(), 'There is no sound to save yet');
  await pick('follow');
  await page.tap('#start');
  const started = Date.now();
  await tapHeldNote(page);
  await page.tap('#save-note');
  await page.tap('#close-note-details');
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
  // Long enough for other notes to be heard, which must not be what Save takes.
  await page.waitForTimeout(3000);
  await page.tap('#save-sound');
  assert.equal(await text(page, 'open-captures'), 'Saved (2)');
  const frozenHz = (await text(page, 'direction')).match(/[\d.]+ Hz/)[0];
  assert.ok((await text(page, 'legend')).includes(`Sound 2, ${frozenHz}`), 'Save should compare with the frozen picture at once');
  await page.waitForTimeout(100);
  await shot('saved');
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 640 });
    await page.waitForTimeout(200);
    await shot(`saved-${width}`);
    const over = await page.evaluate(() => {
      const row = document.querySelector('#spectrum-controls .controls');
      return Math.max(row.scrollWidth - row.clientWidth, ...[...row.querySelectorAll('button')].map((b) => b.scrollWidth - b.clientWidth));
    });
    assert.equal(over, 0, `The buttons should fit ${width} px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.selectOption('#overlay', { index: 2 });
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
  // These horns are short and slide, and there are gaps between them. Every tap should save all the same.
  for (let saved = 3; saved <= 12; saved++) {
    assert.ok(await page.locator('#save-sound').isEnabled(), 'Save should stay on once a note has been heard');
    await page.tap('#save-sound');
    assert.equal(await text(page, 'open-captures'), `Saved (${saved})`, 'Every tap should save');
    await page.waitForTimeout(300);
  }
  await page.tap('#peak-hold');
  await page.waitForTimeout(6000);
  await shot('peak-hold');
  await page.tap('#save-sound');
  assert.equal(await text(page, 'open-captures'), 'Saved (13)', 'Save should also work with Peak hold');
  console.log('saved while holding peaks:', (await text(page, 'legend')).replace(/\n+/g, ' | '));
  await pick('tune');
  await pick('spectrum');
  console.log('freeze and hold off after leaving:', await page.locator('#spectrum-controls [aria-pressed=false]').count() === 2);
  await browser.close();
}

/** Counts bright pixels in the picture, and how many of its columns have any, and finds the brightest in CSS pixels. */
function brightness() {
  const canvas = document.querySelector('#graph');
  const width = canvas.width - Math.round(46 * devicePixelRatio);
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, canvas.height);
  const columns = new Set();
  let bright = 0;
  let best = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 2] < 200) continue;
    bright++;
    if (data[i] + data[i + 1] > data[best] + data[best + 1]) best = i;
    columns.add((i / 4) % width);
  }
  const at = { x: ((best / 4) % width) / devicePixelRatio, y: Math.floor(best / 4 / width) / devicePixelRatio };
  return { bright, columns: columns.size / width, at };
}

async function spectrogram(name, file) {
  const { browser, page } = await open(`spectrogram ${name}`, [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(file)}`,
  ]);
  const shot = (what) => page.screenshot({ path: `${shots}/spectrogram-${name}-${what}.png` });
  const detail = async () => (await text(page, 'peak-detail')).replace(/\n+/g, ' | ');
  const picture = () => page.evaluate(() => document.querySelector('#graph').toDataURL());
  await page.tap('#open-modes');
  await page.tap('#modes [data-mode=spectrogram]');
  await shot('idle');
  await page.tap('#start');
  await page.waitForTimeout(5000);
  await shot('5s');
  await page.waitForTimeout(8500);
  await page.tap('#freeze');
  await page.waitForTimeout(100);
  const { bright, columns, at } = await page.evaluate(brightness);
  console.log(`spectrogram ${name}: ${bright} bright pixels, in ${Math.round(columns * 100)}% of the width`);
  assert.ok(columns > 0.3, 'The picture should show the recording');
  const before = await picture();
  await page.waitForTimeout(1000);
  assert.equal(await picture(), before, 'A frozen picture should not move');
  assert.equal(await page.locator('.spectrum-only:visible').count(), 0, 'Controls of Spectrum do not belong here');
  const { x, y } = await page.locator('#graph').boundingBox();
  await page.touchscreen.tap(x + at.x, y + at.y);
  // With this many browsers open, the next frame may take a while. The assert below says what was there instead.
  const tappedAt = Date.now();
  await page.waitForFunction(() => document.querySelector('#peak-detail').textContent.startsWith('About'), null, { timeout: 3000 }).catch(() => {});
  console.log(`spectrogram ${name}: tapped ${at.x}, ${at.y}, shown after ${Date.now() - tappedAt} ms`);
  console.log(`spectrogram ${name} tapped at its brightest: ${await detail()}`);
  assert.match(await detail(), /^About \d+ Hz, near/);
  await shot('tapped');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(300);
  await shot('landscape');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(300);
  await shot('desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.tap('#freeze');
  await page.waitForTimeout(8000);
  await shot('later');
  await page.tap('#open-settings');
  await page.waitForTimeout(600);
  console.log(`spectrogram ${name} timing:`, (await text(page, 'performance')).replace(/\n+/g, ' | '));
  assert.ok(await page.locator('#pause-in-silence').isChecked(), 'It should pause in silence by default');
  await page.locator('#pause-in-silence').scrollIntoViewIfNeeded();
  await page.tap('#pause-in-silence');
  await shot('setting');
  await page.tap('#close-settings');
  await page.reload();
  assert.equal(await text(page, 'open-modes'), 'Spectrogram');
  assert.ok(!(await page.locator('#pause-in-silence').isChecked()), 'The choice should be remembered');
  await browser.close();
}

/** Tunes with each algorithm in turn, changed while the strings sound. */
async function algorithms() {
  const { browser, page } = await open('algorithms', [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(wav)}`,
  ]);
  await page.tap('#start');
  const choices = page.locator('#algorithm .choices label');
  console.log('algorithms:', (await choices.allTextContents()).join(', '));
  const count = await choices.count();
  const openChoices = async () => {
    await page.tap('#open-settings');
    if (!(await choices.first().isVisible())) await page.tap('#advanced summary');
  };
  await page.tap('#open-settings');
  assert.ok(await choices.first().isHidden(), 'The algorithms should be folded away');
  await page.tap('#close-settings');
  for (let i = 0; i < count; i++) {
    await openChoices();
    await choices.nth(i).scrollIntoViewIfNeeded();
    await choices.nth(i).tap();
    await page.screenshot({ path: `${shots}/algorithm-${i}-setting.png` });
    await page.tap('#close-settings');
    await page.waitForTimeout(8000);
    await page.screenshot({ path: `${shots}/algorithm-${i}.png` });
    console.log(`algorithm ${i}: ${(await text(page, 'note')).replace(/\s/g, '')} ${await text(page, 'direction')} ${await text(page, 'hz')}`);
  }
  await page.reload();
  assert.ok(await page.locator('#algorithm .choices input').nth(count - 1).isChecked(), 'The choice should be remembered');
  await openChoices();
  assert.ok(await page.locator('#reset-knobs').isHidden(), 'Nothing has been changed yet');
  await page.fill('#knob-median', '0.2');
  await page.locator('#reset-knobs').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/algorithm-knobs.png` });
  await page.reload();
  assert.equal(await page.locator('#knob-median').inputValue(), '0.2', 'The time should be remembered');
  await openChoices();
  await page.tap('#reset-knobs');
  assert.equal(await page.locator('#knob-median').inputValue(), '0.1');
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

/**
 * Takes away the worker script, like a publish does to a page that was already open, then brings it back.
 * The worklet cannot be checked this way: Chrome waits for ever when Playwright answers for it, though not on a real 404.
 */
async function outdated() {
  const { browser, page } = await open('outdated', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  const gone = '**/*detect.worker*';
  await page.route(gone, (route) => route.fulfill({ status: 404, body: '' }));
  await page.tap('#start');
  await page.locator('#start', { hasText: 'Reload' }).waitFor({ timeout: 10000 });
  console.log('worker missing:', await text(page, 'gate-text'));
  await page.unroute(gone);
  await Promise.all([page.waitForEvent('load'), page.tap('#start')]);
  await page.tap('#start');
  await page.waitForTimeout(3000);
  assert(await page.locator('#gate').isHidden(), 'not listening after Reload');
  console.log('listening after Reload: true');
  await browser.close();
}

const results = await Promise.allSettled([listen(), algorithms(), follow(), noteDetails(), spectrum(), spectrogram('guitar', wav), spectrogram('horn', followWav), denied(), interrupted(), outdated()]);
for (const r of results) if (r.status === 'rejected') console.error(r.reason);
// A failed check leaves its browser open, which would keep this running for ever.
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0);
