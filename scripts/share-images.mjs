// Draws the picture shown when the link is shared, and the icon for browsers that do not take SVG.
// Usage: node scripts/share-images.mjs    (writes public/share.png and public/favicon.ico)
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const icon = readFileSync('public/favicon.svg', 'utf8');

// Colours match style.css, and the graph matches what Tune shows as a string is brought up to pitch.
const curve = 'M-10 612C130 606 170 590 290 574S430 560 520 530S640 492 730 484S850 462 910 468S985 473 1030 470';
const card = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { position: relative; width: 1200px; height: 630px; overflow: hidden; background: #0d1217; color: #edf2f6; font-family: system-ui, sans-serif; }
  body > * { position: absolute; }
  #words { left: 72px; top: 60px; }
  #name { display: flex; align-items: center; gap: 20px; font-size: 40px; font-weight: 600; }
  #name svg { width: 72px; height: 72px; outline: 2px solid #26303a; outline-offset: -1px; border-radius: 16px; }
  small { color: #93a1ae; font-size: 32px; font-weight: 400; }
  h1 { margin: 30px 0 18px; font-size: 76px; line-height: 1.05; letter-spacing: -0.02em; }
  p { color: #a9b5c0; font-size: 30px; }
  #note { right: 84px; top: 40px; text-align: center; color: #3fdc8b; font-weight: 700; }
  #letter { font-size: 260px; line-height: 1; }
  #letter span { color: #93a1ae; font-size: 84px; font-weight: 600; }
  #verdict { margin-top: 4px; font-size: 44px; }
</style>
<svg width="1200" height="630" fill="none" stroke-linecap="round">
  <path d="M0 430H1200V510H0z" fill="#3fdc8b" fill-opacity="0.14" />
  <path d="${curve}V470H-10z" fill="#4aa3ff" fill-opacity="0.5" mask="url(#before)" />
  <path d="${curve}V470H-10z" fill="#3fdc8b" fill-opacity="0.55" mask="url(#after)" />
  <mask id="before"><path d="M0 0H588V630H0z" fill="#fff" /></mask>
  <mask id="after"><path d="M588 0H1200V630H588z" fill="#fff" /></mask>
  <path d="M0 470H1200" stroke="#edf2f6" stroke-width="5" />
  <path d="${curve}" stroke="#4aa3ff" stroke-width="9" mask="url(#before)" />
  <path d="${curve}" stroke="#3fdc8b" stroke-width="9" mask="url(#after)" />
  <circle cx="1030" cy="470" r="21" fill="#3fdc8b" stroke="#edf2f6" stroke-width="6" />
</svg>
<div id="words">
  <div id="name">${icon}Tuner <small>open source</small></div>
  <h1>Tune your guitar<br>in the browser</h1>
  <p>Also singing, horns and a spectrogram, because why not.</p>
</div>
<div id="note"><div id="letter">A<span>2</span></div><div id="verdict">✓ In tune</div></div>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(card);
await page.screenshot({ path: 'public/share.png' });

await page.setViewportSize({ width: 48, height: 48 });
await page.setContent(`<style>body { margin: 0; } svg { display: block; width: 48px; height: 48px; }</style>${icon}`);
const png = await page.screenshot({ omitBackground: true });
await browser.close();

// An .ico file may hold a PNG: a 6-byte header, one 16-byte entry, then the PNG itself.
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2); // an icon
header.writeUInt16LE(1, 4); // with one picture
header.writeUInt8(48, 6);
header.writeUInt8(48, 7);
header.writeUInt16LE(1, 10); // colour planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(header.length, 18);
writeFileSync('public/favicon.ico', Buffer.concat([header, png]));
