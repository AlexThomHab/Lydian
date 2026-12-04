import { Shift, ShiftedInterval, Suspension, shiftBy, shiftedIntervals } from './invertible';

const S = Suspension;
// The simple intervals (0–7), as the original tool's tables give them.
const indexes = (xs: ShiftedInterval[]) => xs.map((x) => x.index).filter((i) => i <= 7).sort((a, b) => a - b);
const all = (s: Shift) => shiftedIntervals(s).filter((x) => x.index <= 7);
const upper = (s: Shift, t: Suspension) => all(s).filter((x) => x.upper === t).map((x) => x.index);
const lower = (s: Shift, t: Suspension) => all(s).filter((x) => x.lower === t).map((x) => x.index);

describe('invertible counterpoint: what a vertical shift does to each interval', () => {
  // [Jv, fixed consonances, fixed dissonances, variable consonances, variable dissonances]
  const cases: [number, number[], number[], number[], number[]][] = [
    [0, [0, 2, 4, 5, 7], [1, 3, 6], [], []],
    [1, [4], [], [0, 2, 5, 7], [1, 3, 6]],
    [2, [0, 2, 5, 7], [1, 6], [4], [3]],
    [3, [2, 4], [3], [0, 5, 7], [1, 6]],
    [4, [0, 5, 7], [6], [2, 4], [1, 3]],
    [5, [0, 2, 4, 7], [1, 3], [5], [6]],
    [6, [5], [], [0, 2, 4, 7], [1, 3, 6]],
    [7, [0, 2, 4, 5, 7], [1, 3, 6], [], []],
    [-11, [0, 2, 4, 7], [1, 3], [5], [6]],
    [-6, [2, 4], [3], [0, 5, 7], [1, 6]],
    [-5, [0, 5, 7], [6], [2, 4], [1, 3]],
    [-4, [0, 2, 4], [1, 3], [5, 7], [6]],
    [-3, [5, 7], [6], [0, 2, 4], [1, 3]],
    [-2, [0, 2, 4, 7], [1, 3], [5], [6]],
    [-1, [5], [], [0, 2, 4, 7], [1, 3, 6]],
  ];
  for (const [jv, fc, fd, vc, vd] of cases) {
    it(`sorts the intervals for Jv = ${jv}`, () => {
      const s = shiftBy(jv);
      expect([indexes(s.fixedConsonances), indexes(s.fixedDissonances), indexes(s.variableConsonances), indexes(s.variableDissonances)]).toEqual([fc, fd, vc, vd]);
    });
  }

  it('gives the suspension rules for Jv = 0', () => {
    const s = shiftBy(0);
    expect(upper(s, S.Impossible)).toEqual([1]);
    expect(upper(s, S.ResolvesToDissonance)).toEqual([0, 2, 4, 7]);
    expect(upper(s, S.MustOnDownbeat)).toEqual([3, 6]);
    expect(upper(s, S.ResolvesFreely)).toEqual([5]);
    expect(lower(s, S.Impossible)).toEqual([6]);
    expect(lower(s, S.ResolvesToDissonance)).toEqual([0, 2, 5, 7]);
    expect(lower(s, S.MustOnDownbeat)).toEqual([1, 3]);
    expect(lower(s, S.ResolvesFreely)).toEqual([4]);
  });

  it('combines the rules before and after the shift, for Jv = 5', () => {
    const s = shiftBy(5);
    expect(upper(s, S.Impossible)).toEqual([1]);
    expect(upper(s, S.ResolvesToDissonance)).toEqual([0, 2, 4, 7]);
    expect(upper(s, S.MustOnDownbeat)).toEqual([3, 5]);
    expect(upper(s, S.MustOnDownbeatAndResolvesToDissonance)).toEqual([6]);
    expect(lower(s, S.Impossible)).toEqual([1, 6]);
    expect(lower(s, S.ResolvesToDissonance)).toEqual([0, 2, 4, 7]);
    expect(lower(s, S.MustOnDownbeat)).toEqual([3]);
    expect(lower(s, S.MustOnDownbeatAndResolvesToDissonance)).toEqual([5]);
  });

  it('exchanges the voices for a negative shift, for Jv = −11', () => {
    const s = shiftBy(-11);
    expect(upper(s, S.Impossible)).toEqual([1, 5]);
    expect(upper(s, S.ResolvesToDissonance)).toEqual([0, 2, 4, 7]);
    expect(upper(s, S.MustOnDownbeat)).toEqual([3]);
    expect(upper(s, S.MustOnDownbeatAndResolvesToDissonance)).toEqual([6]);
    expect(lower(s, S.Impossible)).toEqual([6]);
    expect(lower(s, S.ResolvesToDissonance)).toEqual([0, 2, 4, 7]);
    expect(lower(s, S.MustOnDownbeat)).toEqual([1, 3]);
    expect(lower(s, S.MustOnDownbeatAndResolvesToDissonance)).toEqual([5]);
  });

  it('goes up to two octaves, each interval judged by what it becomes, |i + Jv|', () => {
    const consonant = (i: number) => [0, 2, 4, 5].includes(i % 7);
    for (const jv of [-11, -7, -3, 0, 2, 5, 9]) {
      const cells = shiftedIntervals(shiftBy(jv));
      expect(cells.map((c) => c.index)).toEqual(Array.from({ length: 15 }, (_, i) => i));
      for (const c of cells) {
        const [now, after] = [consonant(c.index), consonant(Math.abs(c.index + jv))];
        const expected = now && after ? 'fixedConsonances' : !now && !after ? 'fixedDissonances' : now ? 'variableConsonances' : 'variableDissonances';
        expect(c.category).toBe(expected);
      }
    }
    // An eleventh shifted down an octave is still a fourth; a fourth shifted down an octave crosses the voices, a fifth.
    expect(shiftedIntervals(shiftBy(-7))[10].category).toBe('fixedDissonances');
    expect(shiftedIntervals(shiftBy(-7))[3].category).toBe('variableDissonances');
    expect(shiftedIntervals(shiftBy(0)).map((c) => c.name).slice(8)).toEqual(['Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth']);
    // Unshifted, a compound interval keeps the simple one's suspension rules.
    const same = shiftedIntervals(shiftBy(0));
    for (let i = 8; i <= 14; i++) expect([same[i].upper, same[i].lower]).toEqual([same[i - 7].upper, same[i - 7].lower]);
  });

  it('flags thirds and sixths that become perfect, and intervals that become fourths', () => {
    // Jv = 2: the third becomes a fifth. Jv = 1: the third becomes a fourth; Jv = 4: the fifth a second.
    expect(shiftBy(2).fixedConsonances.find((i) => i.index === 2)?.becomesPerfect).toBe(true);
    expect(shiftBy(4).variableConsonances.find((i) => i.index === 4)?.becomesFourth).toBe(false);
    expect(shiftBy(1).variableConsonances.find((i) => i.index === 2)?.becomesFourth).toBe(true);
  });
});
