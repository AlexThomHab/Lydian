/**
 * The time signatures: bar and beat lengths, beat groups and accents. Durations are in ticks
 * (semiquaver = 1).
 */
export type TimeSignatureId = '2/4' | '3/4' | '4/4' | '3/8' | '6/8' | '9/8' | '12/8' | '5/8' | '7/8' | '5/4' | '7/4';

export interface TimeSignature {
  id: TimeSignatureId;
  num: number;
  den: number;
  barTicks: number;
  /** Ticks per counted beat: a crotchet in simple time, a dotted crotchet in compound time, a quaver in 3/8, 5/8 and 7/8. */
  beatTicks: number;
  beatsPerBar: number;
  compound: boolean;
  /** Accented bar positions (ticks). The downbeat melody note must be a chord tone; later accents prefer one. */
  strongTicks: readonly number[];
  /**
   * The bar's beat groups (ticks), which beams and long notes keep within: 3 + 2 quavers in
   * 5/8, 2 + 2 + 3 in 7/8, 3 + 2 crotchets in 5/4, 4 + 3 in 7/4.
   */
  groups: readonly number[];
  /** Irregular (asymmetric) metre: 5/8, 7/8, 5/4, 7/4. */
  irregular?: boolean;
}

const ts = (id: TimeSignatureId, beatTicks: number, groups: number[], strongTicks: number[], compound = false, irregular = false): TimeSignature => {
  const [num, den] = id.split('/').map(Number);
  const barTicks = groups.reduce((a, b) => a + b, 0);
  return { id, num, den, barTicks, beatTicks, beatsPerBar: barTicks / beatTicks, compound, strongTicks, groups, ...(irregular ? { irregular } : {}) };
};

export const TIME_SIGNATURES: Readonly<Record<TimeSignatureId, TimeSignature>> = {
  '2/4': ts('2/4', 4, [4, 4], [0]),
  '3/4': ts('3/4', 4, [4, 4, 4], [0]),
  '4/4': ts('4/4', 4, [8, 8], [0, 8]),
  '3/8': ts('3/8', 2, [6], [0]),
  '6/8': ts('6/8', 6, [6, 6], [0], true),
  '9/8': ts('9/8', 6, [6, 6, 6], [0], true),
  '12/8': ts('12/8', 6, [6, 6, 6, 6], [0, 12], true),
  '5/8': ts('5/8', 2, [6, 4], [0, 6], false, true),
  '7/8': ts('7/8', 2, [4, 4, 6], [0, 8], false, true),
  '5/4': ts('5/4', 4, [12, 8], [0, 12], false, true),
  '7/4': ts('7/4', 4, [16, 12], [0, 16], false, true),
};

