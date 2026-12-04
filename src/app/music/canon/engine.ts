/**
 * The canonic harmonic sequence engine, end to end: the reverse of the stretto generator. That
 * starts from a subject and finds where it can overlap; this starts from the harmony and finds
 * the frameworks a subject must fit.
 *
 *   Harmonic Sequence Generator (sequence-generator.ts) → the chords
 *   Chord-Tone Pairing Engine (pairing.ts)              → pairs of chord tones moving alike
 *   Canonic Configuration Generator (configuration.ts)  → each as a two-voice framework
 *   Sequence Compatibility Validator (compatibility.ts) → followed through every chord
 *   Counterpoint Validator (anchor-counterpoint.ts)     → the anchors under the rules
 *
 * Pure TypeScript with no Angular dependencies. Deterministic.
 */
import { CounterpointRules } from '../counterpoint-rules';
import { AnchorCounterpoint, checkAnchors } from './anchor-counterpoint';
import { CanonContext, Compatibility, Unfolded, checkCompatibility, unfold } from './compatibility';
import { CanonConfig, configurations } from './configuration';
import { Chord } from './harmony';
import { PairingRange } from './pairing';

export type CanonStatus = 'works' | 'clashes' | 'breaksLater' | 'breaksAndClashes';

export interface CanonResult {
  config: CanonConfig;
  unfolded: Unfolded;
  compatibility: Compatibility;
  counterpoint: AnchorCounterpoint;
  status: CanonStatus;
}

export const STATUS_LABELS: Readonly<Record<CanonStatus, string>> = {
  works: 'Works throughout',
  clashes: 'Anchors clash',
  breaksLater: 'Breaks later',
  breaksAndClashes: 'Breaks later, anchors clash',
};
const STATUS_ORDER: Record<CanonStatus, number> = { works: 0, clashes: 1, breaksLater: 2, breaksAndClashes: 3 };

export function discoverCanons(events: readonly Chord[], ctx: CanonContext, range: PairingRange, rules: CounterpointRules): CanonResult[] {
  return configurations(events, ctx.mode, range)
    .map((config): CanonResult => {
      const unfolded = unfold(config, events, ctx);
      const compatibility = checkCompatibility(unfolded, events);
      // (Only the anchors up to where it breaks are judged: beyond that there is no framework.)
      const upTo = compatibility.failure?.event ?? Infinity;
      const counterpoint = checkAnchors({ ...unfolded, anchors: unfolded.anchors.filter((a) => a.event < upTo) }, rules);
      const clashes = counterpoint.issues.length > 0;
      const status: CanonStatus = compatibility.global ? (clashes ? 'clashes' : 'works') : clashes ? 'breaksAndClashes' : 'breaksLater';
      return { config, unfolded, compatibility, counterpoint, status };
    })
    .sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        Math.abs(a.config.entry.steps) - Math.abs(b.config.entry.steps) ||
        Math.abs(a.config.move.steps) - Math.abs(b.config.move.steps) ||
        a.config.position - b.config.position ||
        a.config.id.localeCompare(b.config.id),
    );
}
