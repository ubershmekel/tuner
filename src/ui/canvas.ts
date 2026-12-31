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
