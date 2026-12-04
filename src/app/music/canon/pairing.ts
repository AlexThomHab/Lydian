/**
 * Chord-Tone Pairing Engine: between three successive chords C₁, C₂, C₃, every pair of chord
 * tones a ∈ C₁ → b ∈ C₂ and c ∈ C₂ → d ∈ C₃ that move by the same melodic interval,
 *
 *     b − a = d − c
 *
 * — matched diatonically (the same number of scale steps: tonal imitation, the quality may
 * change) or chromatically (the same exact interval). The chord members need not match: root →
 * root may pair with 3rd → 3rd, root → 3rd, or anything else.
 *
 * Pure TypeScript with no Angular dependencies. Exhaustive within the configured range.
 */
import { Pitch, diatonicIndex } from '../theory';
import { Chord, Interval, Member, chordPitches, intervalBetween } from './harmony';

export type ImitationMode = 'diatonic' | 'chromatic';

export interface PairingRange {
  /** The octave the first voice's first anchor (a) lies in (scientific: 4 = from middle C). */
  anchorOctave: number;
  /** The widest move from a to b (and c to d), in letter steps (7 = an octave). */
  maxMove: number;
  /** The furthest the second voice's entry (c) may lie from a, in letter steps either way (by default an 11th: under a 12th). */
  maxEntry: number;
}

export const DEFAULT_RANGE: PairingRange = { anchorOctave: 4, maxMove: 7, maxEntry: 10 };

export interface Anchor {
  pitch: Pitch;
  member: Member;
}

/** A move from a tone of one chord to a tone of the next. */
export interface ChordPair {
  from: Anchor;
  to: Anchor;
  move: Interval;
}

/** Two pairs sharing a move: a → b over C₁–C₂ and c → d over C₂–C₃. */
export interface Pairing {
  first: ChordPair;
  second: ChordPair;
}

/** The moves count as the same under the imitation mode. */
export function sameMove(x: Interval, y: Interval, mode: ImitationMode): boolean {
  return x.steps === y.steps && (mode === 'diatonic' || x.semitones === y.semitones);
}

/** Every move from a tone of `from` (between two diatonic positions) to a tone of `to`, at most `maxMove` steps either way. */
export function pairsBetween(from: Chord, to: Chord, low: number, high: number, maxMove: number): ChordPair[] {
  const out: ChordPair[] = [];
  for (const a of chordPitches(from, low, high)) {
    const d = diatonicIndex(a.pitch);
    for (const b of chordPitches(to, d - maxMove, d + maxMove)) out.push({ from: a, to: b, move: intervalBetween(a.pitch, b.pitch) });
  }
  return out;
}

/** Every pairing across three chords: a in the anchor octave, c within the entry range of a. */
export function compatiblePairings(c1: Chord, c2: Chord, c3: Chord, mode: ImitationMode, range: PairingRange = DEFAULT_RANGE): Pairing[] {
  const low = 7 * range.anchorOctave;
  const firsts = pairsBetween(c1, c2, low, low + 6, range.maxMove);
  const out: Pairing[] = [];
  for (const first of firsts) {
    const a = diatonicIndex(first.from.pitch);
    for (const second of pairsBetween(c2, c3, a - range.maxEntry, a + range.maxEntry, range.maxMove)) {
      if (sameMove(first.move, second.move, mode)) out.push({ first, second });
    }
  }
  return out;
}
