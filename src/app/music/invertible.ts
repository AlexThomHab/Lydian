/**
 * Invertible counterpoint by vertical shifting, after Sergei Taneyev ("Convertible Counterpoint
 * in the Strict Style"): one voice moved against another by an index, Jv, and what then becomes
 * of each interval. Intervals are counted from 0 (0 a unison, 2 a third, 7 an octave, 14 two
 * octaves), so shifting by Jv turns interval i into interval i + Jv. A compound interval
 * (a ninth, a tenth…) follows the rules of the simple interval an octave below it.
 *
 * Ported from the InvertibleCounterpoint tool (MIT licence).
 */

/**
 * What a suspension on an interval allows, from the strictest to the most free (the order
 * matters: two conditions combine to the stricter, or to both at once).
 */
export enum Suspension {
  /** The interval cannot be a suspension. */
  Impossible = 0,
  /** On the downbeat it must be a suspension. */
  MustOnDownbeat = 1,
  /** As a suspension, its note of resolution is a dissonance. */
  ResolvesToDissonance = 2,
  /** As a suspension, its note of resolution is free. */
  ResolvesFreely = 3,
  /** Both: a suspension on the downbeat, resolving to a dissonance. */
  MustOnDownbeatAndResolvesToDissonance = 4,
}

export interface ShiftedInterval {
  /** 0 (unison) to 14 (two octaves). */
  index: number;
  name: string;
  consonant: boolean;
  /** What a suspension in the upper voice allows, before and after the shift together. */
  upper: Suspension;
  /** What a suspension in the lower voice allows. */
  lower: Suspension;
  /** An imperfect consonance (third or sixth) that the shift makes perfect. */
  becomesPerfect?: boolean;
  /** The shift makes it a fourth: careful over the lowest voice. */
  becomesFourth?: boolean;
}

/** The intervals sorted by what the shift does to them. */
export interface Shift {
  /** Consonant before and after. */
  fixedConsonances: ShiftedInterval[];
  /** Dissonant before and after. */
  fixedDissonances: ShiftedInterval[];
  /** Consonant before, dissonant after. */
  variableConsonances: ShiftedInterval[];
  /** Dissonant before, consonant after. */
  variableDissonances: ShiftedInterval[];
}

export type ShiftCategory = keyof Shift;

interface IntervalRule {
  index: number;
  semitones: number;
  name: string;
  consonant: boolean;
  upper: Suspension;
  lower: Suspension;
}

const S = Suspension;
const rule = (index: number, semitones: number, name: string, consonant: boolean, upper: Suspension, lower: Suspension): IntervalRule => ({ index, semitones, name, consonant, upper, lower });

/** The intervals as they stand, and what a suspension on each allows. */
const INTERVALS: readonly IntervalRule[] = [
  rule(0, 0, 'Unison', true, S.ResolvesToDissonance, S.ResolvesToDissonance),
  rule(1, 1, 'Second', false, S.Impossible, S.MustOnDownbeat),
  rule(2, 2, 'Third', true, S.ResolvesToDissonance, S.ResolvesToDissonance),
  rule(3, 3, 'Fourth', false, S.MustOnDownbeat, S.MustOnDownbeat),
  rule(4, 4, 'Fifth', true, S.ResolvesToDissonance, S.ResolvesFreely),
  rule(5, 5, 'Sixth', true, S.ResolvesFreely, S.ResolvesToDissonance),
  rule(6, 6, 'Seventh', false, S.MustOnDownbeat, S.Impossible),
  rule(7, 7, 'Octave', true, S.ResolvesToDissonance, S.ResolvesToDissonance),
];

/** The same intervals with the voices exchanged (a negative shift): the upper and lower treatments swap where they differ. */
const INVERTED: readonly IntervalRule[] = [
  rule(0, 0, 'Unison', true, S.ResolvesToDissonance, S.ResolvesToDissonance),
  rule(1, -1, 'Second', false, S.MustOnDownbeat, S.Impossible),
  rule(2, -2, 'Third', true, S.ResolvesToDissonance, S.ResolvesToDissonance),
  rule(3, -3, 'Fourth', false, S.MustOnDownbeat, S.MustOnDownbeat),
  rule(4, -4, 'Fifth', true, S.ResolvesFreely, S.ResolvesToDissonance),
  rule(5, -5, 'Sixth', true, S.ResolvesToDissonance, S.ResolvesFreely),
  rule(6, -6, 'Seventh', false, S.Impossible, S.MustOnDownbeat),
  rule(7, -7, 'Octave', true, S.ResolvesToDissonance, S.ResolvesToDissonance),
];

/** The names of the intervals from 0 (unison) to 14 (two octaves). */
export const INTERVAL_NAMES = [
  ...INTERVALS.map((i) => i.name),
  'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth',
];

/** An interval's name from its index: "sixth", "tenth", or "17th" beyond two octaves. */
export function intervalName(index: number): string {
  const n = Math.abs(index);
  if (n < INTERVAL_NAMES.length) return INTERVAL_NAMES[n].toLowerCase();
  const ordinal = n + 1;
  const suffix = ordinal % 100 >= 11 && ordinal % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[ordinal % 10] ?? 'th';
  return `${ordinal}${suffix}`;
}

/** The largest interval shown: two octaves. */
export const LARGEST_INTERVAL = 14;

const PERFECT = new Set([0, 4, 7]);
const IMPERFECT = new Set([2, 5]);

/** Two conditions on a suspension together: the stricter, or both where they are of different kinds. */
function stricter(a: Suspension, b: Suspension): Suspension {
  const pair = new Set([a, b]);
  if (pair.has(S.MustOnDownbeat) && pair.has(S.ResolvesToDissonance)) return S.MustOnDownbeatAndResolvesToDissonance;
  return Math.min(a, b);
}

/** What vertical shifting by `jv` does to each interval from the unison to two octaves. */
export function shiftBy(jv: number): Shift {
  const out: Shift = { fixedConsonances: [], fixedDissonances: [], variableConsonances: [], variableDissonances: [] };
  for (let i = 0; i <= LARGEST_INTERVAL; i++) {
    // A compound interval as its simple one (the octave itself stays an octave).
    const before = INTERVALS[i > 7 ? i - 7 : i];
    // Consonant or dissonant after the shift.
    const after = INTERVALS[Math.abs((i + jv) % 7)];
    // The interval it becomes, with its suspension rules (the voices exchanged when Jv is negative).
    const shifted = Math.abs(jv + i);
    const target = { ...(jv < 0 ? INVERTED : INTERVALS)[shifted % 7] };
    // A second reached by a shift beyond the octave must be a suspension on the downbeat.
    if (shifted > 7 && target.name === 'Second') {
      if (jv >= 0) target.upper = S.MustOnDownbeat;
      else target.lower = S.MustOnDownbeat;
    }
    const interval: ShiftedInterval = {
      index: i,
      name: INTERVAL_NAMES[i],
      consonant: before.consonant,
      upper: stricter(before.upper, target.upper),
      lower: stricter(before.lower, target.lower),
    };
    if (before.consonant && after.consonant) {
      interval.becomesPerfect = IMPERFECT.has(before.index) && PERFECT.has(Math.abs(target.semitones));
      out.fixedConsonances.push(interval);
    } else if (!before.consonant && !after.consonant) {
      interval.becomesFourth = target.name === 'Fourth' && jv !== 0;
      out.fixedDissonances.push(interval);
    } else if (before.consonant) {
      interval.becomesFourth = target.name === 'Fourth';
      out.variableConsonances.push(interval);
    } else {
      out.variableDissonances.push(interval);
    }
  }
  return out;
}

/** Every interval of a shift, from the unison up, each with its category. */
export function shiftedIntervals(shift: Shift): (ShiftedInterval & { category: ShiftCategory })[] {
  const all = (Object.keys(shift) as ShiftCategory[]).flatMap((category) => shift[category].map((i) => ({ ...i, category })));
  return all.sort((a, b) => a.index - b.index);
}
