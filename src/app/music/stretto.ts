/**
 * Stretto: a subject imitated by itself before it has finished. Given a subject, every
 * combination of horizontal displacement (how long after the first entry each later entry
 * begins) and vertical displacement (the diatonic interval it is transposed by) is tried, for
 * two or three voices; the combinations that obey the chosen counterpoint rules
 * (counterpoint-rules.ts) are scored for contrapuntal interest and returned, most complex first.
 *
 * Every pair of voices is judged (crossing, overlapping, unisons, intervals, the treatment of
 * each dissonance, parallel and direct perfects, runs of thirds and sixths), and so is the
 * sound of all the voices together (spacing, tritones judged against the lowest voice, the triads
 * three voices form). The subject's own melody is judged once (leaps), as every entry is it.
 *
 * With three voices the search space is large, so each pair is first judged on its own, with
 * anything a third voice could change given the benefit of the doubt; only combinations whose
 * every pair survives are judged as a whole. Pair results are cached: a pair is the subject
 * against itself, so it recurs across many combinations.
 *
 * Scope: direct imitation (no inversion, augmentation or diminution), two or three voices.
 * Pure TypeScript with no Angular dependencies. Fully deterministic from its inputs.
 */
import { CounterpointRules, DEFAULT_RULES } from './counterpoint-rules';
import type { TimeSignature } from './time-signatures';
import { snapTicks } from './durations';
import { Key, Pitch, diatonicIndex, keySignatureAlter, midi, mod, naturalAt, pitchName } from './theory';

/** A note (or a rest: `pitch` null) of the subject, in order. Tied notes are one note. */
export interface SubjectNote {
  pitch: Pitch | null;
  ticks: number;
}

export interface Subject {
  notes: readonly SubjectNote[];
  key: Key;
  time: TimeSignature;
  /** Where in its bar the subject's first note falls (ticks from the bar line); 0 by default. */
  startTick?: number;
}

/** A note of one entry, placed in time (ticks from the first entry's first note). */
export interface LineNote {
  pitch: Pitch | null;
  start: number;
  ticks: number;
}

/** One entry of the subject: when it comes in, how far it is transposed, and its notes. */
export interface StrettoEntry {
  /** Ticks after the first entry (0 for the first). */
  horizontal: number;
  /** Diatonic steps from the subject as written: positive up, negative down (0 for the first). */
  vertical: number;
  notes: LineNote[];
}

export interface StrettoScore {
  /** 0–100: the weighted sum of the four measures below. */
  total: number;
  /** 0–1: how much of the subject the entries share (closer entries score higher). */
  overlap: number;
  /** 0–1: how many different intervals the voices make with each other. */
  variety: number;
  /** 0–1: suspensions, appoggiaturas and passing dissonances, properly treated. */
  dissonance: number;
  /** 0–1: contrary and oblique motion, and the voices moving at different times. */
  independence: number;
}

export interface Stretto {
  /** The entries in order of entry: the first is the subject as written. */
  entries: StrettoEntry[];
  /** The entries from the top voice down (by average pitch). */
  order: number[];
  score: StrettoScore;
  /** 0–100: how readily it sounds well (entries on strong beats at plain intervals, sparing dissonance, close spacing). */
  accessibility: number;
  suspensions: number;
  appoggiaturas: number;
  passingNotes: number;
}

/** Why a combination was rejected. */
export type RejectReason =
  | 'crossing'
  | 'overlapping'
  | 'unison'
  | 'spacing'
  | 'dissonance'
  | 'parallels'
  | 'direct'
  | 'imperfects'
  | 'harmony'
  | 'noOverlap';

export const REJECT_REASONS: Readonly<Record<RejectReason, string>> = {
  crossing: 'voices crossing',
  overlapping: 'voices overlapping',
  unison: 'unisons',
  spacing: 'voices too far apart',
  dissonance: 'dissonances not prepared or resolved as the rules require',
  parallels: 'parallel fifths or octaves',
  direct: 'direct fifths or octaves',
  imperfects: 'too many thirds or sixths in a row',
  harmony: 'chords the rules do not allow',
  noOverlap: 'entries that never sound together',
};

export interface StrettoSearch {
  /** The strettos that sound best, most accessible first (at most `maxResults`). */
  results: Stretto[];
  /** The most complex strettos, most complex first (at most `maxResults`). */
  mostComplex: Stretto[];
  /** Every combination tried (each entry's horizontal × vertical displacement). */
  evaluated: number;
  /** Combinations that obey the rules. */
  valid: number;
  /** Valid strettos once octave duplicates are merged (before the cut to `maxResults`). */
  distinct: number;
  /** The step between horizontal displacements: the subject's shortest note or rest. */
  grid: number;
  /** How many combinations each rule rejected. */
  rejected: Partial<Record<RejectReason, number>>;
  /** Set when the subject's own melody breaks a melodic rule (then nothing is searched). */
  melody?: string;
}

export interface StrettoOptions {
  /** Two or three voices (default two). */
  voices?: 2 | 3;
  /** The most results to return (default 20). */
  maxResults?: number;
  /** The furthest an entry may be transposed, in diatonic steps either way (default two octaves). */
  maxSteps?: number;
  /** The counterpoint rules (default: the Baroque preset). */
  rules?: CounterpointRules;
}

export const DEFAULT_MAX_RESULTS = 20;
export const DEFAULT_MAX_STEPS = 14;

const EPS = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
/** Unisons and octaves (0) and fifths (7) — the perfect intervals that may not move in parallel. */
const perfectClass = (semitones: number): number | null => {
  const ic = mod(semitones, 12);
  return ic === 0 || ic === 7 ? ic : null;
};

/** The weights of the complexity measures (they sum to 1). */
export const SCORE_WEIGHTS = { overlap: 0.35, variety: 0.2, dissonance: 0.2, independence: 0.25 } as const;

// ---------------------------------------------------------------------------
// Transposition
// ---------------------------------------------------------------------------

/**
 * A pitch moved by diatonic steps within the key: each note takes the key signature's
 * accidental at its new letter, keeping any inflection the original had against its own
 * (a raised leading note stays raised a step from where it lands).
 */
export function transposeDiatonic(p: Pitch, steps: number, key: Key): Pitch {
  const target = naturalAt(diatonicIndex(p) + steps);
  const inflection = p.alter - keySignatureAlter(key, p.letter);
  return { ...target, alter: keySignatureAlter(key, target.letter) + inflection };
}

/** The subject placed from `offset`, transposed by `steps`. */
export function entry(notes: readonly SubjectNote[], offset: number, steps: number, key: Key): LineNote[] {
  let at = offset;
  return notes.map((n) => {
    const out: LineNote = { pitch: n.pitch && (steps ? transposeDiatonic(n.pitch, steps, key) : { ...n.pitch }), start: at, ticks: n.ticks };
    at = snapTicks(at + n.ticks);
    return out;
  });
}

/** The subject without leading or trailing rests. */
export function trimRests(notes: readonly SubjectNote[]): SubjectNote[] {
  let from = 0;
  let to = notes.length;
  while (from < to && !notes[from].pitch) from++;
  while (to > from && !notes[to - 1].pitch) to--;
  return notes.slice(from, to);
}

// ---------------------------------------------------------------------------
// Melody
// ---------------------------------------------------------------------------

const STEP_NAMES = ['unison', '2nd', '3rd', '4th', '5th', '6th', '7th', 'octave', '9th', '10th', '11th', '12th', '13th', '14th', 'double octave'];
const stepName = (steps: number) => STEP_NAMES[steps] ?? `${steps + 1}th`;

/** Why the subject's own melody breaks the rules (leaps), or null. Rests do not break a line. */
export function melodyProblem(notes: readonly SubjectNote[], rules: CounterpointRules): string | null {
  const pitches = notes.filter((n) => n.pitch).map((n) => n.pitch!);
  for (let i = 1; i < pitches.length; i++) {
    const move = diatonicIndex(pitches[i]) - diatonicIndex(pitches[i - 1]);
    const size = Math.abs(move);
    const where = `${pitchName(pitches[i - 1])} to ${pitchName(pitches[i])}`;
    if (rules.maxLeap > 0 && size > rules.maxLeap) {
      return `The subject leaps a ${stepName(size)} (${where}), wider than these rules allow (a ${stepName(rules.maxLeap)}).`;
    }
    if (rules.leapRecovery === 'on' && size >= 3 && i + 1 < pitches.length) {
      const next = diatonicIndex(pitches[i + 1]) - diatonicIndex(pitches[i]);
      if (!(Math.abs(next) === 1 && Math.sign(next) !== Math.sign(move))) {
        return `The subject's leap of a ${stepName(size)} (${where}) is not followed by a step back, as these rules require.`;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Judging the voices against each other
// ---------------------------------------------------------------------------

/** The index of the note (not rest) sounding at `t`, or -1. */
function soundingAt(line: readonly LineNote[], t: number): number {
  for (let i = 0; i < line.length; i++) {
    const n = line[i];
    if (n.pitch !== null && n.start <= t + EPS && t < n.start + n.ticks - EPS) return i;
    if (n.start > t + EPS) break;
  }
  return -1;
}

/** How a note between beats moves through: a passing note, a neighbour (below or above), or neither. */
function stepThrough(line: readonly LineNote[], i: number): 'passing' | 'lower' | 'upper' | null {
  const [before, n, after] = [line[i - 1], line[i], line[i + 1]];
  if (!before?.pitch || !n.pitch || !after?.pitch) return null;
  if (!near(before.start + before.ticks, n.start) || !near(n.start + n.ticks, after.start)) return null;
  const d = diatonicIndex(n.pitch);
  const into = d - diatonicIndex(before.pitch);
  const out = diatonicIndex(after.pitch) - d;
  if (Math.abs(into) !== 1 || Math.abs(out) !== 1) return null;
  if (into === out) return 'passing';
  return into < 0 ? 'lower' : 'upper';
}

/** The note after `i` follows straight on and is a step away (down only, with `downOnly`). */
function resolvesByStep(line: readonly LineNote[], i: number, downOnly: boolean): boolean {
  const n = line[i];
  const next = line[i + 1];
  if (!n.pitch || !next?.pitch || !near(next.start, n.start + n.ticks)) return false;
  const move = diatonicIndex(next.pitch) - diatonicIndex(n.pitch);
  return downOnly ? move === -1 : Math.abs(move) === 1;
}

export type IntervalKind = 'perfect' | 'third' | 'sixth' | 'fourth' | 'tritone' | 'augmented' | 'dissonant';

/** The interval from `low` up to `high`, by letter and by semitone. */
export function classify(low: Pitch, high: Pitch): IntervalKind {
  const s7 = mod(diatonicIndex(high) - diatonicIndex(low), 7);
  const sem = mod(midi(high) - midi(low), 12);
  if ((s7 === 0 && sem === 0) || (s7 === 4 && sem === 7)) return 'perfect';
  if (s7 === 2 && (sem === 3 || sem === 4)) return 'third';
  if (s7 === 5 && (sem === 8 || sem === 9)) return 'sixth';
  if (s7 === 3 && sem === 5) return 'fourth';
  if ((s7 === 3 && sem === 6) || (s7 === 4 && sem === 6)) return 'tritone';
  if ((s7 === 4 && sem === 8) || (s7 === 3 && sem === 4)) return 'augmented';
  return 'dissonant';
}

/** The interval class (by letter) of an imperfect consonance — 3rds (2), 4ths (3, when the rules make them imperfect consonances), 6ths (5) — else 0. */
function imperfectClass(kind: IntervalKind, rules: CounterpointRules): number {
  if (kind === 'third') return 2;
  if (kind === 'sixth') return 5;
  if (kind === 'fourth' && rules.fourths === 'imperfect') return 3;
  return 0;
}

/** A moment when two voices sound together. */
interface PairSonority {
  t: number;
  /** MIDI of the upper and lower voice of the pair. */
  upper: number;
  lower: number;
  /** Diatonic steps between them (mod 7: the interval class by letter). */
  steps: number;
  /** The pair sounded together at the previous moment too, so motion between them counts. */
  continues: boolean;
}

export type Judgement =
  | {
      ok: true;
      /** Each pair's sonorities, in order. */
      pairs: PairSonority[][];
      /** Moments at least two voices sound, and how many of the sounding voices struck there. */
      moments: { sounding: number; struck: number }[];
      suspensions: number;
      appoggiaturas: number;
      passingNotes: number;
    }
  | { ok: false; reason: RejectReason; at: number };

interface PairState {
  /** The voice that is the pair's upper part (from the first moment they differ), or -1. */
  upper: number;
  prev: { t: number; m: number[]; d: number[]; consonant: boolean } | null;
  /** The current run of parallel thirds (2) or sixths (5), and its length. */
  runKind: number;
  run: number;
  sonorities: PairSonority[];
}

/**
 * Two or more lines against each other under the rules. Beats fall every `beatTicks` from the
 * bar line, which is `phase` ticks before time 0 (the subject may begin after the beat).
 *
 * With `pairOnly`, only what the pair decides alone is judged: anything a third voice could
 * change (tritones that the lowest voice or a triad decides, spacing, direct
 * perfects between outer voices) is let through, so a pair that fails here fails in any company.
 */
export function judge(lines: readonly (readonly LineNote[])[], rules: CounterpointRules, beatTicks: number, phase = 0, pairOnly = false): Judgement {
  const n = lines.length;
  const times = [...new Set(lines.flatMap((l) => l.map((x) => x.start)))].sort((a, b) => a - b);
  const pairs: [number, number][] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) pairs.push([a, b]);
  const state: PairState[] = pairs.map(() => ({ upper: -1, prev: null, runKind: 0, run: 0, sonorities: [] }));
  const moments: { sounding: number; struck: number }[] = [];
  let suspensions = 0;
  let appoggiaturas = 0;
  let passingNotes = 0;
  const fail = (reason: RejectReason, at: number): Judgement => ({ ok: false, reason, at });

  for (const t of times) {
    const idx = lines.map((l) => soundingAt(l, t));
    const sounding = idx.map((i, v) => (i >= 0 ? v : -1)).filter((v) => v >= 0);
    if (sounding.length < 2) {
      state.forEach((s) => {
        s.prev = null;
        s.run = 0;
      });
      continue;
    }
    const note = (v: number) => lines[v][idx[v]];
    const m = idx.map((i, v) => (i >= 0 ? midi(lines[v][i].pitch!) : NaN));
    const d = idx.map((i, v) => (i >= 0 ? diatonicIndex(lines[v][i].pitch!) : NaN));
    const strikes = idx.map((i, v) => i >= 0 && near(lines[v][i].start, t));
    const bySound = [...sounding].sort((x, y) => m[x] - m[y] || d[x] - d[y]);
    const lowest = bySound[0];
    const highest = bySound[bySound.length - 1];
    const beats = (t + phase) / beatTicks;
    const onBeat = near(beats, Math.round(beats));
    const full = !pairOnly;
    moments.push({ sounding: sounding.length, struck: sounding.filter((v) => strikes[v]).length });
    let allConsonant = true;
    let chordal = false;

    for (let p = 0; p < pairs.length; p++) {
      const [a, b] = pairs[p];
      const st = state[p];
      if (idx[a] < 0 || idx[b] < 0) {
        st.prev = null;
        st.run = 0;
        continue;
      }
      // Unisons, and which voice is the pair's upper part.
      if (m[a] === m[b] && d[a] === d[b]) {
        if (rules.unisons === 'forbid') return fail('unison', t);
      } else if (st.upper < 0) {
        st.upper = m[a] > m[b] || (m[a] === m[b] && d[a] > d[b]) ? a : b;
      }
      const [u, l] = st.upper === b ? [b, a] : [a, b];
      const crossed = st.upper >= 0 && (m[u] < m[l] || d[u] < d[l]);
      if (crossed && rules.crossing === 'forbid') return fail('crossing', t);
      // Overlapping: moving past the note the other voice has just left.
      if (rules.overlapping === 'forbid' && st.prev && st.upper >= 0) {
        if ((strikes[u] && m[u] < st.prev.m[l]) || (strikes[l] && m[l] > st.prev.m[u])) return fail('overlapping', t);
      }

      const [lo, hi] = m[a] < m[b] || (m[a] === m[b] && d[a] <= d[b]) ? [a, b] : [b, a];
      const kind = classify(note(lo).pitch!, note(hi).pitch!);
      const withBass = lo === lowest;
      let consonant: boolean;
      switch (kind) {
        case 'perfect':
        case 'third':
        case 'sixth':
          consonant = true;
          break;
        case 'fourth':
          // An imperfect consonance anywhere, or else a dissonance.
          consonant = rules.fourths === 'imperfect';
          break;
        case 'tritone':
        case 'augmented': {
          // Consonant only between upper voices, as part of a triad the rules allow (checked below).
          const triad = kind === 'tritone' ? rules.diminishedTriads !== 'forbid' : rules.augmentedTriads === 'allow';
          consonant = triad && (pairOnly || (!withBass && sounding.length >= 3));
          if (consonant && !pairOnly) chordal = true;
          break;
        }
        default:
          consonant = false;
      }

      // Neither voice of the pair moved (a third voice did): nothing new between these two,
      // except that a dissonance still sounding has now reached a beat.
      if (!strikes[a] && !strikes[b]) {
        if (!consonant && onBeat) return fail('dissonance', t);
        if (!consonant) allConsonant = false;
        continue;
      }

      if (!consonant) {
        allConsonant = false;
        if (onBeat) {
          if (rules.accentedDissonance === 'forbid') return fail('dissonance', t);
          let treated = false;
          if (strikes[a] !== strikes[b]) {
            // A suspension: one voice held over (from a consonance), the other moving against it.
            const held = strikes[a] ? b : a;
            const h = note(held);
            const prepared = rules.suspensionPreparation === 'optional' || (st.prev !== null && st.prev.consonant && st.prev.t >= h.start - EPS);
            if (prepared && resolvesByStep(lines[held], idx[held], rules.suspensionResolution === 'down')) {
              suspensions++;
              treated = true;
            }
          }
          if (!treated && rules.accentedDissonance === 'suspensionAndAppoggiatura') {
            const struck = [a, b].find((v) => strikes[v] && resolvesByStep(lines[v], idx[v], false));
            if (struck !== undefined) {
              appoggiaturas++;
              treated = true;
            }
          }
          if (!treated) return fail('dissonance', t);
        } else {
          // Between beats: every voice that moves here moves through by step.
          for (const v of [a, b]) {
            if (!strikes[v]) continue;
            const how = stepThrough(lines[v], idx[v]);
            const allowed =
              (how === 'passing' && rules.passingNotes === 'allow') ||
              (how === 'lower' && rules.neighbourNotes !== 'forbid') ||
              (how === 'upper' && rules.neighbourNotes === 'both');
            if (!allowed) return fail('dissonance', t);
          }
          passingNotes++;
        }
      }

      if (st.prev) {
        const prev = st.prev;
        const movedA = m[a] !== prev.m[a];
        const movedB = m[b] !== prev.m[b];
        const pc = perfectClass(m[a] - m[b]);
        if (rules.parallelPerfects === 'forbid' && pc !== null && kind === 'perfect' && pc === perfectClass(prev.m[a] - prev.m[b]) && movedA && movedB) {
          return fail('parallels', t);
        }
        // Direct fifths and octaves: similar motion into one, the upper voice leaping.
        if (kind === 'perfect' && movedA && movedB && pc !== perfectClass(prev.m[a] - prev.m[b])) {
          const similar = Math.sign(m[a] - prev.m[a]) === Math.sign(m[b] - prev.m[b]);
          const leaps = Math.abs(d[hi] - prev.d[hi]) > 1;
          const outer = hi === highest && lo === lowest;
          if (similar && leaps && (rules.directPerfects === 'forbid' || (rules.directPerfects === 'outer' && full && outer))) return fail('direct', t);
        }
        // Runs of parallel thirds or sixths (or fourths, as imperfect consonances).
        const imperfect = imperfectClass(kind, rules);
        if (imperfect && imperfect === st.runKind && movedA && movedB && Math.sign(m[a] - prev.m[a]) === Math.sign(m[b] - prev.m[b])) st.run++;
        else st.run = imperfect ? 1 : 0;
        st.runKind = imperfect;
        if (rules.consecutiveImperfects > 0 && st.run > rules.consecutiveImperfects) return fail('imperfects', t);
      } else {
        st.runKind = imperfectClass(kind, rules);
        st.run = st.runKind ? 1 : 0;
      }

      st.sonorities.push({ t, upper: m[hi], lower: m[lo], steps: mod(d[hi] - d[lo], 7), continues: st.prev !== null });
      st.prev = { t, m: [...m], d: [...d], consonant };
    }

    if (!full) continue;
    // All the voices together: spacing between neighbours, and the triad three voices make.
    if (rules.maxSpacing > 0) {
      for (let i = 1; i < bySound.length; i++) {
        if (d[bySound[i]] - d[bySound[i - 1]] > rules.maxSpacing) return fail('spacing', t);
      }
    }
    if (sounding.length >= 3 && allConsonant) {
      const chord = bySound.map((v) => note(v).pitch!);
      // (A tritone or augmented fifth between upper voices is only consonant inside its triad.)
      if (formationProblem(chord, rules) || (chordal && !isAlteredTriad(chord))) return fail('harmony', t);
    }
  }

  if (!moments.length) return fail('noOverlap', 0);
  return { ok: true, pairs: state.map((s) => s.sonorities), moments, suspensions, appoggiaturas, passingNotes };
}

/** The triad some pitches form (lowest first): its root's position in the list, the bass's chord member, its quality. */
function triadOf(pitches: readonly Pitch[]): { member: 0 | 2 | 4; quality: 'major' | 'minor' | 'diminished' | 'augmented' | 'other' } | null {
  for (const root of pitches) {
    const r = diatonicIndex(root);
    const members = pitches.map((p) => mod(diatonicIndex(p) - r, 7));
    if (!members.every((x) => x === 0 || x === 2 || x === 4)) continue;
    const third = pitches.find((p) => mod(diatonicIndex(p) - r, 7) === 2);
    const fifth = pitches.find((p) => mod(diatonicIndex(p) - r, 7) === 4);
    const t = third ? mod(midi(third) - midi(root), 12) : null;
    const f = fifth ? mod(midi(fifth) - midi(root), 12) : null;
    let quality: 'major' | 'minor' | 'diminished' | 'augmented' | 'other' = 'other';
    if (t === 4 && (f === 7 || f === null)) quality = 'major';
    else if (t === 3 && (f === 7 || f === null)) quality = 'minor';
    else if (t === 3 && f === 6) quality = 'diminished';
    else if (t === 4 && f === 8) quality = 'augmented';
    else if (t === null && f === 7) quality = 'major';
    return { member: members[0] as 0 | 2 | 4, quality };
  }
  return null;
}

const isAlteredTriad = (pitches: readonly Pitch[]) => {
  const t = triadOf(pitches);
  return !!t && (t.quality === 'diminished' || t.quality === 'augmented');
};

/** Why the triad these pitches (lowest first) form is not allowed, or null. */
function formationProblem(pitches: readonly Pitch[], rules: CounterpointRules): string | null {
  const t = triadOf(pitches);
  if (!t) return null;
  if (t.quality === 'diminished') {
    if (rules.diminishedTriads === 'forbid') return 'diminished triad';
    if (rules.diminishedTriads === 'firstInversion' && t.member !== 2) return 'diminished triad not in first inversion';
  }
  if (t.quality === 'augmented' && rules.augmentedTriads === 'forbid') return 'augmented triad';
  return null;
}

// ---------------------------------------------------------------------------
// Complexity
// ---------------------------------------------------------------------------

/**
 * How contrapuntally rich a valid stretto is, from 0 to 100: overlap (how closely the entries
 * follow each other), variety (distinct intervals between voices), dissonance treatment
 * (suspensions and appoggiaturas count double passing notes) and independence (contrary and
 * oblique motion, and the voices moving at different moments).
 *
 * It follows the rules' classification of intervals: only what the judge treated as a
 * dissonance counts towards dissonance treatment (a perfect fourth classed as an imperfect
 * consonance is not one), and parallel motion in any imperfect consonance scores as parallel.
 */
export function complexity(
  subjectLength: number,
  horizontals: readonly number[],
  j: Extract<Judgement, { ok: true }>,
): StrettoScore {
  const voices = horizontals.length;
  let overlapSum = 0;
  let pairCount = 0;
  for (let a = 0; a < voices; a++) {
    for (let b = a + 1; b < voices; b++) {
      overlapSum += Math.max(0, (subjectLength - Math.abs(horizontals[b] - horizontals[a])) / subjectLength);
      pairCount++;
    }
  }
  const overlap = overlapSum / pairCount;
  const intervals = new Set(j.pairs.flatMap((ps) => ps.map((s) => s.steps)));
  const variety = Math.min(1, intervals.size / 5);
  const dissonance = Math.min(1, (2 * (j.suspensions + j.appoggiaturas) + j.passingNotes) / (4 * (voices - 1)));

  let motion = 0;
  let moves = 0;
  for (const ps of j.pairs) {
    ps.forEach((s, i) => {
      const p = ps[i - 1];
      if (!p || !s.continues) return;
      const du = s.upper - p.upper;
      const dl = s.lower - p.lower;
      if (!du && !dl) return;
      moves++;
      if (!du || !dl) motion += 0.75; // oblique
      else if (Math.sign(du) !== Math.sign(dl)) motion += 1; // contrary
      else if (s.upper - s.lower === p.upper - p.lower) motion += 0.1; // parallel
      else motion += 0.4; // similar
    });
  }
  const motionScore = moves ? motion / moves : 0.5;
  const staggered = j.moments.filter((x) => x.struck < x.sounding).length;
  const rhythm = j.moments.length ? staggered / j.moments.length : 0;
  const independence = 0.6 * motionScore + 0.4 * rhythm;

  const w = SCORE_WEIGHTS;
  const total = Math.round(1000 * (w.overlap * overlap + w.variety * variety + w.dissonance * dissonance + w.independence * independence)) / 10;
  return { total, overlap, variety, dissonance, independence };
}

// ---------------------------------------------------------------------------
// Accessibility
// ---------------------------------------------------------------------------

/** The weights of the accessibility measures (they sum to 1). */
export const ACCESSIBILITY_WEIGHTS = { metre: 0.35, overlap: 0.25, interval: 0.2, dissonance: 0.1, spacing: 0.1 } as const;

/** How plainly an entry falls in the bar: on the bar line best, then a strong beat, a beat, half a beat; off the beat worst. */
export function entryMetre(start: number, time: TimeSignature): number {
  const inBar = mod(start, time.barTicks);
  if (near(inBar, 0) || near(inBar, time.barTicks)) return 1;
  if (time.strongTicks.some((t) => near(inBar, t))) return 0.85;
  const beats = inBar / time.beatTicks;
  if (near(beats, Math.round(beats))) return 0.7;
  if (near(beats * 2, Math.round(beats * 2))) return 0.3;
  return 0;
}

/** How familiar an entry's interval is: the octave and unison, then the 5th and 4th (the answer's), the 3rds and 6ths, the 2nds and 7ths. */
export function entryInterval(steps: number): number {
  return [1, 0.2, 0.6, 0.9, 0.95, 0.6, 0.2][mod(steps, 7)];
}

/**
 * How readily a valid stretto sounds well, from 0 to 100 — the opposite end from complexity:
 * entries on the bar line or a strong beat rather than off it, at the octave, 5th or 4th rather
 * than a 2nd or 7th, few passing dissonances and appoggiaturas (suspensions are no cost), and the
 * voices kept close. It must still be a stretto: entries that overlap the subject by less than half
 * (`overlap`, from complexity) count for less.
 */
export function accessibility(
  entries: readonly { h: number; v: number }[],
  time: TimeSignature,
  phase: number,
  j: Extract<Judgement, { ok: true }>,
  overlap: number,
): number {
  const later = entries.slice(1);
  const avg = (f: (e: { h: number; v: number }) => number) => later.reduce((a, e) => a + f(e), 0) / later.length;
  const metre = avg((e) => entryMetre(phase + e.h, time));
  const interval = avg((e) => entryInterval(e.v));
  const dissonance = 1 - Math.min(1, (j.passingNotes + 2 * j.appoggiaturas) / (8 * later.length));
  const spacing = 1 - Math.min(1, avg((e) => Math.abs(e.v)) / 14);
  const w = ACCESSIBILITY_WEIGHTS;
  const together = Math.min(1, 2 * overlap);
  return Math.round(1000 * (w.metre * metre + w.overlap * together + w.interval * interval + w.dissonance * dissonance + w.spacing * spacing)) / 10;
}

// ---------------------------------------------------------------------------
// The search
// ---------------------------------------------------------------------------

/**
 * The search, step by step: yields its progress (0–1) as it goes, and returns the result.
 * `findStrettos` runs it at once; `findStrettosAsync` runs it in slices so the page stays responsive.
 */
export function* strettoSearch(subject: Subject, options: StrettoOptions = {}): Generator<number, StrettoSearch> {
  const voices = options.voices ?? 2;
  const maxResults = options.maxResults ?? DEFAULT_MAX_RESULTS;
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
  const rules = options.rules ?? DEFAULT_RULES;
  const { key, time } = subject;
  const phase = subject.startTick ?? 0;
  const notes = trimRests(subject.notes);
  const rejected: Partial<Record<RejectReason, number>> = {};
  const reject = (r: RejectReason) => (rejected[r] = (rejected[r] ?? 0) + 1);
  const empty = (grid = 0, melody?: string): StrettoSearch => ({ results: [], mostComplex: [], evaluated: 0, valid: 0, distinct: 0, grid, rejected, ...(melody ? { melody } : {}) });
  if (notes.filter((x) => x.pitch).length < 2) return empty();

  const length = snapTicks(notes.reduce((a, x) => a + x.ticks, 0));
  const grid = Math.min(...notes.map((x) => x.ticks));
  const melody = melodyProblem(notes, rules);
  if (melody) return empty(grid, melody);

  const horizontals: number[] = [];
  for (let h = grid; h < length - EPS; h = snapTicks(h + grid)) horizontals.push(h);
  const verticals = Array.from({ length: 2 * maxSteps + 1 }, (_, i) => i - maxSteps);

  const entries = new Map<string, LineNote[]>();
  const entryAt = (h: number, v: number) => {
    const k = `${h}|${v}`;
    let e = entries.get(k);
    if (!e) entries.set(k, (e = entry(notes, h, v, key)));
    return e;
  };
  // A pair judged alone (cached): the subject at (h1, v1) against itself at (h2, v2).
  const pairCache = new Map<string, RejectReason | null>();
  const pairVerdict = (h1: number, v1: number, h2: number, v2: number): RejectReason | null => {
    const k = `${h2 - h1}|${v1}|${v2}|${mod(phase + h1, time.beatTicks)}`;
    let r = pairCache.get(k);
    if (r === undefined) {
      const j = judge([entryAt(0, v1), entryAt(h2 - h1, v2)], rules, time.beatTicks, mod(phase + h1, time.beatTicks), true);
      pairCache.set(k, (r = j.ok ? null : j.reason));
    }
    return r;
  };

  const valid: Stretto[] = [];
  let evaluated = 0;
  const consider = (placement: { h: number; v: number }[]) => {
    const lines = placement.map((p) => entryAt(p.h, p.v));
    const j = judge(lines, rules, time.beatTicks, phase);
    if (!j.ok) {
      reject(j.reason);
      return;
    }
    const mean = (l: LineNote[]) => {
      const ps = l.filter((x) => x.pitch);
      return ps.reduce((a, x) => a + midi(x.pitch!), 0) / ps.length;
    };
    const score = complexity(length, placement.map((p) => p.h), j);
    const order = placement.map((_, i) => i).sort((a, b) => mean(lines[b]) - mean(lines[a]) || a - b);
    valid.push({
      entries: placement.map((p, i) => ({ horizontal: p.h, vertical: p.v, notes: lines[i] })),
      order,
      score,
      accessibility: accessibility(placement, time, phase, j, score.overlap),
      suspensions: j.suspensions,
      appoggiaturas: j.appoggiaturas,
      passingNotes: j.passingNotes,
    });
  };

  if (voices === 2) {
    for (let i = 0; i < horizontals.length; i++) {
      for (const v of verticals) {
        evaluated++;
        consider([{ h: 0, v: 0 }, { h: horizontals[i], v }]);
      }
      yield (i + 1) / horizontals.length;
    }
  } else {
    const total = (horizontals.length * (horizontals.length - 1)) / 2;
    let done = 0;
    for (let i = 0; i < horizontals.length; i++) {
      for (let k = i + 1; k < horizontals.length; k++) {
        const [h2, h3] = [horizontals[i], horizontals[k]];
        for (const v2 of verticals) {
          const first = pairVerdict(0, 0, h2, v2);
          if (first && first !== 'noOverlap') {
            evaluated += verticals.length;
            rejected[first] = (rejected[first] ?? 0) + verticals.length;
            continue;
          }
          for (const v3 of verticals) {
            evaluated++;
            const pairProblem = pairVerdict(0, 0, h3, v3) ?? pairVerdict(h2, v2, h3, v3);
            // (A pair that never sounds together is fine while each entry meets another.)
            if (pairProblem && pairProblem !== 'noOverlap') {
              reject(pairProblem);
              continue;
            }
            consider([{ h: 0, v: 0 }, { h: h2, v: v2 }, { h: h3, v: v3 }]);
          }
        }
        yield ++done / total;
      }
    }
  }

  // Octave duplicates: the same entry times and interval classes, the same voice on top — keep the closest spacing.
  const byKey = new Map<string, Stretto>();
  const spread = (s: Stretto) => s.entries.reduce((a, e) => a + Math.abs(e.vertical), 0);
  for (const s of valid) {
    const k = `${s.entries.map((e) => `${e.horizontal}:${mod(e.vertical, 7)}`).join(',')}|${s.order.join('')}`;
    const kept = byKey.get(k);
    if (!kept || spread(s) < spread(kept)) byKey.set(k, s);
  }
  const sumH = (s: Stretto) => s.entries.reduce((a, e) => a + e.horizontal, 0);
  const tieBreak = (a: Stretto, b: Stretto) =>
    sumH(a) - sumH(b) || spread(a) - spread(b) || b.entries.map((e) => e.vertical).join().localeCompare(a.entries.map((e) => e.vertical).join());
  const all = [...byKey.values()];
  const mostComplex = [...all].sort((a, b) => b.score.total - a.score.total || tieBreak(a, b)).slice(0, maxResults);
  const results = all.sort((a, b) => b.accessibility - a.accessibility || a.score.total - b.score.total || tieBreak(a, b)).slice(0, maxResults);
  return { results, mostComplex, evaluated, valid: valid.length, distinct: all.length, grid, rejected };
}

/** Every stretto of the subject with itself, at once. */
export function findStrettos(subject: Subject, options: StrettoOptions = {}): StrettoSearch {
  const run = strettoSearch(subject, options);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

/**
 * The same search in slices of a few milliseconds, yielding to the page between them, with
 * progress reports and cancelling (an aborted search rejects with an AbortError).
 */
export async function findStrettosAsync(
  subject: Subject,
  options: StrettoOptions = {},
  control: { onProgress?: (fraction: number) => void; signal?: AbortSignal; sliceMs?: number } = {},
): Promise<StrettoSearch> {
  const run = strettoSearch(subject, options);
  const slice = control.sliceMs ?? 12;
  for (;;) {
    const until = Date.now() + slice;
    let step = run.next();
    while (!step.done && Date.now() < until) step = run.next();
    if (step.done) return step.value;
    control.onProgress?.(step.value);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (control.signal?.aborted) throw new DOMException('Search cancelled', 'AbortError');
  }
}

// ---------------------------------------------------------------------------
// Describing a stretto
// ---------------------------------------------------------------------------

/** "at the 5th above", "at the octave below", "at the unison". */
export function describeVertical(steps: number): string {
  const size = Math.abs(steps);
  if (size === 0) return 'at the unison';
  return `at the ${stepName(size)} ${steps > 0 ? 'above' : 'below'}`;
}

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };

/** "after 2 beats", "after 1½ beats", "after 1 bar". */
export function describeHorizontal(ticks: number, time: TimeSignature): string {
  if (near(ticks, time.barTicks)) return 'after 1 bar';
  const beats = ticks / time.beatTicks;
  const whole = Math.floor(beats + EPS);
  const frac = FRACTIONS[String(Math.round((beats - whole) * 100) / 100)];
  const amount = frac ? `${whole || ''}${frac}` : near(beats, whole) ? String(whole) : beats.toFixed(2).replace(/0+$/, '');
  return `after ${amount} beat${beats > 1 + EPS ? 's' : ''}`;
}
