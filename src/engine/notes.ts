const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export interface NoteReading {
  name: string;
  octave: number;
  /** Distance from the nearest note, -50..50. Negative is flat. */
  cents: number;
}

export function centsBetween(hz: number, reference: number): number {
  return 1200 * Math.log2(hz / reference);
}

export function nearestNote(hz: number, a4 = 440): NoteReading {
  const midi = 69 + 12 * Math.log2(hz / a4);
  const nearest = Math.round(midi);
  return {
    ...noteName(nearest),
    cents: (midi - nearest) * 100,
  };
}

export function noteName(midi: number): { name: string; octave: number } {
  return { name: NAMES[((midi % 12) + 12) % 12]!, octave: Math.floor(midi / 12) - 1 };
}
