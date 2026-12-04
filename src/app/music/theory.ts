/**
 * Pitch spelling, keys, scale degrees and chords.
 *
 * Pitches are stored as letter + alteration + octave rather than MIDI numbers, so a
 * note is always spelled the way the key implies (F♯ in G major, never G♭).
 * Melodies are generated as diatonic scale degrees relative to the tonic, then spelled.
 */

export type Letter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export const LETTERS: readonly Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

export interface Pitch {
  letter: Letter;
  /** -1 flat, 0 natural, +1 sharp. */
  alter: number;
  /** Scientific octave: C4 is middle C. */
  octave: number;
}

export type Mode = 'major' | 'minor';

export interface Key {
  /** Stable identifier, also used in URLs: "G", "Bb", "F#m". */
  id: string;
  tonic: Letter;
  tonicAlter: number;
  mode: Mode;
  /** Sharps (positive) or flats (negative) in the key signature. */
  fifths: number;
}

const SHARP_ORDER: readonly Letter[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: readonly Letter[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

function key(id: string, tonic: Letter, tonicAlter: number, mode: Mode, fifths: number): Key {
  return { id, tonic, tonicAlter, mode, fifths };
}

export const KEYS: readonly Key[] = [
  key('C', 'C', 0, 'major', 0),
  key('G', 'G', 0, 'major', 1),
  key('D', 'D', 0, 'major', 2),
  key('A', 'A', 0, 'major', 3),
  key('E', 'E', 0, 'major', 4),
  key('B', 'B', 0, 'major', 5),
  key('F', 'F', 0, 'major', -1),
  key('Bb', 'B', -1, 'major', -2),
  key('Eb', 'E', -1, 'major', -3),
  key('Ab', 'A', -1, 'major', -4),
  key('Db', 'D', -1, 'major', -5),
  key('Am', 'A', 0, 'minor', 0),
  key('Em', 'E', 0, 'minor', 1),
  key('Bm', 'B', 0, 'minor', 2),
  key('F#m', 'F', 1, 'minor', 3),
  key('C#m', 'C', 1, 'minor', 4),
  key('Dm', 'D', 0, 'minor', -1),
  key('Gm', 'G', 0, 'minor', -2),
  key('Cm', 'C', 0, 'minor', -3),
  key('Fm', 'F', 0, 'minor', -4),
  key('G#m', 'G', 1, 'minor', 5),
  key('Bbm', 'B', -1, 'minor', -5),
];

export function keyById(id: string): Key | undefined {
  return KEYS.find((k) => k.id === id);
}

export function accidentalSymbol(alter: number): string {
  return alter > 0 ? '♯'.repeat(alter) : alter < 0 ? '♭'.repeat(-alter) : '';
}

/** One key signature: a major key and its relative minor, offered as one choice ("E major / C♯ minor"). */
export interface KeyPair {
  /** The major key's id. */
  id: string;
  name: string;
  major: Key;
  minor: Key;
}

export const KEY_PAIRS: readonly KeyPair[] = KEYS.filter((k) => k.mode === 'major').map((major) => {
  const minor = KEYS.find((k) => k.mode === 'minor' && k.fifths === major.fifths)!;
  return { id: major.id, name: `${keyName(major)} / ${keyName(minor)}`, major, minor };
});

/** The pair a key belongs to (its major, and relative minor). */
export function keyPairOf(k: Key): KeyPair {
  return KEY_PAIRS.find((p) => p.major.fifths === k.fifths) ?? KEY_PAIRS[0];
}

/** "G major", "F♯ minor". */
export function keyName(k: Key): string {
  return `${k.tonic}${accidentalSymbol(k.tonicAlter)} ${k.mode}`;
}

/** The alteration the key signature gives a letter. */
export function keySignatureAlter(k: Key, letter: Letter): number {
  if (k.fifths > 0) return SHARP_ORDER.slice(0, k.fifths).includes(letter) ? 1 : 0;
  if (k.fifths < 0) return FLAT_ORDER.slice(0, -k.fifths).includes(letter) ? -1 : 0;
  return 0;
}

export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** Diatonic position counting letters from C0, so steps and leaps can be measured. */
export function diatonicIndex(p: Pitch): number {
  return p.octave * 7 + LETTERS.indexOf(p.letter);
}

/** The natural note at a diatonic position (the inverse of `diatonicIndex`). */
export function naturalAt(index: number): Pitch {
  return { letter: LETTERS[mod(index, 7)], alter: 0, octave: Math.floor(index / 7) };
}

export function midi(p: Pitch): number {
  return 12 * (p.octave + 1) + NATURAL_SEMITONES[LETTERS.indexOf(p.letter)] + p.alter;
}

/** "F♯4" — for display and debugging. */
export function pitchName(p: Pitch): string {
  return `${p.letter}${accidentalSymbol(p.alter)}${p.octave}`;
}
