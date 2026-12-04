/**
 * Configurable counterpoint rules, and the historical presets that fill them in. The stretto
 * engine (stretto.ts) reads every decision from a `CounterpointRules` value, so a new style or
 * composer is just another preset: add it to PRESETS. A rule the UI should offer is described
 * once in RULE_DEFINITIONS (label, help and its choices) and the panel draws itself from that.
 *
 * Pure TypeScript with no Angular dependencies.
 */

export interface CounterpointRules {
  /** Parallel (consecutive) fifths, octaves and unisons between two voices that both move. */
  parallelPerfects: 'forbid' | 'allow';
  /** Direct (hidden) fifths and octaves: similar motion into one, the upper voice leaping. */
  directPerfects: 'forbid' | 'outer' | 'allow';
  /** A voice passing above (or below) a voice it started on the other side of. */
  crossing: 'forbid' | 'allow';
  /** A voice moving past the note another voice has just left. */
  overlapping: 'forbid' | 'allow';
  /** The most parallel thirds or sixths in a row between two voices; 0 for no limit. */
  consecutiveImperfects: number;
  /** Two voices on the same note. */
  unisons: 'forbid' | 'allow';
  /** The widest interval between two neighbouring voices, in diatonic steps (7 = an octave); 0 for no limit. */
  maxSpacing: number;
  /**
   * How the perfect fourth (and its compounds: the eleventh…) is classified:
   *   dissonant  — a dissonance everywhere, prepared and resolved under the dissonance rules;
   *   imperfect  — an imperfect consonance like thirds and sixths, between any two voices: free
   *                on strong and weak beats, needing no preparation or resolution, and counted
   *                with thirds and sixths in `consecutiveImperfects`.
   * Augmented and diminished fourths are not affected. Independent of the style presets.
   */
  fourths: 'dissonant' | 'imperfect';
  /** A dissonance on the beat: never, only as a suspension, or also as an appoggiatura (struck, resolving by step). */
  accentedDissonance: 'forbid' | 'suspension' | 'suspensionAndAppoggiatura';
  /** A dissonance between beats approached and left by step in one direction. */
  passingNotes: 'forbid' | 'allow';
  /** A dissonance between beats that steps away and back: none, only below the main note, or either side. */
  neighbourNotes: 'forbid' | 'lower' | 'both';
  /** A suspension must be held over from a consonance. */
  suspensionPreparation: 'required' | 'optional';
  /** A suspension resolves down by step, or by step either way. */
  suspensionResolution: 'down' | 'either';
  /** The largest melodic leap in the subject, in diatonic steps (7 = an octave); 0 for no limit. */
  maxLeap: number;
  /** After a leap of a fourth or more, the line turns back by step. */
  leapRecovery: 'off' | 'on';
  /** Diminished triads in three voices: never, only in first inversion, or in any position. */
  diminishedTriads: 'forbid' | 'firstInversion' | 'allow';
  /** Augmented triads in three voices. */
  augmentedTriads: 'forbid' | 'allow';
}

export type RuleId = keyof CounterpointRules;

export interface RuleChoice {
  value: string;
  label: string;
}

export interface RuleDefinition {
  id: RuleId;
  group: 'Motion' | 'Voices' | 'Intervals' | 'Dissonance' | 'Melody' | 'Harmony';
  label: string;
  help: string;
  /** A choice of values, or a number (with what 0 means). */
  choices?: RuleChoice[];
  number?: { min: number; max: number; zero: string };
  /** Set apart from the style presets: choosing or saving a preset leaves it as it is. */
  independent?: boolean;
}

const forbidAllow: RuleChoice[] = [
  { value: 'forbid', label: 'Forbidden' },
  { value: 'allow', label: 'Allowed' },
];

/** Every rule, in the order the rules panel shows them. */
export const RULE_DEFINITIONS: readonly RuleDefinition[] = [
  { id: 'parallelPerfects', group: 'Motion', label: 'Parallel fifths and octaves', help: 'Two voices moving from one perfect fifth, octave or unison to another.', choices: forbidAllow },
  {
    id: 'directPerfects',
    group: 'Motion',
    label: 'Direct fifths and octaves',
    help: 'Similar motion into a perfect fifth or octave with the upper voice leaping.',
    choices: [
      { value: 'forbid', label: 'Forbidden' },
      { value: 'outer', label: 'Forbidden between outer voices' },
      { value: 'allow', label: 'Allowed' },
    ],
  },
  {
    id: 'consecutiveImperfects',
    group: 'Motion',
    label: 'Consecutive thirds and sixths',
    help: 'The most parallel thirds (or sixths) in a row between two voices — and fourths, when fourths are imperfect consonances.',
    number: { min: 0, max: 8, zero: 'No limit' },
  },
  { id: 'crossing', group: 'Voices', label: 'Voice crossing', help: 'A voice moving above (or below) a voice it started on the other side of.', choices: forbidAllow },
  { id: 'overlapping', group: 'Voices', label: 'Voice overlapping', help: 'A voice moving past the note a neighbouring voice has just left.', choices: forbidAllow },
  { id: 'unisons', group: 'Intervals', label: 'Unisons between voices', help: 'Two voices sounding the same note.', choices: forbidAllow },
  { id: 'maxSpacing', group: 'Intervals', label: 'Widest spacing', help: 'The largest interval between neighbouring voices, in steps (7 is an octave).', number: { min: 0, max: 21, zero: 'No limit' } },
  {
    id: 'fourths',
    group: 'Intervals',
    label: 'Perfect fourths',
    help:
      'Dissonance: prepared and resolved like any dissonance. ' +
      'Imperfect consonance: treated like thirds and sixths, between any voices, on any beat. (Augmented and diminished fourths are unaffected.)',
    choices: [
      { value: 'dissonant', label: 'Dissonance' },
      { value: 'imperfect', label: 'Imperfect consonance' },
    ],
    independent: true,
  },
  {
    id: 'accentedDissonance',
    group: 'Dissonance',
    label: 'Dissonance on the beat',
    help: 'Whether a dissonance may fall on the beat, and how.',
    choices: [
      { value: 'forbid', label: 'Never' },
      { value: 'suspension', label: 'Suspensions only' },
      { value: 'suspensionAndAppoggiatura', label: 'Suspensions and appoggiaturas' },
    ],
  },
  { id: 'passingNotes', group: 'Dissonance', label: 'Passing notes', help: 'A dissonance between beats, approached and left by step in the same direction.', choices: forbidAllow },
  {
    id: 'neighbourNotes',
    group: 'Dissonance',
    label: 'Neighbour notes',
    help: 'A dissonance between beats that steps away from a note and back.',
    choices: [
      { value: 'forbid', label: 'Forbidden' },
      { value: 'lower', label: 'Lower neighbours only' },
      { value: 'both', label: 'Upper and lower' },
    ],
  },
  {
    id: 'suspensionPreparation',
    group: 'Dissonance',
    label: 'Suspension preparation',
    help: 'The suspended note must first sound as a consonance.',
    choices: [
      { value: 'required', label: 'Required' },
      { value: 'optional', label: 'Optional' },
    ],
  },
  {
    id: 'suspensionResolution',
    group: 'Dissonance',
    label: 'Suspension resolution',
    help: 'Which way a suspension resolves.',
    choices: [
      { value: 'down', label: 'Down by step' },
      { value: 'either', label: 'By step, either way' },
    ],
  },
  { id: 'maxLeap', group: 'Melody', label: 'Largest leap', help: 'The widest melodic leap the subject may make, in steps (7 is an octave).', number: { min: 0, max: 14, zero: 'No limit' } },
  {
    id: 'leapRecovery',
    group: 'Melody',
    label: 'Leaps recovered by step',
    help: 'After a leap of a fourth or more, the subject turns back by step.',
    choices: [
      { value: 'off', label: 'Not required' },
      { value: 'on', label: 'Required' },
    ],
  },
  {
    id: 'diminishedTriads',
    group: 'Harmony',
    label: 'Diminished triads',
    help: 'In three voices: whether a diminished triad may sound, and in which position.',
    choices: [
      { value: 'forbid', label: 'Forbidden' },
      { value: 'firstInversion', label: 'First inversion only' },
      { value: 'allow', label: 'Any position' },
    ],
  },
  { id: 'augmentedTriads', group: 'Harmony', label: 'Augmented triads', help: 'In three voices: whether an augmented triad may sound.', choices: forbidAllow },
];

export interface RulePreset {
  id: string;
  name: string;
  description: string;
  rules: CounterpointRules;
}

/**
 * Baroque: tonal two-part counterpoint as the Invention and Fugue generators write it — the
 * stretto finder's original rules — with diminished triads in any position.
 */
export const BAROQUE_RULES: CounterpointRules = {
  parallelPerfects: 'forbid',
  directPerfects: 'allow',
  crossing: 'forbid',
  overlapping: 'allow',
  consecutiveImperfects: 0,
  unisons: 'forbid',
  maxSpacing: 0,
  fourths: 'dissonant',
  accentedDissonance: 'suspension',
  passingNotes: 'allow',
  neighbourNotes: 'both',
  suspensionPreparation: 'required',
  suspensionResolution: 'down',
  maxLeap: 0,
  leapRecovery: 'off',
  diminishedTriads: 'allow',
  augmentedTriads: 'forbid',
};

/**
 * Renaissance: stricter modal polyphony after Palestrina — no direct fifths or octaves, no
 * overlapping, no long runs of thirds or sixths, voices within a tenth of each other, lower
 * neighbours only, leaps no wider than an octave and recovered by step, the diminished triad
 * only in first inversion.
 */
export const RENAISSANCE_RULES: CounterpointRules = {
  parallelPerfects: 'forbid',
  directPerfects: 'forbid',
  crossing: 'forbid',
  overlapping: 'forbid',
  consecutiveImperfects: 3,
  unisons: 'allow',
  maxSpacing: 9,
  fourths: 'dissonant',
  accentedDissonance: 'suspension',
  passingNotes: 'allow',
  neighbourNotes: 'lower',
  suspensionPreparation: 'required',
  suspensionResolution: 'down',
  maxLeap: 7,
  leapRecovery: 'on',
  diminishedTriads: 'firstInversion',
  augmentedTriads: 'forbid',
};

/** The built-in styles, in menu order. (Add composer or period presets here.) */
export const PRESETS: readonly RulePreset[] = [
  { id: 'baroque', name: 'Baroque', description: 'Tonal counterpoint, with more freedom in dissonance, harmony and melody.', rules: BAROQUE_RULES },
  { id: 'renaissance', name: 'Renaissance', description: 'Stricter modal counterpoint, after Palestrina.', rules: RENAISSANCE_RULES },
];

export const DEFAULT_RULES = BAROQUE_RULES;

export const presetById = (id: string): RulePreset | undefined => PRESETS.find((p) => p.id === id);

/** Whether two rule sets are the same in every rule (`styleOnly`: in every rule the presets decide). */
export const sameRules = (a: CounterpointRules, b: CounterpointRules, styleOnly = false): boolean =>
  RULE_DEFINITIONS.every((d) => (styleOnly && d.independent) || a[d.id] === b[d.id]);

/** A preset's rules, keeping the current value of every rule set apart from the presets (the fourths). */
export function applyPreset(current: CounterpointRules, preset: CounterpointRules): CounterpointRules {
  const out = { ...preset } as Record<RuleId, string | number>;
  for (const d of RULE_DEFINITIONS) if (d.independent) out[d.id] = current[d.id];
  return out as unknown as CounterpointRules;
}

/** A stored rule set made whole and safe: unknown keys dropped, missing or invalid ones from the defaults. */
export function sanitiseRules(value: unknown): CounterpointRules {
  const out = { ...DEFAULT_RULES } as Record<RuleId, string | number>;
  const v = (value ?? {}) as Record<string, unknown>;
  for (const d of RULE_DEFINITIONS) {
    const x = v[d.id];
    if (d.number && typeof x === 'number' && Number.isInteger(x) && x >= d.number.min && x <= d.number.max) out[d.id] = x;
    if (d.choices && typeof x === 'string' && d.choices.some((c) => c.value === x)) out[d.id] = x;
  }
  return out as unknown as CounterpointRules;
}
