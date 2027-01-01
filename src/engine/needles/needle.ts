import type { HeardOvertone } from '../overtones';

/** What a needle is told, about 60 times a second while a note is clear. */
export interface Hearing {
  time: number;
  /** Each overtone's distance from the note, in cents. */
  heard: HeardOvertone[];
  /** Turns overtones into one pitch, in cents from the note, allowing for how this string's overtones are out of line. */
  combine(heard: HeardOvertone[]): number;
  /** The same for each overtone by itself. */
  flatten(heard: HeardOvertone[]): HeardOvertone[];
  /** Loudness in dB. */
  level: number;
  /** Seconds since the last pluck or touch. */
  sinceAttack: number;
  /** True if that was only a finger touching a string. */
  soft: boolean;
  /** How much steadier than designed the user wants it: 1 is as designed, 2 takes twice as long. */
  slowness: number;
  /** How long a doubtful reading may be ignored. */
  guardSeconds: number;
}

/**
 * Decides what Tune displays for one note, given what is heard. This is the part with several versions: everything
 * else, such as naming the note and hearing plucks, is shared. `npm run score` compares them.
 */
export interface Needle {
  /** What to display, in cents from the note. Null before the first reading. */
  readonly value: number | null;
  /** The latest pitch before smoothing, or null. It says where to listen next. */
  readonly centre: number | null;
  /** False until there is a value worth showing. */
  readonly settled: boolean;
  /** The display has just changed to this note. */
  begin(): void;
  /**
   * The peg has turned the string into another note, which makes every pitch this many cents more. It goes on from where it is.
   * A needle without this starts afresh.
   */
  shift?(cents: number): void;
  /** A pluck or a touch: what follows is a new sound, though most likely the same tuning. */
  interrupt(): void;
  hear(hearing: Hearing): void;
}

export type NeedleMaker = () => Needle;
