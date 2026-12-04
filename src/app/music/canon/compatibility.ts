/**
 * Sequence Compatibility Validator: a configuration chosen over three chords, followed through
 * the whole progression. Each voice restates its subject every two chords, moved as the harmony
 * moves (the root motion from where it began), keeping the subject's own A → B move:
 *
 *   diatonic imitation  — by letter steps; each anchor takes the accidental of the chord it lands
 *                          in (tonal imitation), or the scale's where the chord has no such letter;
 *   chromatic imitation — by the exact interval (real imitation).
 *
 * An anchor that lands outside its chord breaks the configuration there: it worked locally (over
 * its first three chords, which it always does) but not globally.
 *
 * Pure TypeScript with no Angular dependencies.
 */
import { Key, Pitch, diatonicIndex, naturalAt, pitchName } from '../theory';
import { Chord, Interval, Member, ScaleId, chordName, memberOf, rootMotion, transposeBy, transposeInScale } from './harmony';
import { CanonConfig } from './configuration';
import { ImitationMode } from './pairing';

export interface CanonContext {
  key: Key;
  scale: ScaleId;
  mode: ImitationMode;
  /** The pattern's step each repetition, signed (to read the root motion the right way). */
  unitSteps: number;
}

export interface PlacedAnchor {
  event: number;
  voice: 1 | 2;
  part: 'A' | 'B';
  /** Which statement of the subject in its voice (0 = the first). */
  statement: number;
  pitch: Pitch;
  /** Its member of the chord it sounds over, or null when it is not a chord tone. */
  member: Member | null;
}

export interface Statement {
  voice: 1 | 2;
  statement: number;
  /** The chord its A begins on. */
  event: number;
  /** How far it is moved from the voice's first statement. */
  transposition: Interval;
}

export interface Unfolded {
  anchors: PlacedAnchor[];
  statements: Statement[];
}

/** A pitch moved by letter steps that takes the chord's accidental for its letter (else the scale's). */
function placeDiatonic(p: Pitch, steps: number, chord: Chord, ctx: CanonContext): Pitch {
  const n = naturalAt(diatonicIndex(p) + steps);
  const tone = chord.tones.find((t) => t.letter === n.letter);
  return tone ? { ...n, alter: tone.alter } : transposeInScale(p, steps, ctx.key, ctx.scale);
}

/** Every anchor of both voices through the progression. */
export function unfold(config: CanonConfig, events: readonly Chord[], ctx: CanonContext): Unfolded {
  const anchors: PlacedAnchor[] = [];
  const statements: Statement[] = [];
  const voices = [
    { voice: 1 as const, start: config.position, a: config.voice1.a.pitch, b: config.voice1.b.pitch },
    { voice: 2 as const, start: config.position + 1, a: config.voice2.a.pitch, b: config.voice2.b.pitch },
  ];
  for (const v of voices) {
    for (let u = 0; v.start + 2 * u + 1 < events.length; u++) {
      const [ea, eb] = [v.start + 2 * u, v.start + 2 * u + 1];
      const transposition = rootMotion(events[v.start], events[ea], u * ctx.unitSteps);
      let a: Pitch;
      let b: Pitch;
      if (u === 0) [a, b] = [v.a, v.b];
      else if (ctx.mode === 'chromatic') {
        a = transposeBy(v.a, transposition);
        b = transposeBy(a, config.move);
      } else {
        a = placeDiatonic(v.a, transposition.steps, events[ea], ctx);
        b = placeDiatonic(a, config.move.steps, events[eb], ctx);
      }
      statements.push({ voice: v.voice, statement: u, event: ea, transposition });
      anchors.push({ event: ea, voice: v.voice, part: 'A', statement: u, pitch: a, member: memberOf(events[ea], a) ?? null });
      anchors.push({ event: eb, voice: v.voice, part: 'B', statement: u, pitch: b, member: memberOf(events[eb], b) ?? null });
    }
  }
  anchors.sort((x, y) => x.event - y.event || x.voice - y.voice);
  return { anchors, statements };
}

export interface Compatibility {
  /** Works over its first three chords (by construction, always). */
  local: true;
  /** Works through the whole progression. */
  global: boolean;
  /** Where it first breaks, and why. */
  failure?: { event: number; anchor: PlacedAnchor; message: string };
}

export function checkCompatibility(u: Unfolded, events: readonly Chord[]): Compatibility {
  const bad = u.anchors.find((a) => a.member === null);
  if (!bad) return { local: true, global: true };
  const chord = chordName(events[bad.event]);
  return {
    local: true,
    global: false,
    failure: {
      event: bad.event,
      anchor: bad,
      message: `Chord ${bad.event + 1} (${chord}): voice ${bad.voice}'s ${bad.part} would begin on ${pitchName(bad.pitch)}, which is not in ${chord}.`,
    },
  };
}
