/**
 * Every constant that affects which note is shown and how it moves. Times are in seconds unless the name says otherwise.
 * The Tune values come from the owner's reference script, except where a comment says why not.
 */

import type { NeedleName } from './needles';
import type { TrackerSettings } from './tracker';

export const READINGS_PER_SECOND = 60;

/** Naming a note from the peaks of one window. See note-namer.ts. */
export const naming = {
  windowSeconds: 4096 / 44100,
  /** Peaks outside these are ignored, as are those this far below the strongest. */
  minHz: 22,
  maxHz: 9000,
  rangeDb: 45,
  /** Peaks closer together than this many Hz, or bins if that is more, count as one. */
  minGapHz: 9,
  gapBins: 4,
  maxPeaks: 16,
  /** A Hann window makes ripples 2.4, 3.4, 4.4... bins from each peak, this far down. The first is 26 Hz away: A0's own spacing. */
  sideLobesDb: [-29, -39, -48],
  /** MIDI numbers of the piano's first and last keys, A0 and C8. */
  lowest: 21,
  highest: 108,
  /** Overtones are expected up to the highest one heard, or this one. Missing all of them costs missingPenalty. */
  countMissingTo: 10,
  missingPenalty: 0.35,
  /** How much of the chance that a peak fits a key by luck is held against that key. */
  luck: 0.5,
  maxOvertone: 24,
  /** How far a peak may be from where an overtone belongs. Over 50, or a string halfway between two keys would fit neither. The Hz allowance helps the lowest notes. */
  matchCents: 55,
  matchHz: 1.5,
};

/** Measuring each overtone. See overtones.ts. */
export const overtones = {
  windowSeconds: 4096 / 44100,
  count: 5,
  /** Notes below this need the longer window to keep their overtones apart. */
  lowHz: 80,
  lowWindowSeconds: 8192 / 44100,
  lowCount: 8,
  /** Between the two windows whose phases are compared. */
  hopSeconds: 512 / 44100,
  maxHz: 16000,
  /** An overtone this far below the loudest is ignored, as is one too far from its place. */
  rangeDb: 35,
  leastCents: -60,
  mostCents: 75,
  /** Where to look for each overtone, relative to its place, and how finely when using only every so many samples. */
  scan: { fromCents: -55, toCents: 70, pointsPerBin: 2, stride: 4 },
};

/** How sharp a note's overtones run: B in f(n) = n f0 √(1 + B n²). It is learned for tune.learnSeconds. See stretch.ts. */
export const stretch = {
  /** More than this is not believed. */
  mostB: 0.014,
  /**
   * A note counts as stretched once the formula explains this share of its overtones' disagreement, until it explains
   * less than stopFit. Piano notes from E4 up reach 0.75 to 1. Guitar strings stay under 0.45.
   */
  startFit: 0.6,
  stopFit: 0.45,
  /** Estimates kept per note. */
  keep: 150,
  /** What to allow for before it is known: this much up to a MIDI note, then doubling every so many semitones. */
  bassB: 3e-4,
  bassTo: 48,
  doublesEvery: 12,
};

/** The needle that always moves towards what is heard. See needles/gliding.ts. */
export const glide = {
  /** It looks at the median of the readings over this long, once there are this many, so one bad reading decides nothing. */
  glanceSeconds: 0.05,
  readings: 3,
  /** Time to close most of a gap much smaller than nearCents, and of one much larger. */
  nearSeconds: 0.5,
  farSeconds: 0.015,
  nearCents: 0.5,
  /** nearCents grows by this many times the noise in the readings, so a rough sound does not make the needle nervous. */
  noiseCounts: 1.2,
  /** Readings that span this much within glanceSeconds are followed half as quickly. */
  jumpyCents: 6,
  /** How sharply it changes from one to the other. */
  sharpness: 2,
  /** A note that has just come up is followed at least this quickly for this long, because its first readings are bent the most. */
  newSeconds: 0.4,
  newFollowSeconds: 0.025,
  /** For this long after a pluck, being sharp counts this much less. */
  bendSeconds: 0.27,
  bendSlows: 1.4,
  /** Readings whose overtones disagree by this much are ignored, but never for longer than doubtSeconds: some strings are just rough. Only the neural needle still does this. */
  scatterCents: 1.55,
  /** Unless that is less than this share of how far they have gone, because a quick peg blurs them a little. */
  scatterShare: 0.3,
  doubtSeconds: 0.2,
  /** So are all readings for that long after two in a row are this far apart. */
  leapCents: 5.7,
  /** But not if every overtone is within this of the pitch, because then they leapt together. */
  togetherCents: 6,
  /** Then the noise counts this much less, because it is mostly the peg. */
  togetherNoise: 0.3,
  /** The display never moves faster than this, in cents per second, so that the eye can follow it through a quick turn. */
  mostSpeed: 360,
  /** So are readings this much quieter than the loudest within slopeSeconds, because a finger is stopping the string. */
  fallDb: 6,
  /**
   * Readings are about 0.06 s old, so while the pitch moves steadily, it is shown this far ahead of them. The slope over
   * slopeSeconds counts fully once it is well past slowestTurn, in cents per second.
   */
  leadSeconds: 0.06,
  slopeSeconds: 0.17,
  slowestTurn: 3,
  mostLeadCents: 2.5,
};

/** How far to trust each overtone. See needles/trust.ts. */
export const trust = {
  /** How long an overtone is remembered for having jumped, and how much sooner a jump is noticed. */
  seconds: 0.3,
  quicker: 4,
  /** What even the steadiest overtone may be off by, and one not heard before. */
  leastCents: 1.5,
  newCents: 3,
  /** An overtone 20 dB below the loudest may be off by this much, because of noise. */
  faintCents: 3,
  /** One this far from the rest counts for a quarter. */
  strayCents: 8,
  /** Being this unsure, in cents, makes the needle take twice as long. */
  unsureCents: 2,
};

/** The old needle, which moves only for a lasting, stable change. See needles/stepping.ts. */
export const hold = {
  /** The reading is the median over this long, once there are this many. */
  medianSeconds: 0.7,
  medianReadings: 6,
  /** When the median of only the last quickSeconds is this far from the whole one, the pitch is changing, so it is used instead. */
  quickSeconds: 0.12,
  quickCents: 2.5,
  bandCents: 2,
  /** Once past the band, a reading must come back within this to count as the same tuning again. */
  returnCents: 1.5,
  waitSeconds: 0.25,
  /** 3 in the reference script, but there a slow turn of 2 or 3 cents could be missed. */
  driftSeconds: 2.5,
  /**
   * Readings are on the move when the older and newer half of the last trendSeconds differ by this much. Until they rest,
   * a drift waits to see where they go, and a move goes along with them.
   */
  trendSeconds: 0.6,
  trendCents: 0.35,
  /** Each step looks at the median of the readings over this long, so one bad reading decides nothing. */
  glanceSeconds: 0.15,
  /** Readings are stable when the latest ones span less than this. */
  stableCents: 3,
  stableSeconds: 10 / 60,
  easeSeconds: 0.058,
  /** A move ends this close to the readings, once they rest. */
  arrivedCents: 0.2,
  /** For this long after a move the value drifts faster, because the last of a slow turn may have been missed. */
  afterMoveSeconds: 1.5,
  afterMoveDriftSeconds: 0.4,
  /** A note never held before follows its readings for this long first, so it is held at a settled pitch. */
  firstSeconds: 0.25,
  /**
   * After a real pluck, this many readings that agree within stableCents and are all this far off mean the string was
   * retuned while silent, so they are believed at once. No pluck bends a string that far.
   */
  retunedReadings: 4,
  retunedCents: 6,
  retunedWithinSeconds: 0.5,
};

export interface TuneSettings {
  kind: 'tune';
  /** From the Steadiness slider. 1 is as designed, and 2 takes twice as long to move. */
  slowness: number;
  /** Which needle moves the display. */
  needle: NeedleName;
}

export const tuneSettings: TuneSettings = { kind: 'tune', slowness: 1, needle: 'gliding' };

/**
 * The first version of Tune, which the owner suspects was better. The pitch comes from the whole wave, by autocorrelation,
 * and is only smoothed: a median over 0.1 s, then a little easing. It uses the tracker that the other modes share.
 */
export const originalSettings: TrackerSettings = {
  kind: 'follow',
  windowSeconds: 0.085,
  minConfidence: 0.88,
  minLevel: -75,
  attackSeconds: 0.1,
  medianSeconds: 0.1,
  easeSeconds: 0.08,
  leaveCents: 65,
  persistSeconds: 0.045,
  harmonicPersistSeconds: 0.5,
  holdSeconds: 0.15,
  glideCents: 0,
  fadedDb: 8,
  original: { dampedDb: 5, dampedReadings: 8, dampedSeconds: 0.4, attackSeconds: 0.5 },
};

/** Tune with one FFT and nothing else. It has nothing to set. */
export interface PlainFftSettings {
  kind: 'fft';
}
export const fftSettings: PlainFftSettings = { kind: 'fft' };

/** See fft-tuner.ts. */
export const plainFft = {
  minHz: 25,
  /** Overtones looked at, and how much less each counts than the one below it. That keeps it from answering an octave too low. */
  overtones: 6,
  fade: 0.84,
  matchCents: 35,
  /** Less of the sound than this in one series of overtones is not a note. */
  share: 0.7,
  leaveCents: 60,
  holdSeconds: 0.1,
};

/** Tune mode as a whole. See tune-tracker.ts. */
export const tune = {
  /** Window of the plain detector, which Tune only runs to report raw readings in Mic check. */
  detectorSeconds: 0.085,
  /** The pitch is ignored for this long after an attack. */
  skipSeconds: 0.15,
  /** The same after an attack that may only be a finger touching a string. */
  softSkipSeconds: 0.4,
  /** A note's stretch is learned for this long once the pitch is no longer ignored. */
  learnSeconds: 0.5,

  /** Votes count from this long after an attack, when the window has left the old sound behind. */
  voteAfterSeconds: 0.085,
  /** Votes needed to name a note after an attack, and the leader's share of their weight. */
  votes: 4,
  voteShare: 0.5,
  /** The same for a change of note with no clear attack, over the last changeSeconds. */
  changeSeconds: 0.25,
  changeShare: 0.8,
  /** And its average score. What is left of a fading note can look a little like almost anything. */
  changeScore: 0.35,
  /** And for the first note, if it was already sounding. */
  firstSeconds: 0.12,
  /** Past this far from the note, its neighbour is shown instead. */
  leaveCents: 65,
  /** With this confidence, the plain detector says where to listen for a new note. */
  sureConfidence: 0.9,
  /** And if it hears the pitch this far from where the needle listens, the needle has lost it. */
  lostCents: 25,
  /** With the needle this close to the new pitch, a change to the next note is a turning peg. Otherwise it is another string. */
  nearlyCents: 80,

  /**
   * An attack this much quieter than the last real one is taken for a finger touching a string. So is one softRepluckDb
   * quieter that sounds the same note, because a finger landing on a string can make it ring faintly.
   */
  softDb: 15,
  softRepluckDb: 6,
  /** The loudness of the last real attack is forgotten at this rate. */
  forgetDbPerSecond: 0.5,
  /** A quiet attack that has not become a clear note by now was not one. */
  quietSeconds: 0.3,

  /** A level falling this much this quickly is a string being stopped. Attacks also fall fast at first. */
  dampedDb: 6,
  dampedWithinSeconds: 0.1,
  attackSeconds: 0.5,
  /** Long enough for the damping to pass out of every window. */
  dampedForSeconds: 0.4,

  /** How far the clearest overtone must stand out from the noise to start a note, bring one back, keep it live, or be measured. */
  startDb: 14,
  reviveDb: 14,
  keepDb: 9,
  measureDb: 20,
  /** A note is still live this long after it was last clear. */
  holdSeconds: 0.15,
  /** An overtone left ringing after a note fades this much is not a new note. */
  fadedDb: 8,
};

/** Hearing plucks. See stream.ts. */
export const onsets = {
  /** How far the level must jump within lookBack readings. */
  riseDb: 6,
  lookBack: 5,
  /** Quieter jumps are treated as noise. */
  minDb: -65,
  /** Shortest time between two onsets, unless the second is louder by overrideDb. */
  gapSeconds: 0.15,
  overrideDb: 10,
};

/** Turns green within `enter` and stays green until past `leave`. */
export const verdict = { enterCents: 2, leaveCents: 3 };

/** Quick enough for vibrato and slides, and made for voices: loudness may swing without meaning anything. */
export const followSettings: TrackerSettings = {
  kind: 'follow',
  windowSeconds: 0.05,
  minConfidence: 0.75,
  minLevel: -75,
  attackSeconds: 0,
  medianSeconds: 0.05,
  easeSeconds: 0.015,
  leaveCents: 60,
  persistSeconds: 0.045,
  harmonicPersistSeconds: 0.12,
  holdSeconds: 0.1,
  glideCents: 100,
  fadedDb: 20,
};

/** Spectrum. Slides are followed too, because a horn may bend, but with longer windows for low and steady sounds. */
export const spectrumSettings: TrackerSettings = {
  ...followSettings,
  windowSeconds: 0.085,
  medianSeconds: 0.1,
  easeSeconds: 0.08,
};

/** Shared by the modes that follow the pitch. See engine.ts and tracker.ts. */
export const tracking = {
  /** A slide must be heard without a longer break than this. */
  glideGapSeconds: 0.05,
  /** Above this confidence the detector is trusted alone. Below it, the partials give a steadier pitch. */
  clean: 0.97,
  /** How clearly a partial must stand out to keep showing a note, to bring back a dimmed one, or to start one. */
  keepDb: 9,
  reviveDb: 14,
  startDb: 14,
  /** Below this the short window is too noisy, so the slower, more sensitive one is used. */
  shortEnoughDb: 18,
  /** How far the partials may move the pitch in one reading, plus an allowance per second of gap. */
  stepCents: 5,
  stepCentsPerSecond: 100,
  /** The raw pitch may be this far from the smoothed one and still be the same note. */
  nearCents: 60,
  /** A moving pitch blurs its own partials, so when following slides a note may start by being this much louder than the room. */
  louderDb: 20,
  /** The note namer overrules the detector once this many of its latest names agree. */
  namesKept: 6,
  namesAgreeing: 5,
  /** The detector is quicker to hear a real leap, so the namer waits this long before overruling its octave. */
  overruleSeconds: 0.1,
  /** The detector only hears notes between these. Outside them the overtones give the pitch. */
  detectorLowHz: 54,
  detectorHighHz: 1500,
  /**
   * Sharp overtones pull the detector up. The pull is measured against the overtones themselves, whenever the pitch has
   * moved less than steadyCents in steadyReadings, and the median of the latest pullsKept is taken off.
   */
  steadyCents: 12,
  steadyReadings: 6,
  pullsKept: 15,
};

/** Learning what the room sounds like. */
export const room = {
  /** Let a lost note die away before treating what is left as noise. */
  noiseAfterSeconds: 0.5,
  /** The room's level is the quietest heard, creeping up while no note sounds in case the room gets noisier. */
  startDb: -50,
  minDb: -75,
  riseDbPerSecond: 3,
  /** This much louder than the room counts as a sound, even without a pitch. */
  soundDb: 12,
};

/** Following a known pitch into the noise. See sustain.ts. */
export const fading = {
  partials: 6,
  /** A partial must stand out this much to contribute to the pitch. */
  useDb: 7,
  searchCents: 40,
  /** Partials further than this from the clearest one belong to something else. */
  agreeCents: 12,
  learnSeconds: 0.4,
};
