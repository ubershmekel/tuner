export interface Surface {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
}

/** Sizes the canvas to its element and clears it. Drawing units are CSS pixels. */
export function prepare(canvas: HTMLCanvasElement): Surface {
  const scale = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const pw = Math.round(w * scale);
  const ph = Math.round(h * scale);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, w, h);
  g.font = '12px system-ui, sans-serif';
  return { g, w, h };
}

const LOW_HZ = 50;
const HIGH_HZ = 8000;
const TOP_DB = 0;
const BOTTOM_DB = -120;

export function drawSpectrum(canvas: HTMLCanvasElement, db: Float32Array | null, binHz: number, pitch: number | null): void {
  const { g, w, h } = prepare(canvas);
  const base = h - 18;
  const xOf = (hz: number) => (Math.log(hz / LOW_HZ) / Math.log(HIGH_HZ / LOW_HZ)) * w;
  const hzAt = (x: number) => LOW_HZ * (HIGH_HZ / LOW_HZ) ** (x / w);
  const yOf = (level: number) => ((TOP_DB - level) / (TOP_DB - BOTTOM_DB)) * base;

  g.strokeStyle = '#26303a';
  g.fillStyle = '#93a1ae';
  g.lineWidth = 1;
  g.beginPath();
  g.textAlign = 'center';
  for (const hz of [100, 200, 500, 1000, 2000, 5000]) {
    g.moveTo(xOf(hz), 0);
    g.lineTo(xOf(hz), base);
    g.fillText(hz < 1000 ? String(hz) : `${hz / 1000}k`, xOf(hz), h - 4);
  }
  g.textAlign = 'left';
  for (let level = -20; level > BOTTOM_DB; level -= 20) {
    g.moveTo(0, yOf(level));
    g.lineTo(w, yOf(level));
    if (level % 40 === 0) g.fillText(`${level} dB`, 4, yOf(level) - 4);
  }
  g.stroke();
  if (!db) return;

  if (pitch !== null) {
    g.strokeStyle = '#f2b84b';
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(xOf(pitch), 0);
    g.lineTo(xOf(pitch), base);
    g.stroke();
    g.setLineDash([]);
  }

  g.beginPath();
  for (let x = 0; x <= w; x++) {
    const from = hzAt(x) / binHz;
    const to = hzAt(x + 1) / binHz;
    let level: number;
    if (to - from < 1) {
      const i = Math.floor(from);
      level = db[i]! + (db[i + 1]! - db[i]!) * (from - i);
    } else {
      level = -Infinity;
      for (let i = Math.floor(from); i < to && i < db.length; i++) level = Math.max(level, db[i]!);
    }
    const y = Math.max(0, Math.min(base, yOf(level)));
    if (x === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.strokeStyle = '#6cc5f0';
  g.lineWidth = 1.5;
  g.stroke();
  g.lineTo(w, base);
  g.lineTo(0, base);
  g.fillStyle = 'rgba(108, 197, 240, 0.18)';
  g.fill();
}

/** Loudness over the last ten seconds. A cliff while a note still rings means the browser is gating it. */
export function drawLevels(canvas: HTMLCanvasElement, levels: { db: number; at: number }[], now: number): void {
  const { g, w, h } = prepare(canvas);
  const yOf = (db: number) => Math.max(1, Math.min(h - 1, (db / -100) * h));
  g.strokeStyle = '#26303a';
  g.fillStyle = '#93a1ae';
  g.beginPath();
  for (const db of [-25, -50, -75]) {
    g.moveTo(0, yOf(db));
    g.lineTo(w, yOf(db));
    g.fillText(`${db} dB`, 4, yOf(db) - 3);
  }
  g.stroke();
  g.strokeStyle = '#6cc5f0';
  g.lineWidth = 1.5;
  g.beginPath();
  for (const { db, at } of levels) g.lineTo(w - ((now - at) / 10000) * w, yOf(db));
  g.stroke();
}
