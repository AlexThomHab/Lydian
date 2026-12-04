/**
 * Harmonic Sequence Generator: any two chords, displaced again and again by an interval (up or
 * down, diatonically within the scale or chromatically by an exact interval). Historical schemas
 * are presets of the same few settings, not special cases.
 *
 * Pure TypeScript with no Angular dependencies.
 */
import { Key } from '../theory';
import { Chord, ChordQuality, ScaleId, buildChord, diatonicChord, transposeChordBy, transposeChordInScale } from './harmony';

export interface Displacement {
  /** Up (1) or down (−1). */
  direction: 1 | -1;
  /** The interval's size in letter steps (1 = a 2nd, 2 = a 3rd…). */
  steps: number;
  /** Its size in semitones (used by chromatic displacement only). */
  semitones: number;
  /** Diatonic: the chords follow the scale (their qualities adjust). Chromatic: they move by the exact interval (qualities kept). */
  mode: 'diatonic' | 'chromatic';
}

export interface SequenceSpec {
  key: Key;
  scale: ScaleId;
  /** The two chords the pattern is made of. */
  chords: [Chord, Chord];
  displacement: Displacement;
  /** How many times the pair is displaced after its first appearance. */
  repetitions: number;
}

/** The pattern's step each repetition, signed (e.g. −1: a step lower). */
export const unitSteps = (d: Displacement) => d.direction * d.steps;

/** The two chords, then the pair displaced `repetitions` times. */
export function generateSequence(spec: SequenceSpec): Chord[] {
  const { key, scale, chords, displacement: d } = spec;
  const out: Chord[] = [];
  for (let r = 0; r <= spec.repetitions; r++) {
    for (const c of chords) {
      if (r === 0) out.push(c);
      else if (d.mode === 'diatonic') out.push(transposeChordInScale(c, r * d.direction * d.steps, key, scale));
      else out.push(transposeChordBy(c, { steps: r * d.direction * d.steps, semitones: r * d.direction * d.semitones }));
    }
  }
  return out;
}

/** The displacement sizes offered: [letter steps, semitones, name]. */
export const DISPLACEMENT_SIZES: readonly { steps: number; semitones: number; diatonic: string; chromatic: string }[] = [
  { steps: 1, semitones: 1, diatonic: '2nd', chromatic: 'minor 2nd' },
  { steps: 1, semitones: 2, diatonic: '2nd', chromatic: 'major 2nd' },
  { steps: 2, semitones: 3, diatonic: '3rd', chromatic: 'minor 3rd' },
  { steps: 2, semitones: 4, diatonic: '3rd', chromatic: 'major 3rd' },
  { steps: 3, semitones: 5, diatonic: '4th', chromatic: 'perfect 4th' },
  { steps: 3, semitones: 6, diatonic: '4th', chromatic: 'augmented 4th' },
  { steps: 4, semitones: 7, diatonic: '5th', chromatic: 'perfect 5th' },
  { steps: 5, semitones: 8, diatonic: '6th', chromatic: 'minor 6th' },
  { steps: 5, semitones: 9, diatonic: '6th', chromatic: 'major 6th' },
];

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

export interface SequencePreset {
  id: string;
  name: string;
  /** The two chords: a scale degree (0 = tonic), and a quality (else the scale's own triad). */
  chords: [{ degree: number; quality?: ChordQuality }, { degree: number; quality?: ChordQuality }];
  displacement: Displacement;
  summary: string;
}

const diatonic = (direction: 1 | -1, steps: number): Displacement => ({ direction, steps, semitones: [0, 2, 4, 5, 7, 9][steps], mode: 'diatonic' });

export const SEQUENCE_PRESETS: readonly SequencePreset[] = [
  { id: 'descendingFifths', name: 'Descending fifths', chords: [{ degree: 0 }, { degree: 3 }], displacement: diatonic(-1, 1), summary: 'I–IV, then a step lower each time.' },
  { id: 'ascendingFifths', name: 'Ascending fifths', chords: [{ degree: 0 }, { degree: 4 }], displacement: diatonic(1, 1), summary: 'I–V, then a step higher each time.' },
  { id: 'romanesca', name: 'Romanesca / Pachelbel', chords: [{ degree: 0 }, { degree: 4 }], displacement: diatonic(-1, 2), summary: 'I–V, then a 3rd lower each time.' },
  { id: 'ascending56', name: 'Ascending 5–6', chords: [{ degree: 0 }, { degree: 5 }], displacement: diatonic(1, 1), summary: 'I–vi (the 6 over the same bass), then a step higher.' },
  { id: 'descendingThirds', name: 'Descending thirds', chords: [{ degree: 0 }, { degree: 5 }], displacement: diatonic(-1, 3), summary: 'I–vi, then a 4th lower each time: I–vi–IV–ii.' },
  {
    id: 'monte',
    name: 'Monte (chromatic)',
    chords: [{ degree: 0, quality: 'dominant7' }, { degree: 3, quality: 'major' }],
    displacement: { direction: 1, steps: 1, semitones: 2, mode: 'chromatic' },
    summary: 'V⁷/IV–IV, then up a whole tone exactly: V⁷/V–V.',
  },
];

/** A preset's two chords in a key and scale. */
export function presetChords(p: SequencePreset, key: Key, scale: ScaleId): [Chord, Chord] {
  return p.chords.map(({ degree, quality }) => {
    const own = diatonicChord(key, scale, degree);
    return quality ? buildChord(own.root, quality) : own;
  }) as [Chord, Chord];
}
