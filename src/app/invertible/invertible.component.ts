import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { INTERVAL_NAMES, LARGEST_INTERVAL, intervalName, ShiftCategory, ShiftedInterval, Suspension, shiftBy, shiftedIntervals } from '../music/invertible';
import { VOICE_COLOURS } from '../music/voices';

/** A suspension rule as Taneyev writes it, and in words. */
const SIGNS: Record<Suspension, { sign: string; words: string }> = {
  [Suspension.Impossible]: { sign: '(–)', words: 'cannot be a suspension' },
  [Suspension.MustOnDownbeat]: { sign: '–', words: 'on the downbeat, must be a suspension' },
  [Suspension.ResolvesToDissonance]: { sign: '×', words: 'as a suspension, resolves to a dissonance' },
  [Suspension.ResolvesFreely]: { sign: '—', words: 'as a suspension, its resolution is free' },
  [Suspension.MustOnDownbeatAndResolvesToDissonance]: { sign: '–×', words: 'on the downbeat, a suspension resolving to a dissonance' },
};

/** Each category: its name, and what it means. */
const CATEGORIES: Record<ShiftCategory, { name: string; meaning: string }> = {
  fixedConsonances: { name: 'Fixed consonance', meaning: 'consonant before and after the shift' },
  fixedDissonances: { name: 'Fixed dissonance', meaning: 'dissonant before and after the shift' },
  variableConsonances: { name: 'Variable consonance', meaning: 'consonant, but dissonant after the shift' },
  variableDissonances: { name: 'Variable dissonance', meaning: 'dissonant, but consonant after the shift' },
};

const ROMAN = ['I', 'II', 'III'];

/** How intervals are numbered: Taneyev's from 0 (0 a unison, 7 an octave), or the usual from 1 (1 a unison, 8 an octave). */
export type Numbering = 'taneyev' | 'standard';
const NUMBERING_KEY = 'invertible-numbering';
const offsetOf = (n: Numbering) => (n === 'standard' ? 1 : 0);

interface Cell {
  index: number;
  /** The number shown, in the chosen numbering. */
  number: number;
  name: string;
  category: ShiftCategory;
  categoryName: string;
  upper: { sign: string; words: string };
  lower: { sign: string; words: string };
  becomesPerfect: boolean;
  becomesFourth: boolean;
  label: string;
  /** Shown when the interval is clicked: what the shift makes of it, and what follows. */
  detail: { title: string; lines: string[] };
}

interface Pair {
  id: string;
  /** The two voices (0-based), upper first. */
  voices: [number, number];
  jvName: string;
  jv: number;
  cells: Cell[];
  summary: { name: string; indexes: string }[];
}

/** What each category asks of the counterpoint. */
const ADVICE: Record<ShiftCategory, string> = {
  fixedConsonances: 'consonant in both positions: free to use, on the beat or off it.',
  fixedDissonances: 'dissonant in both positions: treat it as a dissonance (passing, or prepared and resolved) in both.',
  variableConsonances: 'consonant here but dissonant once shifted, so it must be treated as a dissonance: passing, or prepared and resolved.',
  variableDissonances: 'dissonant here but consonant once shifted: it must still be treated as a dissonance, as it is one in this position.',
};

function cellOf(i: ShiftedInterval & { category: ShiftCategory }, jv: number, offset: number): Cell {
  const upper = SIGNS[i.upper];
  const lower = SIGNS[i.lower];
  const category = CATEGORIES[i.category];
  const flags = [i.becomesPerfect ? 'becomes a perfect consonance' : '', i.becomesFourth ? 'becomes a fourth' : ''].filter(Boolean);
  return {
    index: i.index,
    number: i.index + offset,
    name: i.name,
    category: i.category,
    categoryName: category.name,
    upper,
    lower,
    becomesPerfect: !!i.becomesPerfect,
    becomesFourth: !!i.becomesFourth,
    label: `${i.index + offset}, ${i.name.toLowerCase()}: ${category.name.toLowerCase()}${flags.length ? `, ${flags.join(', ')}` : ''}. Upper voice: ${upper.words}. Lower voice: ${lower.words}.`,
    detail: detailOf(i, jv, offset),
  };
}

/** "With Jv = −4 the sixth (5) becomes a second (1)", and what that asks of it. */
function detailOf(i: ShiftedInterval & { category: ShiftCategory }, jv: number, offset: number): Cell['detail'] {
  const shifted = i.index + jv;
  const becomes = intervalName(shifted);
  // ("a unison", but "an octave", "an eleventh", "an 18th")
  const article = /^(a|e|i|o|8|11th|18th)/.test(becomes) ? 'an' : 'a';
  const from = i.index + offset;
  const to = Math.abs(shifted) + offset;
  const name = i.name.toLowerCase();
  const lines = [
    shifted < 0
      ? `With Jv = ${jv} the voices cross: the ${name} (${from}) becomes ${article} ${becomes} (${to}) with the lower voice now on top.`
      : `With Jv = ${jv} the ${name} (${from}) becomes ${article} ${becomes} (${to}).`,
    `${CATEGORIES[i.category].name}: ${ADVICE[i.category]}`,
    `A suspension in the upper voice: ${SIGNS[i.upper].words}. In the lower voice: ${SIGNS[i.lower].words}.`,
  ];
  if (i.becomesPerfect) lines.push('A third or sixth that becomes a perfect consonance: watch for parallel fifths and octaves in the shifted version.');
  if (i.becomesFourth) lines.push('It becomes a fourth: a dissonance against the lowest voice, so take care when it is in the bass.');
  return { title: `${i.name} (${from}) → ${becomes} (${to})`, lines };
}

function pairOf(id: string, voices: [number, number], jvName: string, jv: number, largest: number, offset: number): Pair {
  const shift = shiftBy(jv);
  const shown = (i: ShiftedInterval) => i.index <= largest;
  return {
    id,
    voices,
    jvName,
    jv,
    cells: shiftedIntervals(shift).filter(shown).map((i) => cellOf(i, jv, offset)),
    summary: (Object.keys(CATEGORIES) as ShiftCategory[]).map((c) => ({
      name: CATEGORIES[c].name + 's',
      indexes: shift[c].filter(shown).map((i) => i.index + offset).join(', ') || 'none',
    })),
  };
}

/** A whole number from a number box, or null while it is not one. */
function readIndex(value: string): number | null {
  const n = Number(value);
  return value.trim() !== '' && Number.isInteger(n) && Math.abs(n) <= 99 ? n : null;
}

/**
 * The Invertible counterpoint page: choose a vertical shift (Jv), or two for three voices, and
 * see what it does to each interval — which stay consonant, which change, and how suspensions
 * must be treated so the counterpoint holds in both positions.
 */
@Component({
  selector: 'app-invertible',
  templateUrl: './invertible.component.html',
  styleUrl: './invertible.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvertibleComponent {
  protected readonly voices = signal<2 | 3>(2);
  protected readonly jv = signal(0);
  /** Three voices: Jv′ between voices I and II, Jv″ between II and III. */
  protected readonly jvPrime = signal(0);
  protected readonly jvDoublePrime = signal(0);
  protected readonly jvSigma = computed(() => this.jvPrime() + this.jvDoublePrime());
  /** The largest interval shown: the octave, or more added one at a time, up to two octaves. */
  protected readonly largest = signal(7);
  /** The numbering shown, remembered between visits. */
  protected readonly numbering = signal<Numbering>(localStorage.getItem(NUMBERING_KEY) === 'standard' ? 'standard' : 'taneyev');
  protected readonly offset = computed(() => offsetOf(this.numbering()));
  /** The next interval to add, or null at two octaves. */
  protected readonly next = computed(() => (this.largest() < LARGEST_INTERVAL ? { number: this.largest() + 1 + this.offset(), name: INTERVAL_NAMES[this.largest() + 1].toLowerCase() } : null));

  protected readonly roman = ROMAN;
  protected readonly colours = [VOICE_COLOURS[1], VOICE_COLOURS[2], VOICE_COLOURS[3]];
  protected readonly signs = Object.values(SIGNS);
  protected readonly categories = (Object.keys(CATEGORIES) as ShiftCategory[]).map((id) => ({ id, ...CATEGORIES[id] }));

  protected readonly pairs = computed<Pair[]>(() =>
    this.voices() === 2
      ? [pairOf('two', [0, 1], 'Jv', this.jv(), this.largest(), this.offset())]
      : [
          pairOf('prime', [0, 1], 'Jv′', this.jvPrime(), this.largest(), this.offset()),
          pairOf('double-prime', [1, 2], 'Jv″', this.jvDoublePrime(), this.largest(), this.offset()),
          pairOf('sigma', [0, 2], 'JvΣ', this.jvSigma(), this.largest(), this.offset()),
        ],
  );

  /** The interval clicked in each pair's grid, for its details (by pair id). */
  protected readonly picked = signal<Record<string, number | null>>({});

  protected pick(pair: string, index: number): void {
    this.picked.update((p) => ({ ...p, [pair]: p[pair] === index ? null : index }));
  }

  protected pickedCell(p: Pair): Cell | null {
    const index = this.picked()[p.id];
    return p.cells.find((c) => c.index === index) ?? null;
  }

  protected setNumbering(n: Numbering): void {
    this.numbering.set(n);
    localStorage.setItem(NUMBERING_KEY, n);
  }

  protected addInterval(): void {
    this.largest.update((n) => Math.min(n + 1, LARGEST_INTERVAL));
  }

  protected removeInterval(): void {
    this.largest.update((n) => Math.max(n - 1, 7));
  }

  protected set(target: 'jv' | 'jvPrime' | 'jvDoublePrime', value: string): void {
    const n = readIndex(value);
    if (n !== null) this[target].set(n);
  }
}
