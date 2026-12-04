/**
 * Counterpoint Validator (anchor notes): what the configuration's anchors decide before a note of
 * the subject is written. At each chord both voices strike an anchor together, on the beat, so:
 *
 *   - a dissonance between them cannot be prepared: it fails;
 *   - perfect fifths or octaves on successive chords are parallels the subject cannot avoid;
 *   - unisons, crossing and spacing follow the rules.
 *
 * And the invertible counterpoint the configuration implies, derived rather than imposed: over
 * one chord the second voice has A against the first voice's B, over the next B against A (a
 * statement on). At matching moments the two intervals add up to the same total, so A and B
 * invert at that interval: each consonance comes back as (total − it), and some do not survive.
 *
 * Every check reads the user's counterpoint rules. Pure TypeScript with no Angular dependencies.
 */
import { CounterpointRules } from '../counterpoint-rules';
import { classify } from '../stretto';
import { diatonicIndex, midi, mod, pitchName } from '../theory';
import { Interval, intervalBetween, intervalName, sizeName, withArticle } from './harmony';
import { PlacedAnchor, Unfolded } from './compatibility';

export type AnchorIssueKind = 'dissonance' | 'parallels' | 'unison' | 'crossing' | 'spacing';

export interface AnchorIssue {
  event: number;
  kind: AnchorIssueKind;
  message: string;
}

export interface Vertical {
  event: number;
  /** The second voice from the first (positive: above). */
  interval: Interval;
  consonant: boolean;
}

export interface InvertiblePair {
  /** Interval class (mod 7) in one half. */
  first: number;
  /** The class it comes back as in the other. */
  second: number;
  usable: boolean;
  perfect: boolean;
}

export interface Invertible {
  /** The two intervals' total (letter steps): A and B invert at this interval. */
  sum: number;
  /** Taneyev's index for the same. */
  jv: number;
  /** "the 12th". */
  name: string;
  pairs: InvertiblePair[];
  /** The one class that pairs with itself: the interval wherever the voices keep their distance. */
  selfPair: number;
  /** What it asks of a subject. */
  restrictions: string[];
}

export interface AnchorCounterpoint {
  verticals: Vertical[];
  issues: AnchorIssue[];
  invertible: Invertible | null;
}

const CLASS_NAMES = ['octave', '2nd', '3rd', '4th', '5th', '6th', '7th'];
export const className = (c: number) => CLASS_NAMES[mod(c, 7)];

function consonantKind(kind: ReturnType<typeof classify>, rules: CounterpointRules): boolean {
  // (Two voices: a fourth is always against the lower voice — consonant only as an imperfect consonance.)
  return kind === 'perfect' || kind === 'third' || kind === 'sixth' || (kind === 'fourth' && rules.fourths === 'imperfect');
}

const consonantClass = (c: number, rules: CounterpointRules) => [0, 2, 4, 5].includes(mod(c, 7)) || (mod(c, 7) === 3 && rules.fourths === 'imperfect');

/** What inverting at `sum` letter steps keeps, loses, and asks for. */
export function invertibleAt(sum: number, rules: CounterpointRules): Invertible {
  const size = Math.abs(sum);
  const pairs = [0, 2, 4, 5, ...(rules.fourths === 'imperfect' ? [3] : [])].map((first): InvertiblePair => {
    const second = mod(size - first, 7);
    return { first, second, usable: consonantClass(first, rules) && consonantClass(second, rules), perfect: [0, 4].includes(first) && [0, 4].includes(second) };
  });
  const selfPair = mod(4 * size, 7);
  const restrictions: string[] = [];
  const lost = pairs.filter((p) => !p.usable);
  if (lost.length) {
    restrictions.push(
      `Treat ${lost.map((p) => `${className(p.first)}s`).join(' and ')} as dissonances: ${lost.map((p) => `${withArticle(className(p.first))} comes back as ${withArticle(className(p.second))}`).join(', ')}.`,
    );
  }
  if ([2, 5].includes(selfPair)) restrictions.push(`Where the voices keep their distance across both halves they move in ${className(selfPair)}s — fine, if not too many in a row.`);
  else if ([0, 4].includes(selfPair)) restrictions.push(`Where the voices keep their distance across both halves they move in ${className(selfPair)}s: parallels, so A and B must move differently.`);
  else restrictions.push(`No consonance pairs with itself (it would be ${withArticle(className(selfPair))}): A and B can never move alike.`);
  return { sum, jv: -sum, name: size === 0 ? 'the unison' : `the ${sizeName(size)}`, pairs, selfPair, restrictions };
}

const perfectClass = (semitones: number) => {
  const ic = mod(semitones, 12);
  return ic === 0 || ic === 7 ? ic : null;
};

export function checkAnchors(u: Unfolded, rules: CounterpointRules): AnchorCounterpoint {
  const byEvent = new Map<number, { 1?: PlacedAnchor; 2?: PlacedAnchor }>();
  for (const a of u.anchors) byEvent.set(a.event, { ...byEvent.get(a.event), [a.voice]: a });
  const both = [...byEvent.entries()].filter(([, v]) => v[1] && v[2]).sort((x, y) => x[0] - y[0]) as [number, { 1: PlacedAnchor; 2: PlacedAnchor }][];

  const verticals: Vertical[] = [];
  const issues: AnchorIssue[] = [];
  let upper: 1 | 2 | 0 = 0;
  let prev: { event: number; v1: PlacedAnchor; v2: PlacedAnchor; perfect: number | null } | null = null;
  for (const [event, { 1: v1, 2: v2 }] of both) {
    const interval = intervalBetween(v1.pitch, v2.pitch);
    const [lo, hi] = interval.semitones < 0 || (interval.semitones === 0 && interval.steps < 0) ? [v2, v1] : [v1, v2];
    const kind = classify(lo.pitch, hi.pitch);
    const consonant = consonantKind(kind, rules);
    verticals.push({ event, interval, consonant });
    const where = `Chord ${event + 1}`;
    const pair = `${pitchName(v1.pitch)}–${pitchName(v2.pitch)}`;
    if (!consonant) issues.push({ event, kind: 'dissonance', message: `${where}: the anchors strike ${withArticle(intervalName(interval))} together (${pair}), a dissonance that cannot be prepared.` });
    const unison = interval.semitones === 0 && interval.steps === 0;
    if (unison && rules.unisons === 'forbid') issues.push({ event, kind: 'unison', message: `${where}: both voices on ${pitchName(v1.pitch)}.` });
    if (!unison) {
      const now: 1 | 2 = midi(v2.pitch) > midi(v1.pitch) || (midi(v2.pitch) === midi(v1.pitch) && diatonicIndex(v2.pitch) > diatonicIndex(v1.pitch)) ? 2 : 1;
      if (!upper) upper = now;
      else if (now !== upper && rules.crossing === 'forbid') issues.push({ event, kind: 'crossing', message: `${where}: the voices cross (${pair}).` });
    }
    if (rules.maxSpacing > 0 && Math.abs(interval.steps) > rules.maxSpacing) {
      issues.push({ event, kind: 'spacing', message: `${where}: the voices are ${withArticle(sizeName(interval.steps))} apart, wider than the rules allow.` });
    }
    const pc = kind === 'perfect' ? perfectClass(interval.semitones) : null;
    if (prev && prev.event === event - 1 && pc !== null && pc === prev.perfect && rules.parallelPerfects === 'forbid') {
      const moved = midi(v1.pitch) !== midi(prev.v1.pitch) && midi(v2.pitch) !== midi(prev.v2.pitch);
      if (moved) issues.push({ event, kind: 'parallels', message: `Chords ${event}–${event + 1}: ${pc === 0 ? 'octaves' : 'fifths'} on successive anchors — parallels no subject can avoid.` });
    }
    prev = { event, v1, v2, perfect: pc };
  }

  // The first two overlaps: the second voice's A against the first's B, then its B against the first's next A.
  const [o1, o2] = verticals;
  const invertible = o1 && o2 && o2.event === o1.event + 1 ? invertibleAt(o1.interval.steps + o2.interval.steps, rules) : null;
  return { verticals, issues, invertible };
}
