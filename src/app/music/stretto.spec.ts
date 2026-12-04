import { BAROQUE_RULES, CounterpointRules, RENAISSANCE_RULES, applyPreset, sameRules } from './counterpoint-rules';
import { TIME_SIGNATURES } from './time-signatures';
import {
  DEFAULT_MAX_RESULTS,
  DEFAULT_MAX_STEPS,
  LineNote,
  Stretto,
  Subject,
  SubjectNote,
  describeHorizontal,
  describeVertical,
  entry,
  findStrettos,
  findStrettosAsync,
  judge,
  melodyProblem,
  transposeDiatonic,
  entryInterval,
  entryMetre,
} from './stretto';
import { KEYS, Letter, Pitch, diatonicIndex, keyById, midi, mod, pitchName } from './theory';

const p = (name: string): Pitch => {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name)!;
  return { letter: m[1] as Letter, alter: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0, octave: Number(m[3]) };
};
/** "C4:4 D4:2 r:2" → notes (r is a rest). */
const notes = (spec: string): SubjectNote[] =>
  spec.split(' ').map((s) => {
    const [name, ticks] = s.split(':');
    return { pitch: name === 'r' ? null : p(name), ticks: Number(ticks) };
  });
const line = (spec: string, offset = 0): LineNote[] => entry(notes(spec), offset, 0, keyById('C')!);
const subject = (spec: string, keyId = 'C', time: keyof typeof TIME_SIGNATURES = '4/4'): Subject => ({ notes: notes(spec), key: keyById(keyId)!, time: TIME_SIGNATURES[time] });
const rules = (changes: Partial<CounterpointRules> = {}): CounterpointRules => ({ ...BAROQUE_RULES, ...changes });
const ok = (lines: LineNote[][], r = rules(), phase = 0) => judge(lines, r, 4, phase).ok;
const reason = (lines: LineNote[][], r = rules()) => {
  const j = judge(lines, r, 4);
  return j.ok ? null : j.reason;
};
const sum = (o: Partial<Record<string, number>>) => Object.values(o).reduce((a, b) => a! + b!, 0)!;

// A typical fugue subject (C major, 4/4): two bars of crotchets and quavers.
const FUGUE = 'C4:4 G4:4 F4:2 E4:2 D4:2 C4:2 D4:4 B3:4 C4:8';

describe('diatonic transposition', () => {
  it('moves along the key, taking its key signature', () => {
    expect(pitchName(transposeDiatonic(p('C4'), 4, keyById('C')!))).toBe('G4');
    expect(pitchName(transposeDiatonic(p('A4'), 1, keyById('F')!))).toBe('B♭4');
    expect(pitchName(transposeDiatonic(p('D4'), -3, keyById('G')!))).toBe('A3');
  });

  it('keeps an inflection against the key signature (a raised leading note stays raised)', () => {
    expect(pitchName(transposeDiatonic(p('G#4'), 3, keyById('Am')!))).toBe('C♯5');
  });
});

describe('the counterpoint judge, Baroque rules', () => {
  it('accepts consonant two-part writing', () => {
    expect(ok([line('E4:4 F4:4 G4:8'), line('C4:4 D4:4 C4:8')])).toBe(true);
  });

  it('rejects consecutive fifths and octaves', () => {
    expect(reason([line('G4:4 A4:4'), line('C4:4 D4:4')])).toBe('parallels');
    expect(reason([line('C5:4 D5:4'), line('C4:4 D4:4')])).toBe('parallels');
  });

  it('rejects parts that cross, and parts that meet on a unison', () => {
    expect(reason([line('E4:4 C4:4'), line('C4:4 E4:4')])).toBe('crossing');
    expect(reason([line('E4:4 D4:4'), line('C4:4 D4:4')])).toBe('unison');
  });

  it('rejects a dissonance on the beat that is not a suspension', () => {
    expect(reason([line('D4:4 E4:4'), line('C4:4 C4:4')])).toBe('dissonance');
  });

  it('accepts a passing dissonance between beats', () => {
    const j = judge([line('E4:2 F4:2 G4:4'), line('C4:8')], rules(), 4);
    expect(j.ok && j.passingNotes).toBe(1);
  });

  it('accepts a prepared suspension resolving down by step, and not otherwise', () => {
    const j = judge([line('F4:8 E4:4'), line('A3:4 C4:8')], rules(), 4);
    expect(j.ok && j.suspensions).toBe(1);
    expect(ok([line('F4:8 G4:4'), line('A3:4 C4:8')])).toBe(false); // resolves up
    expect(ok([line('F4:8 E4:4'), line('r:4 C4:8')])).toBe(false); // nothing to prepare it against
  });

  it('judges beats from the bar line when the subject starts after the beat', () => {
    expect(ok([line('E4:2 F4:2 G4:4'), line('C4:8')], rules(), 0)).toBe(true);
    expect(ok([line('E4:2 F4:2 G4:4'), line('C4:8')], rules(), 2)).toBe(false);
  });
});

describe('configurable rules', () => {
  it('allows parallel fifths when the rule is off', () => {
    expect(ok([line('G4:4 A4:4'), line('C4:4 D4:4')], rules({ parallelPerfects: 'allow' }))).toBe(true);
  });

  it('forbids direct fifths when asked', () => {
    // C–G over A–C: similar motion up into a fifth, the upper voice leaping.
    const lines = [line('C5:4 G5:4'), line('A4:4 C5:4')];
    expect(ok(lines)).toBe(true);
    expect(reason(lines, rules({ directPerfects: 'forbid' }))).toBe('direct');
    expect(reason(lines, rules({ directPerfects: 'outer' }))).toBe('direct'); // (two voices are the outer voices)
  });

  it('limits runs of parallel thirds', () => {
    const lines = [line('E4:2 F4:2 G4:2 A4:2 B4:2'), line('C4:2 D4:2 E4:2 F4:2 G4:2')];
    expect(ok(lines)).toBe(true);
    expect(reason(lines, rules({ consecutiveImperfects: 3 }))).toBe('imperfects');
    expect(ok(lines, rules({ consecutiveImperfects: 5 }))).toBe(true);
  });

  it('treats the fourth as the rules say', () => {
    const fourth = [line('F4:4 E4:4'), line('C4:4 C4:4')];
    expect(reason(fourth)).toBe('dissonance');
    expect(reason(fourth, rules({ fourths: 'dissonant' }))).toBe('dissonance');
    expect(ok(fourth, rules({ fourths: 'imperfect' }))).toBe(true);
  });

  it('allows unisons when the rule does', () => {
    expect(ok([line('E4:4 D4:4'), line('C4:4 D4:4')], rules({ unisons: 'allow' }))).toBe(true);
  });

  it('can allow appoggiaturas on the beat', () => {
    // D struck on the beat over C, resolving up to E: not a suspension.
    const lines = [line('E4:4 D4:4 E4:4'), line('C4:4 C4:4 C4:4')];
    expect(reason(lines)).toBe('dissonance');
    expect(ok(lines, rules({ accentedDissonance: 'suspensionAndAppoggiatura' }))).toBe(true);
  });

  it('restricts neighbour notes', () => {
    const upper = [line('E4:2 F4:2 E4:4'), line('C4:8')];
    const lower = [line('E4:2 D4:2 E4:4'), line('C4:8')];
    expect(ok(upper)).toBe(true);
    expect(ok(upper, rules({ neighbourNotes: 'lower' }))).toBe(false);
    expect(ok(lower, rules({ neighbourNotes: 'lower' }))).toBe(true);
    expect(ok(lower, rules({ neighbourNotes: 'forbid' }))).toBe(false);
  });

  it('forbids overlapping and wide spacing when asked', () => {
    // The lower voice rises to E, above the D the upper voice has just left.
    const overlap = [line('D4:4 G4:4'), line('B3:4 E4:4')];
    expect(ok(overlap)).toBe(true);
    expect(reason(overlap, rules({ overlapping: 'forbid' }))).toBe('overlapping');
    const wide = [line('E5:4'), line('C4:4')];
    expect(reason(wide, rules({ maxSpacing: 7 }))).toBe('spacing');
  });

  it('judges the subject’s own leaps', () => {
    expect(melodyProblem(notes('C4:4 D5:4 C5:4'), rules({ maxLeap: 7 }))).toMatch(/leaps a 9th/);
    expect(melodyProblem(notes('C4:4 G4:4 A4:4'), rules({ leapRecovery: 'on' }))).toMatch(/not followed by a step back/);
    expect(melodyProblem(notes('C4:4 G4:4 F4:4'), rules({ leapRecovery: 'on' }))).toBeNull();
    const search = findStrettos(subject('C4:4 D5:4 C5:4 B4:4'), { rules: RENAISSANCE_RULES });
    expect(search.results).toEqual([]);
    expect(search.melody).toMatch(/leaps a 9th/);
  });

  it('changing the rules changes which strettos are valid', () => {
    const baroque = findStrettos(subject(FUGUE), { rules: BAROQUE_RULES });
    const renaissance = findStrettos(subject(FUGUE), { rules: RENAISSANCE_RULES });
    expect(renaissance.valid).not.toBe(baroque.valid);
  });
});

describe('perfect fourths as imperfect consonances', () => {
  const imperfect = rules({ fourths: 'imperfect' });

  it('allows them on strong and weak beats, unprepared and unresolved, in two voices', () => {
    // A fourth struck on the beat, then left by leap.
    const lines = [line('F4:4 A4:2 G4:2'), line('C4:4 C4:4')];
    expect(ok(lines)).toBe(false);
    expect(ok(lines, imperfect)).toBe(true);
  });

  it('allows parallel fourths, counted with thirds and sixths in the run limit', () => {
    const lines = [line('C5:4 D5:4 E5:4'), line('G4:4 A4:4 B4:4')];
    expect(ok(lines, imperfect)).toBe(true);
    expect(reason(lines, rules({ fourths: 'imperfect', consecutiveImperfects: 2 }))).toBe('imperfects');
  });

  it('treats the compound fourth (the eleventh) the same', () => {
    const eleventh = [line('F5:4 E5:4'), line('C4:4 C4:4')];
    expect(reason(eleventh)).toBe('dissonance');
    expect(ok(eleventh, imperfect)).toBe(true);
  });

  it('leaves augmented and diminished fourths dissonant', () => {
    // F3 up to B3: an augmented fourth.
    expect(reason([line('B3:4 C4:4'), line('F3:4 E3:4')], imperfect)).toBe('dissonance');
  });

  it('does not count them as dissonances in the complexity score', () => {
    // E–F–E over C: the F is a neighbour-note dissonance, unless fourths are consonant.
    const lines = [line('E4:2 F4:2 E4:4'), line('C4:8')];
    const as4th = judge(lines, rules(), 4);
    const asImperfect = judge(lines, imperfect, 4);
    expect(as4th.ok && as4th.passingNotes).toBe(1);
    expect(asImperfect.ok && asImperfect.passingNotes).toBe(0);
  });

  it('applies to two- and three-voice searches alike, and only adds to what the other settings allow', () => {
    const two = findStrettos(subject(FUGUE));
    const twoImperfect = findStrettos(subject(FUGUE), { rules: imperfect });
    expect(twoImperfect.valid).toBeGreaterThan(two.valid);
    const three = findStrettos(subject(FUGUE), { voices: 3 });
    const threeImperfect = findStrettos(subject(FUGUE), { voices: 3, rules: imperfect });
    expect(threeImperfect.valid).toBeGreaterThanOrEqual(three.valid);
    for (const s of threeImperfect.results) expect(judge(s.entries.map((e) => e.notes), imperfect, 4).ok).toBe(true);
  }, 30_000);

  it('is set apart from the style presets', () => {
    const mine = { ...RENAISSANCE_RULES, fourths: 'imperfect' as const };
    expect(applyPreset(mine, BAROQUE_RULES).fourths).toBe('imperfect');
    expect(applyPreset(mine, BAROQUE_RULES).directPerfects).toBe(BAROQUE_RULES.directPerfects);
    expect(sameRules(mine, RENAISSANCE_RULES, true)).toBe(true);
    expect(sameRules(mine, RENAISSANCE_RULES)).toBe(false);
  });
});

describe('three voices together', () => {
  it('treats a fourth as the rules say, between any voices', () => {
    // C3–G3–C4: the fourth G3–C4 lies between the upper voices.
    expect(reason([line('C4:4'), line('G3:4'), line('C3:4')])).toBe('dissonance');
    expect(ok([line('C4:4'), line('G3:4'), line('C3:4')], rules({ fourths: 'imperfect' }))).toBe(true);
    // G3–C4–E4: the fourth is against the lowest voice (a six-four chord).
    expect(reason([line('E4:4'), line('C4:4'), line('G3:4')])).toBe('dissonance');
  });

  it('allows a diminished triad only where the rules do', () => {
    // B–D–F in root position (B in the bass), and in first inversion (D in the bass).
    const root = [line('F4:4'), line('D4:4'), line('B3:4')];
    const first = [line('B4:4'), line('F4:4'), line('D4:4')];
    expect(ok(first, rules({ diminishedTriads: 'firstInversion' }))).toBe(true);
    expect(ok(root, rules({ diminishedTriads: 'firstInversion' }))).toBe(false);
    expect(ok(first, rules({ diminishedTriads: 'forbid' }))).toBe(false);
  });
});

describe('the two-voice search', () => {
  const search = findStrettos(subject(FUGUE));

  it('evaluates every horizontal displacement that overlaps, against every vertical displacement in range', () => {
    // A 32-tick subject on a 2-tick grid: 15 delays (2…30), each against 29 intervals (−14…+14).
    expect(search.grid).toBe(2);
    expect(search.evaluated).toBe(15 * (2 * DEFAULT_MAX_STEPS + 1));
    expect(search.valid + sum(search.rejected)).toBe(search.evaluated);
  });

  it('finds strettos, and every one obeys the rules', () => {
    expect(search.results.length).toBeGreaterThan(0);
    for (const s of search.results) {
      expect(s.entries.length).toBe(2);
      expect(s.entries[1].horizontal).toBeGreaterThan(0);
      expect(s.entries[1].horizontal).toBeLessThan(32);
      expect(judge(s.entries.map((e) => e.notes), BAROQUE_RULES, 4).ok).toBe(true);
    }
  });

  it('keeps the subject intact in every entry: the same rhythm, transposed diatonically', () => {
    const rhythm = notes(FUGUE).map((n) => n.ticks);
    for (const s of search.results) {
      for (const e of s.entries) {
        expect(e.notes.map((n) => n.ticks)).toEqual(rhythm);
        expect(e.notes[0].start).toBe(e.horizontal);
        const steps = e.notes.map((n, i) => diatonicIndex(n.pitch!) - diatonicIndex(s.entries[0].notes[i].pitch!));
        expect(new Set(steps)).toEqual(new Set([e.vertical]));
      }
    }
  });

  it('ranks from most to least complex, and returns at most 20', () => {
    expectRanked(search.results);
  });

  it('has no duplicates: one result per delay, interval class and voice order (the closest spacing)', () => {
    expectDistinct(search.results);
  });

  it('gives the same results for the same subject every time', () => {
    expect(JSON.stringify(findStrettos(subject(FUGUE)))).toEqual(JSON.stringify(search));
  });

  it('respects a different result limit', () => {
    expect(findStrettos(subject(FUGUE), { maxResults: 3 }).results.length).toBe(3);
  });

  it('finds nothing when no combination works (and says which rules failed)', () => {
    const none = findStrettos(subject('C4:4 C4:4 C4:4 C4:4'), { maxSteps: 0 });
    expect(none.results).toEqual([]);
    expect(none.rejected.unison).toBe(none.evaluated);
  });

  it('needs at least two notes', () => {
    expect(findStrettos(subject('C4:4')).results).toEqual([]);
  });

  it('works in minor keys, compound time and every key', () => {
    expect(findStrettos(subject('A4:6 G#4:2 A4:2 B4:2 C5:6 B4:6 A4:6', 'Am', '6/8')).evaluated).toBeGreaterThan(0);
    for (const key of KEYS) expect(findStrettos({ ...subject(FUGUE), key }).evaluated).toBe(search.evaluated);
  });
});

describe('the three-voice search', () => {
  // A shorter subject keeps the brute-force comparison below quick.
  const SHORT = 'C4:4 E4:4 D4:2 C4:2 B3:4 C4:8';
  const short = subject(SHORT);

  it('places each later entry independently, in time and in pitch', () => {
    const search = findStrettos(subject(FUGUE), { voices: 3 });
    // 15 delays: every pair h2 < h3 (105), each with 29 × 29 transpositions.
    expect(search.evaluated).toBe(105 * 29 * 29);
    expect(search.valid + sum(search.rejected)).toBe(search.evaluated);
    expect(search.results.length).toBeGreaterThan(0);
    for (const s of search.results) {
      const [a, b, c] = s.entries;
      expect(a.horizontal).toBe(0);
      expect(a.vertical).toBe(0);
      expect(b.horizontal).toBeGreaterThan(0);
      expect(c.horizontal).toBeGreaterThan(b.horizontal);
      expect(c.horizontal).toBeLessThan(32);
      expect(judge(s.entries.map((e) => e.notes), BAROQUE_RULES, 4).ok).toBe(true);
    }
    expectRanked(search.results);
    expectDistinct(search.results);
    // Both directions of transposition are explored.
    const valid3 = findStrettos(subject(FUGUE), { voices: 3, maxResults: 10_000 }).results.flatMap((s) => s.entries.slice(1).map((e) => Math.sign(e.vertical)));
    expect(valid3).toContain(1);
    expect(valid3).toContain(-1);
  });

  it('prunes nothing it should not: the same strettos as judging every combination in full', () => {
    const fast = findStrettos(short, { voices: 3, maxSteps: 7, maxResults: 100_000 });
    const notesOf = notes(SHORT);
    const length = notesOf.reduce((a, n) => a + n.ticks, 0);
    let valid = 0;
    for (let h2 = 2; h2 < length; h2 += 2) {
      for (let h3 = h2 + 2; h3 < length; h3 += 2) {
        for (let v2 = -7; v2 <= 7; v2++) {
          for (let v3 = -7; v3 <= 7; v3++) {
            const lines = [entry(notesOf, 0, 0, short.key), entry(notesOf, h2, v2, short.key), entry(notesOf, h3, v3, short.key)];
            if (judge(lines, BAROQUE_RULES, 4).ok) valid++;
          }
        }
      }
    }
    expect(fast.valid).toBe(valid);
  });

  it('is deterministic, and the step-by-step search gives the same answer', async () => {
    const a = findStrettos(short, { voices: 3 });
    const b = await findStrettosAsync(short, { voices: 3 }, { sliceMs: 1 });
    expect(JSON.stringify(b)).toEqual(JSON.stringify(a));
  });

  it('reports progress, and can be cancelled', async () => {
    const seen: number[] = [];
    await findStrettosAsync(subject(FUGUE), { voices: 3 }, { onProgress: (f) => seen.push(f), sliceMs: 1 });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((f, i) => f > 0 && f <= 1 && (i === 0 || f >= seen[i - 1]))).toBe(true);
    const abort = new AbortController();
    abort.abort();
    await expect(findStrettosAsync(subject(FUGUE), { voices: 3 }, { signal: abort.signal, sliceMs: 1 })).rejects.toThrow(/cancelled/);
  });

  it('stays quick: a two-bar subject in three voices in well under the test timeout', () => {
    const started = performance.now();
    findStrettos(subject(FUGUE), { voices: 3, rules: RENAISSANCE_RULES });
    findStrettos(subject(FUGUE), { voices: 3 });
    expect(performance.now() - started).toBeLessThan(4000);
  });
});

describe('describing a stretto', () => {
  it('names the vertical displacement as an interval', () => {
    expect(describeVertical(4)).toBe('at the 5th above');
    expect(describeVertical(-7)).toBe('at the octave below');
    expect(describeVertical(0)).toBe('at the unison');
    expect(describeVertical(11)).toBe('at the 12th above');
  });

  it('names the horizontal displacement in beats', () => {
    const t = TIME_SIGNATURES['4/4'];
    expect(describeHorizontal(4, t)).toBe('after 1 beat');
    expect(describeHorizontal(8, t)).toBe('after 2 beats');
    expect(describeHorizontal(2, t)).toBe('after ½ beat');
    expect(describeHorizontal(6, t)).toBe('after 1½ beats');
    expect(describeHorizontal(16, t)).toBe('after 1 bar');
  });
});

describe('accessibility', () => {
  const t = TIME_SIGNATURES['4/4'];
  it('prefers entries on the bar line, then strong beats, beats, half beats; off the beat last', () => {
    const at = [0, 8, 4, 2, 1, 3].map((x) => entryMetre(x, t));
    expect(at).toEqual([...at].sort((a, b) => b - a));
    expect(entryMetre(16, t)).toBe(1);
    expect(entryMetre(1, t)).toBe(0);
  });

  it('prefers the octave, 5th and 4th to 3rds and 6ths, and those to 2nds and 7ths', () => {
    expect(entryInterval(-7)).toBe(1);
    expect(entryInterval(4)).toBeGreaterThan(entryInterval(2));
    expect(entryInterval(-3)).toBeGreaterThan(entryInterval(5));
    expect(entryInterval(5)).toBeGreaterThan(entryInterval(1));
    expect(entryInterval(6)).toBeLessThan(entryInterval(2));
  });
});

function expectRanked(results: Stretto[]): void {
  const accessible = results.map((s) => s.accessibility);
  expect(accessible).toEqual([...accessible].sort((a, b) => b - a));
  expect(results.length).toBeLessThanOrEqual(DEFAULT_MAX_RESULTS);
  for (const s of results) {
    for (const k of ['overlap', 'variety', 'dissonance', 'independence'] as const) {
      expect(s.score[k]).toBeGreaterThanOrEqual(0);
      expect(s.score[k]).toBeLessThanOrEqual(1);
    }
    expect(s.score.total).toBeGreaterThanOrEqual(0);
    expect(s.score.total).toBeLessThanOrEqual(100);
    expect(s.accessibility).toBeGreaterThanOrEqual(0);
    expect(s.accessibility).toBeLessThanOrEqual(100);
  }
}

function expectDistinct(results: Stretto[]): void {
  const keys = results.map((s) => `${s.entries.map((e) => `${e.horizontal}:${mod(e.vertical, 7)}`).join()}|${s.order.join('')}`);
  expect(new Set(keys).size).toBe(keys.length);
  for (const s of results) expect(s.entries.every((e) => e.notes.every((n) => !n.pitch || midi(n.pitch) > 0))).toBe(true);
}
