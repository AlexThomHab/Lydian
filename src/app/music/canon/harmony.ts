/**
 * The harmonic vocabulary of the canonic sequence engine: scales, spelled intervals, and chords
 * (triads and sevenths of any quality) as spelled pitch classes with their chord members.
 *
 * Pure TypeScript with no Angular dependencies.
 */
import { Key, LETTERS, Letter, Pitch, accidentalSymbol, diatonicIndex, keySignatureAlter, midi, mod, naturalAt } from '../theory';

// ---------------------------------------------------------------------------
// Scales
// ---------------------------------------------------------------------------

export type ScaleId = 'major' | 'naturalMinor' | 'harmonicMinor' | 'melodicMinor';

export const SCALES: readonly { id: ScaleId; name: string; mode: Key['mode'] }[] = [
  { id: 'major', name: 'Major', mode: 'major' },
  { id: 'naturalMinor', name: 'Natural minor', mode: 'minor' },
  { id: 'harmonicMinor', name: 'Harmonic minor', mode: 'minor' },
  { id: 'melodicMinor', name: 'Melodic minor', mode: 'minor' },
];

/** The alteration the scale gives a letter: the key signature, with the minor scales' raised 6th and 7th. */
export function scaleAlter(key: Key, scale: ScaleId, letter: Letter): number {
  const degree = mod(LETTERS.indexOf(letter) - LETTERS.indexOf(key.tonic), 7);
  let alter = keySignatureAlter(key, letter);
  if ((scale === 'harmonicMinor' || scale === 'melodicMinor') && degree === 6) alter += 1;
  if (scale === 'melodicMinor' && degree === 5) alter += 1;
  return alter;
}

/** A pitch moved by scale steps: it takes the scale's alteration at its new letter, keeping any inflection it had against the scale. */
export function transposeInScale(p: Pitch, steps: number, key: Key, scale: ScaleId): Pitch {
  const target = naturalAt(diatonicIndex(p) + steps);
  return { ...target, alter: scaleAlter(key, scale, target.letter) + (p.alter - scaleAlter(key, scale, p.letter)) };
}

// ---------------------------------------------------------------------------
// Intervals
// ---------------------------------------------------------------------------

/** A signed, spelled interval: letter steps and semitones (both negative going down). */
export interface Interval {
  steps: number;
  semitones: number;
}

export const intervalBetween = (from: Pitch, to: Pitch): Interval => ({ steps: diatonicIndex(to) - diatonicIndex(from), semitones: midi(to) - midi(from) });

/** A pitch moved by an exact interval (spelled by its letter steps). */
export function transposeBy(p: Pitch, i: Interval): Pitch {
  const target = naturalAt(diatonicIndex(p) + i.steps);
  return { ...target, alter: midi(p) + i.semitones - midi(target) };
}

const NUMBERS = ['unison', '2nd', '3rd', '4th', '5th', '6th', '7th', 'octave', '9th', '10th', '11th', '12th', '13th', '14th', 'double octave'];
const PERFECT_BASE: Record<number, number> = { 0: 0, 3: 5, 4: 7 };
const MAJOR_BASE: Record<number, number> = { 1: 2, 2: 4, 5: 9, 6: 11 };

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** "unison", "6th", "12th" — the size alone, by letter steps (either way). */
export function sizeName(steps: number): string {
  const n = Math.abs(steps);
  return NUMBERS[n] ?? ordinal(n + 1);
}

/** "major 6th", "perfect 4th", "diminished 5th", "octave" — the interval's size and quality (either way). */
export function intervalName(i: Interval): string {
  const sign = i.steps < 0 || (i.steps === 0 && i.semitones < 0) ? -1 : 1;
  const n = Math.abs(i.steps);
  const s = i.semitones * sign;
  const c = n % 7;
  const base = s - 12 * Math.floor(n / 7);
  let quality: string;
  if (c in PERFECT_BASE) {
    const d = base - PERFECT_BASE[c];
    quality = d === 0 ? 'perfect' : d > 0 ? (d === 1 ? 'augmented' : 'doubly augmented') : d === -1 ? 'diminished' : 'doubly diminished';
  } else {
    const d = base - MAJOR_BASE[c];
    quality = d === 0 ? 'major' : d === -1 ? 'minor' : d === 1 ? 'augmented' : d === -2 ? 'diminished' : d > 0 ? 'doubly augmented' : 'doubly diminished';
  }
  const size = sizeName(n);
  if (quality === 'perfect' && (n === 0 || n % 7 === 0)) return size;
  return `${quality} ${size}`;
}

/** "an octave", "a major 6th", "an augmented 4th". */
export function withArticle(name: string): string {
  return `${/^(augmented|octave|8|11|18)/.test(name) ? 'an' : 'a'} ${name}`;
}

/** "up a perfect 4th", "down a major 2nd", "a unison". */
export function describeMove(i: Interval): string {
  if (i.steps === 0 && i.semitones === 0) return 'a unison';
  const up = i.steps > 0 || (i.steps === 0 && i.semitones > 0);
  return `${up ? 'up' : 'down'} ${withArticle(intervalName(i))}`;
}

// ---------------------------------------------------------------------------
// Chords
// ---------------------------------------------------------------------------

export type ChordQuality = 'major' | 'minor' | 'diminished' | 'augmented' | 'dominant7' | 'major7' | 'minor7' | 'halfDiminished7' | 'diminished7';

export const QUALITIES: Readonly<Record<ChordQuality, { name: string; suffix: string; semitones: readonly number[] }>> = {
  major: { name: 'Major', suffix: '', semitones: [0, 4, 7] },
  minor: { name: 'Minor', suffix: 'm', semitones: [0, 3, 7] },
  diminished: { name: 'Diminished', suffix: 'dim', semitones: [0, 3, 6] },
  augmented: { name: 'Augmented', suffix: 'aug', semitones: [0, 4, 8] },
  dominant7: { name: 'Dominant 7th', suffix: '7', semitones: [0, 4, 7, 10] },
  major7: { name: 'Major 7th', suffix: 'maj7', semitones: [0, 4, 7, 11] },
  minor7: { name: 'Minor 7th', suffix: 'm7', semitones: [0, 3, 7, 10] },
  halfDiminished7: { name: 'Half-diminished 7th', suffix: 'm7♭5', semitones: [0, 3, 6, 10] },
  diminished7: { name: 'Diminished 7th', suffix: 'dim7', semitones: [0, 3, 6, 9] },
};
export const QUALITY_IDS = Object.keys(QUALITIES) as ChordQuality[];

/** A note name without octave. */
export interface PitchClass {
  letter: Letter;
  alter: number;
}

/** A chord member: 0 root, 2 third, 4 fifth, 6 seventh. */
export type Member = 0 | 2 | 4 | 6;

export interface ChordTone extends PitchClass {
  member: Member;
}

export interface Chord {
  root: PitchClass;
  /** null when its tones make no quality in QUALITIES (it is then named by its notes). */
  quality: ChordQuality | null;
  tones: ChordTone[];
}

const MEMBER_NAMES: Record<Member, string> = { 0: 'root', 2: '3rd', 4: '5th', 6: '7th' };
export const memberName = (m: Member) => MEMBER_NAMES[m];

export const pitchClassName = (p: PitchClass) => `${p.letter}${accidentalSymbol(p.alter)}`;
export const samePitchClass = (a: PitchClass, b: PitchClass) => a.letter === b.letter && a.alter === b.alter;

const at4 = (p: PitchClass): Pitch => ({ ...p, octave: 4 });

/** A chord of a quality on a root, spelled in thirds. */
export function buildChord(root: PitchClass, quality: ChordQuality): Chord {
  const r = at4(root);
  const tones = QUALITIES[quality].semitones.map((semitones, i): ChordTone => {
    const p = transposeBy(r, { steps: 2 * i, semitones });
    return { letter: p.letter, alter: p.alter, member: (2 * i) as Member };
  });
  return { root: { ...root }, quality, tones };
}

/** The quality some tones (root first, stacked in thirds) make, or null. */
function qualityOf(tones: readonly ChordTone[]): ChordQuality | null {
  const r = midi(at4(tones[0]));
  const semis = tones.map((t) => mod(midi(at4(t)) - r, 12));
  return QUALITY_IDS.find((q) => QUALITIES[q].semitones.length === semis.length && QUALITIES[q].semitones.every((s, i) => s === semis[i])) ?? null;
}

function fromTones(tones: ChordTone[]): Chord {
  return { root: { letter: tones[0].letter, alter: tones[0].alter }, quality: qualityOf(tones), tones };
}

/**
 * The chord some notes make: the one root from which every other note is a 3rd, 5th or 7th
 * (each at most once), or null when they are not a chord in thirds. Incomplete chords (no 5th,
 * say) are recognised, with no quality unless their notes decide it.
 */
export function identifyChord(notes: readonly PitchClass[]): Chord | null {
  const distinct = notes.filter((n, i) => notes.findIndex((m) => samePitchClass(m, n)) === i);
  if (distinct.length < 2) return null;
  for (const root of distinct) {
    const r = LETTERS.indexOf(root.letter);
    const members = distinct.map((n) => mod(LETTERS.indexOf(n.letter) - r, 7));
    if (!members.every((m) => m % 2 === 0) || new Set(members).size !== members.length) continue;
    const tones = distinct.map((n, i): ChordTone => ({ letter: n.letter, alter: n.alter, member: members[i] as Member })).sort((a, b) => a.member - b.member);
    const complete = tones.length >= 3 && tones[1].member === 2 && tones[2].member === 4;
    return complete ? fromTones(tones) : { root: { ...root }, quality: null, tones };
  }
  return null;
}

/** "C", "Bdim", "G7", "F♯m7♭5" — or the notes, for a chord with no named quality. */
export function chordName(c: Chord): string {
  if (c.quality) return pitchClassName(c.root) + QUALITIES[c.quality].suffix;
  return `[${c.tones.map(pitchClassName).join(' ')}]`;
}

/** The scale's own triad (or seventh chord) on a degree (0 = the tonic). */
export function diatonicChord(key: Key, scale: ScaleId, degree: number, seventh = false): Chord {
  const tonic = naturalAt(LETTERS.indexOf(key.tonic) + 28);
  const tones = (seventh ? [0, 2, 4, 6] : [0, 2, 4]).map((m): ChordTone => {
    const p = naturalAt(diatonicIndex(tonic) + mod(degree, 7) + m);
    return { letter: p.letter, alter: scaleAlter(key, scale, p.letter), member: m as Member };
  });
  return fromTones(tones);
}

/** A chord moved by scale steps: each tone follows the scale, so the quality adjusts to it. */
export function transposeChordInScale(c: Chord, steps: number, key: Key, scale: ScaleId): Chord {
  return fromTones(c.tones.map((t) => ({ ...pc(transposeInScale(at4(t), steps, key, scale)), member: t.member })));
}

/** A chord moved by an exact interval: its quality is kept. */
export function transposeChordBy(c: Chord, i: Interval): Chord {
  return fromTones(c.tones.map((t) => ({ ...pc(transposeBy(at4(t), i)), member: t.member })));
}

const pc = (p: Pitch): PitchClass => ({ letter: p.letter, alter: p.alter });

/** The chord member a pitch is (any octave), or undefined. */
export function memberOf(c: Chord, p: PitchClass): Member | undefined {
  return c.tones.find((t) => samePitchClass(t, p))?.member;
}

/** Every pitch of the chord between two diatonic positions (inclusive), lowest first. */
export function chordPitches(c: Chord, low: number, high: number): { pitch: Pitch; member: Member }[] {
  const out: { pitch: Pitch; member: Member }[] = [];
  for (let d = low; d <= high; d++) {
    const n = naturalAt(d);
    for (const t of c.tones) if (t.letter === n.letter) out.push({ pitch: { ...n, alter: t.alter }, member: t.member });
  }
  return out;
}

/** The interval from one root up to the next, spelled, with the letter steps nearest `expectedSteps`. */
export function rootMotion(from: Chord, to: Chord, expectedSteps: number): Interval {
  const letters = mod(LETTERS.indexOf(to.root.letter) - LETTERS.indexOf(from.root.letter), 7);
  const steps = letters + 7 * Math.round((expectedSteps - letters) / 7);
  const a = at4(from.root);
  const target = naturalAt(diatonicIndex(a) + steps);
  return { steps, semitones: midi({ ...target, alter: to.root.alter }) - midi(a) };
}
