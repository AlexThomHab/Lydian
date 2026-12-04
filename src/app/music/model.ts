/**
 * The musical model shared by the pages, the score and playback: a piece is bars of notes on
 * the treble and bass staves (or, with three voices, two on the treble), with a tempo.
 * Durations are in ticks (semiquaver = 1).
 */
import { TimeSignature } from './time-signatures';
import { Key, Mode, Pitch } from './theory';

/** The two staves: 'rh' the treble, 'lh' the bass (named for the hands of piano music). */
export type Staff = 'rh' | 'lh';

export interface Note {
  /** Empty for a rest. Chords are sorted low to high. */
  pitches: Pitch[];
  ticks: number;
  rest?: boolean;
  /** Tied to the next note of the same voice. */
  tie?: boolean;
}

/** A chord sounding from `at` (ticks from the start of the bar) to the next chord or the bar line. */
export interface Harmony {
  symbol: string;
  at: number;
}

/**
 * Three voices (a three-voice stretto): `s` and `a` share the treble stave (stems up and down),
 * `b` is on the bass stave. (`t`, a second voice on the bass stave, is empty.)
 */
export interface StaveVoices {
  s: Note[];
  a: Note[];
  t: Note[];
  b: Note[];
}

export interface Bar {
  /** The chord symbols over the bar (the Sequences page names its chords). */
  harmony: Harmony[];
  /** The treble stave (with three voices: the top voice). */
  rh: Note[];
  /** The bass stave (with three voices: the lowest). */
  lh: Note[];
  /** Present when three voices are drawn: each on its own. */
  voices?: StaveVoices;
}

export interface Tempo {
  bpm: number;
  /** VexFlow duration of the counted beat: crotchet, dotted crotchet or quaver. */
  beatUnit: 'q' | 'qd' | '8';
  marking: string;
}

export interface Piece {
  title: string;
  key: Key;
  mode: Mode;
  time: TimeSignature;
  tempo: Tempo;
  bars: Bar[];
  /** No tempo mark over the first bar (the tempo is set elsewhere). */
  hideTempo?: boolean;
  /** Drawn on the treble stave alone (the bass stave empty and not drawn). */
  trebleOnly?: boolean;
}
