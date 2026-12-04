import { DEFAULT_RULES } from '../counterpoint-rules';
import { Letter, keyById, pitchName } from '../theory';
import { invertibleAt } from './anchor-counterpoint';
import { CanonContext, checkCompatibility, unfold } from './compatibility';
import { configurations } from './configuration';
import { discoverCanons } from './engine';
import { Chord, buildChord, chordName, describeMove, intervalBetween, intervalName } from './harmony';
import { DEFAULT_RANGE, compatiblePairings } from './pairing';
import { Displacement, SEQUENCE_PRESETS, SequenceSpec, generateSequence, presetChords, unitSteps } from './sequence-generator';

const C = keyById('C')!;
const preset = (id: string) => SEQUENCE_PRESETS.find((p) => p.id === id)!;
const spec = (id: string, repetitions = 3): SequenceSpec => {
  const p = preset(id);
  return { key: C, scale: 'major', chords: presetChords(p, C, 'major'), displacement: p.displacement, repetitions };
};
const names = (cs: Chord[]) => cs.map(chordName);
const ctx = (s: SequenceSpec, mode: 'diatonic' | 'chromatic' = 'diatonic'): CanonContext => ({ key: C, scale: s.scale, mode, unitSteps: unitSteps(s.displacement) });
const p = (letter: Letter, octave: number, alter = 0) => ({ letter, alter, octave });
const label = (x: { pitch: { letter: Letter; alter: number; octave: number } }) => pitchName(x.pitch);

describe('Harmonic Sequence Generator', () => {
  it('generates the schemas from two chords and a displacement, with no special cases', () => {
    expect(names(generateSequence(spec('descendingFifths')))).toEqual(['C', 'F', 'Bdim', 'Em', 'Am', 'Dm', 'G', 'C']);
    expect(names(generateSequence(spec('romanesca', 2)))).toEqual(['C', 'G', 'Am', 'Em', 'F', 'C']);
    expect(names(generateSequence(spec('ascendingFifths', 2)))).toEqual(['C', 'G', 'Dm', 'Am', 'Em', 'Bdim']);
  });

  it('builds any two chords: C–Em up a diatonic 3rd', () => {
    const up3: Displacement = { direction: 1, steps: 2, semitones: 4, mode: 'diatonic' };
    const chords: [Chord, Chord] = [buildChord({ letter: 'C', alter: 0 }, 'major'), buildChord({ letter: 'E', alter: 0 }, 'minor')];
    expect(names(generateSequence({ key: C, scale: 'major', chords, displacement: up3, repetitions: 2 }))).toEqual(['C', 'Em', 'Em', 'G', 'G', 'Bdim']);
  });

  it('keeps the qualities when displacing chromatically (the Monte)', () => {
    expect(names(generateSequence(spec('monte', 1)))).toEqual(['C7', 'F', 'D7', 'G']);
  });

  it('follows the scale in minor (harmonic minor: a major V)', () => {
    const am = keyById('Am')!;
    const p = preset('descendingFifths');
    const s = generateSequence({ key: am, scale: 'harmonicMinor', chords: presetChords(p, am, 'harmonicMinor'), displacement: p.displacement, repetitions: 3 });
    expect(names(s)).toEqual(['Am', 'Dm', 'G♯dim', 'Caug', 'F', 'Bdim', 'E', 'Am']);
  });

  it('names intervals with their quality', () => {
    expect(intervalName(intervalBetween(p('F', 4), p('A', 4)))).toBe('major 3rd');
    expect(intervalName(intervalBetween(p('C', 4), p('A', 4)))).toBe('major 6th');
    expect(describeMove(intervalBetween(p('F', 4), p('B', 3)))).toBe('down a diminished 5th');
    expect(describeMove(intervalBetween(p('C', 4), p('C', 5)))).toBe('up an octave');
  });
});

describe('Chord-Tone Pairing Engine', () => {
  const [c1, c2, c3] = generateSequence(spec('descendingFifths'));

  it('finds C → F and A → D sharing an ascending perfect 4th (root → root, 3rd → 3rd)', () => {
    const found = compatiblePairings(c1, c2, c3, 'diatonic').find(
      (x) => label(x.first.from) === 'C4' && label(x.first.to) === 'F4' && label(x.second.from) === 'A4' && label(x.second.to) === 'D5',
    )!;
    expect(found).toBeDefined();
    expect(found.first.move).toEqual({ steps: 3, semitones: 5 });
    expect([found.first.from.member, found.first.to.member, found.second.from.member, found.second.to.member]).toEqual([0, 0, 2, 2]);
  });

  it('pairs different chord members, every pair moving alike', () => {
    const all = compatiblePairings(c1, c2, c3, 'diatonic');
    expect(all.some((x) => x.first.from.member !== x.second.from.member)).toBe(true);
    expect(all.every((x) => x.first.move.steps === x.second.move.steps)).toBe(true);
  });

  it('chromatic matching needs the exact interval: F → B (a diminished 5th) is not C → G (a perfect 5th)', () => {
    const diatonic = compatiblePairings(c1, c2, c3, 'diatonic');
    const chromatic = compatiblePairings(c1, c2, c3, 'chromatic');
    expect(chromatic.length).toBeLessThan(diatonic.length);
    expect(chromatic.every((x) => x.first.move.semitones === x.second.move.semitones)).toBe(true);
  });
});

describe('Canonic configurations, through the whole sequence', () => {
  const s = spec('descendingFifths');
  const events = generateSequence(s);
  const bach = (mode: 'diatonic' | 'chromatic') =>
    configurations(events, mode, DEFAULT_RANGE).find((c) => c.position === 0 && label(c.voice1.a) === 'C4' && label(c.voice1.b) === 'F4' && label(c.voice2.a) === 'A4')!;

  it('derives the entry, the overlap and the invertible counterpoint from the pairing', () => {
    const c = bach('diatonic');
    expect(intervalName(c.entry)).toBe('major 6th');
    expect(intervalName(c.overlap)).toBe('major 3rd');
    const result = discoverCanons(events, ctx(s), DEFAULT_RANGE, DEFAULT_RULES).find((r) => r.config.id === c.id)!;
    expect(result.status).toBe('works');
    expect(result.counterpoint.invertible?.name).toBe('the 12th');
    expect(result.counterpoint.invertible?.jv).toBe(-11);
    expect(result.counterpoint.invertible?.restrictions.join(' ')).toMatch(/Treat 6ths as dissonances/);
  });

  it('tries both places in the pattern to begin', () => {
    expect(new Set(configurations(events, 'diatonic', DEFAULT_RANGE).map((c) => c.position))).toEqual(new Set([0, 1]));
  });

  it('a configuration can work locally but break later: real (chromatic) imitation through a diatonic sequence', () => {
    const c = bach('chromatic');
    const u = unfold(c, events, ctx(s, 'chromatic'));
    const verdict = checkCompatibility(u, events);
    expect(verdict.global).toBe(false);
    expect(verdict.failure!.event).toBe(3);
    expect(verdict.failure!.message).toContain('G♯4');
    // Diatonically (tonal imitation) it holds all the way.
    expect(checkCompatibility(unfold(bach('diatonic'), events, ctx(s)), events).global).toBe(true);
  });

  it('flags anchors that clash, and sorts what works first', () => {
    const results = discoverCanons(events, ctx(s), DEFAULT_RANGE, DEFAULT_RULES);
    expect(results[0].status).toBe('works');
    const clash = results.find((r) => r.counterpoint.issues.some((i) => i.kind === 'dissonance'))!;
    expect(clash.counterpoint.issues[0].message).toMatch(/cannot be prepared/);
    expect(results.some((r) => r.counterpoint.issues.some((i) => i.kind === 'parallels'))).toBe(true);
  });

  it('inverting at the octave loses the 5th; at the 12th the 6th', () => {
    expect(invertibleAt(7, DEFAULT_RULES).pairs.find((x) => x.first === 4)!.usable).toBe(false);
    expect(invertibleAt(11, DEFAULT_RULES).pairs.find((x) => x.first === 5)!.usable).toBe(false);
  });
});
