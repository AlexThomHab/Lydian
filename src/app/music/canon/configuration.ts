/**
 * Canonic Configuration Generator: turns each chord-tone pairing into a canon's framework. The
 * subject has two parts, A and B, one chord each. The first voice's A and B begin on the first
 * pair (a → b); the second voice, one chord later, begins its A and B on the second (c → d).
 *
 * A pattern of two chords gives two places to start: on its first chord (position 0) or its
 * second (position 1), so both are tried.
 *
 * Pure TypeScript with no Angular dependencies.
 */
import { pitchName } from '../theory';
import { Chord, Interval, intervalBetween } from './harmony';
import { Anchor, ImitationMode, PairingRange, compatiblePairings } from './pairing';

export interface CanonConfig {
  /** Stable within one progression. */
  id: string;
  /** The chord the first voice's A begins on (0 or 1). */
  position: number;
  /** The first voice: A at chord `position`, B at the next. */
  voice1: { a: Anchor; b: Anchor };
  /** The second voice, one chord later: A at `position + 1`, B at `position + 2`. */
  voice2: { a: Anchor; b: Anchor };
  /** A → B in both voices (the subject's own displacement). */
  move: Interval;
  /** The second voice's entry, from the first voice's A (vertical displacement). */
  entry: Interval;
  /** The voices where they first overlap: the second voice's A against the first voice's B. */
  overlap: Interval;
}

/** Every configuration over a progression, starting on either chord of the pattern. */
export function configurations(events: readonly Chord[], mode: ImitationMode, range: PairingRange): CanonConfig[] {
  const out: CanonConfig[] = [];
  for (const position of [0, 1]) {
    if (position + 2 >= events.length) continue;
    for (const { first, second } of compatiblePairings(events[position], events[position + 1], events[position + 2], mode, range)) {
      out.push({
        id: [position, first.from.pitch, first.to.pitch, second.from.pitch, second.to.pitch].map((x) => (typeof x === 'number' ? x : pitchName(x))).join('|'),
        position,
        voice1: { a: first.from, b: first.to },
        voice2: { a: second.from, b: second.to },
        move: first.move,
        entry: intervalBetween(first.from.pitch, second.from.pitch),
        overlap: intervalBetween(first.to.pitch, second.from.pitch),
      });
    }
  }
  return out;
}
