// Draws the picture shown when the link is shared, and the icon for browsers that do not take SVG.
// Usage: node scripts/share-images.mjs    (writes public/link-preview.png and public/favicon.ico)
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const icon = readFileSync('public/favicon.svg', 'utf8');

// WhatsApp and others cut out the middle square and show it about 170 pixels wide. So what matters is
// large and between x = 285 and 915, and the corners hold only what can be lost.
// Apps remember a picture by its address, so rename the file when its look changes.
// Colours match style.css, and the graph matches what Tune shows as a string is brought up to pitch.
const curve = 'M-10 618C150 616 260 608 360 586S520 542 580 510S690 468 750 466S820 470 850 470';
const card = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { position: relative; width: 1200px; height: 630px; overflow: hidden; background: #0d1217; color: #edf2f6; font-family: system-ui, sans-serif; }
  body > * { position: absolute; }
  #name { left: 48px; top: 44px; display: flex; align-items: center; gap: 16px; font-size: 38px; font-weight: 600; }
  #name svg { width: 64px; height: 64px; outline: 2px solid #26303a; outline-offset: -1px; border-radius: 14px; }
  #source { right: 48px; top: 56px; color: #93a1ae; font-size: 30px; }
  #note { left: 0; right: 0; top: 4px; text-align: center; color: #3fdc8b; font-size: 290px; line-height: 1; font-weight: 700; }
  #note span { color: #93a1ae; font-size: 96px; font-weight: 600; }
  h1 { left: 0; right: 0; top: 298px; text-align: center; font-size: 78px; line-height: 1.1; letter-spacing: -0.02em; }
</style>
<svg width="1200" height="630" fill="none" stroke-linecap="round">
  <path d="M0 430H1200V510H0z" fill="#3fdc8b" fill-opacity="0.14" />
  <path d="${curve}V470H-10z" fill="#4aa3ff" fill-opacity="0.5" mask="url(#before)" />
  <path d="${curve}V470H-10z" fill="#3fdc8b" fill-opacity="0.55" mask="url(#after)" />
  <mask id="before"><path d="M0 0H580V630H0z" fill="#fff" /></mask>
  <mask id="after"><path d="M580 0H1200V630H580z" fill="#fff" /></mask>
  <path d="M0 470H1200" stroke="#edf2f6" stroke-width="5" />
  <path d="${curve}" stroke="#4aa3ff" stroke-width="9" mask="url(#before)" />
  <path d="${curve}" stroke="#3fdc8b" stroke-width="9" mask="url(#after)" />
  <circle cx="850" cy="470" r="21" fill="#3fdc8b" stroke="#edf2f6" stroke-width="6" />
</svg>
<div id="name">${icon}Tuner</div>
<div id="source">open source</div>
<div id="note">A<span>2</span></div>
<h1>Tune your guitar</h1>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(card);
await page.screenshot({ path: 'public/link-preview.png' });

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
