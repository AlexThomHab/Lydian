/**
 * What has been written on a stave: the notes and rests, bar by bar, one
 * voice per stave. Pure functions over immutable data, so editing can be tested without a
 * score and undo is just keeping the previous value.
 *
 * Every voice always fills its bar exactly. Writing works like MuseScore's note input: a new
 * note or rest overwrites whatever stood where it goes (the remainder of a note it cuts short
 * becomes rests). A note must fit in its bar (note input checks before writing). Durations
 * are in ticks (semiquaver = 1, so a demisemiquaver is 0.5).
 */
import { NOTE_VALUES, isPlain, onsets, snapTicks, splitTicks, totalTicks } from '../music/durations';
import { Note, Piece, Staff } from '../music/model';
import { Key, LETTERS, Letter, Pitch, diatonicIndex, keySignatureAlter, midi, mod, naturalAt } from '../music/theory';

export type { Staff };

export interface TranscribedBar {
  rh: Note[];
  lh: Note[];
}

export interface Transcription {
  bars: TranscribedBar[];
  /** Each bar's length in ticks. */
  lengths: number[];
  /** Compound time (6/8, 9/8): rests may be dotted, a dotted crotchet to a beat. */
  compound: boolean;
}

/** A note or rest in the transcription. */
export interface ElementRef {
  bar: number;
  staff: Staff;
  index: number;
  /** One note of a chord (its place in the pitches, low to high); missing: the whole chord or rest. */
  note?: number;
}

/** A point in time on one stave: where the next note will go. */
export interface Position {
  bar: number;
  staff: Staff;
  tick: number;
}

const EPS = 1e-6;

const multiple = (a: number, b: number) => Math.abs(a / b - Math.round(a / b)) < EPS;

/**
 * Rests filling [from, to) of a bar as they are written: a rest stays inside its beat (in
 * simple time starting on a multiple of its own length; in compound time on the quaver grid),
 * and crosses beats only to cover whole beats from a beat (a minim on beat 1 or 3 of 4/4, a
 * dotted crotchet per beat of 6/8). A whole bar is one rest where a value fits (a dotted minim
 * in 3/4).
 */
export function restsBetween(from: number, to: number, compound: boolean): Note[] {
  const beat = compound ? 6 : 4;
  const out: Note[] = [];
  let at = from;
  while (to - at > EPS) {
    const allowed = (v: number) => {
      if (at + v > to + EPS) return false;
      if (at < EPS && Math.abs(v - to) < EPS) return true;
      const plain = isPlain(v);
      const oneBeat = Math.floor(at / beat + EPS) === Math.floor((at + v) / beat - EPS);
      if (oneBeat) {
        if (multiple(at, beat) && Math.abs(v - beat) < EPS) return true;
        return plain && (compound && v >= 2 ? multiple(at, 2) : multiple(at, v));
      }
      return multiple(at, beat) && multiple(v, beat) && (compound ? multiple(v, 6) : plain && multiple(at, v));
    };
    const value = NOTE_VALUES.map((v) => v.ticks).find(allowed) ?? splitTicks(to - at)[0];
    out.push({ pitches: [], ticks: value, rest: true });
    at += value;
  }
  return out;
}

/** Every bar of the piece, empty (rests) on both staves. */
export function emptyTranscription(piece: Piece): Transcription {
  const lengths = piece.bars.map((b) => totalTicks(b.rh));
  const compound = piece.time.compound;
  return { lengths, compound, bars: lengths.map((len) => ({ rh: restsBetween(0, len, compound), lh: restsBetween(0, len, compound) })) };
}

/**
 * What was written, laid onto a new stave (another key, metre or length) rather than lost: the
 * same notes in order from the start, cut at the new bar lines and tied across them; what runs
 * past the new end is dropped, and new room is filled with rests. Given two keys, every pitch moves
 * with the tonic (the nearer way), keeping its inflection against the key: the same melody in the new key.
 */
export function relaid(t: Transcription, piece: Piece, keys?: { from: Key; to: Key }): Transcription {
  const fresh = emptyTranscription(piece);
  const up = keys ? mod(LETTERS.indexOf(keys.to.tonic) - LETTERS.indexOf(keys.from.tonic), 7) : 0;
  const steps = up > 3 ? up - 7 : up;
  const move = (p: Pitch): Pitch => {
    if (!keys || !steps) return { ...p };
    const target = naturalAt(diatonicIndex(p) + steps);
    return { ...target, alter: keySignatureAlter(keys.to, target.letter) + p.alter - keySignatureAlter(keys.from, p.letter) };
  };
  const bars: TranscribedBar[] = fresh.bars.map(() => ({ rh: [], lh: [] }));
  for (const staff of ['rh', 'lh'] as const) {
    // The stave as events: tied notes joined into one, rests in a row into one.
    const events: { pitches: Pitch[] | null; ticks: number }[] = [];
    let tied = false;
    for (const n of t.bars.flatMap((b) => b[staff])) {
      const last = events[events.length - 1];
      const pitches = n.rest ? null : n.pitches;
      if (last && (pitches ? tied && !!last.pitches : !last.pitches)) last.ticks = snapTicks(last.ticks + n.ticks);
      else events.push({ pitches: pitches && pitches.map(move), ticks: n.ticks });
      tied = !n.rest && !!n.tie;
    }
    let bar = 0;
    let at = 0;
    for (const e of events) {
      let left = e.ticks;
      while (left > EPS && bar < bars.length) {
        const length = fresh.lengths[bar];
        const chunk = snapTicks(Math.min(left, length - at));
        if (e.pitches) {
          const parts = splitTicks(chunk);
          parts.forEach((ticks, i) => {
            const tie = left - chunk > EPS || i < parts.length - 1;
            bars[bar][staff].push({ pitches: e.pitches!.map((p) => ({ ...p })), ticks, ...(tie ? { tie } : {}) });
          });
        } else bars[bar][staff].push(...restsBetween(at, at + chunk, fresh.compound));
        at = snapTicks(at + chunk);
        left = snapTicks(left - chunk);
        if (at > length - EPS) {
          bar++;
          at = 0;
        }
      }
    }
    for (; bar < bars.length; bar++, at = 0) bars[bar][staff].push(...restsBetween(at, fresh.lengths[bar], fresh.compound));
  }
  return { ...fresh, bars };
}

export function elementOf(t: Transcription, ref: ElementRef): Note | undefined {
  return t.bars[ref.bar]?.[ref.staff][ref.index];
}

/** The element starting at (or, failing that, sounding at) a position. */
export function indexAt(t: Transcription, pos: Position): number {
  const voice = t.bars[pos.bar][pos.staff];
  const starts = onsets(voice);
  const exact = starts.findIndex((s) => Math.abs(s - pos.tick) < EPS);
  if (exact >= 0) return exact;
  let last = 0;
  starts.forEach((s, i) => {
    if (s < pos.tick) last = i;
  });
  return last;
}

export function positionOf(t: Transcription, ref: ElementRef): Position {
  return { bar: ref.bar, staff: ref.staff, tick: onsets(t.bars[ref.bar][ref.staff])[ref.index] ?? 0 };
}

/** A position moved past the end of its bar becomes the start of the next; null past the last bar. */
function normalise(t: Transcription, pos: Position): Position | null {
  let { bar, tick } = pos;
  while (bar < t.lengths.length && tick >= t.lengths[bar] - EPS) {
    tick -= t.lengths[bar];
    bar++;
  }
  return bar < t.lengths.length ? { bar, staff: pos.staff, tick: Math.max(0, tick) } : null;
}

/**
 * Replaces [start, start + length) of a voice with `fill`: elements wholly inside go, one cut
 * at the start keeps its head, one cut at the end leaves rests for the rest of its length.
 */
function overwrite(voice: readonly Note[], start: number, length: number, fill: Note[], compound: boolean): Note[] {
  const end = start + length;
  const out: Note[] = [];
  let at = 0;
  let placed = false;
  const place = () => {
    if (!placed) out.push(...fill);
    placed = true;
  };
  for (const n of voice) {
    const s = at;
    const e = at + n.ticks;
    at = e;
    if (e <= start + EPS) {
      out.push(n);
      continue;
    }
    if (s >= end - EPS) {
      place();
      out.push(n);
      continue;
    }
    if (s < start - EPS) {
      const head = splitTicks(start - s);
      out.push(...head.map((ticks, i): Note => (n.rest ? { pitches: [], ticks, rest: true } : { ...n, ticks, tie: i < head.length - 1 })));
    }
    place();
    if (e > end + EPS) out.push(...restsBetween(end, e, compound));
  }
  place();
  return out;
}

/** Whether a tie from `n` can reach `next`: both notes, with the same pitches. */
function tieable(n: Note, next: Note | undefined): boolean {
  return !!next && !next.rest && !n.rest && next.pitches.length === n.pitches.length && next.pitches.every((p, k) => midi(p) === midi(n.pitches[k]));
}

/** Drops ties that no longer lead to the same notes (after an edit changed what follows). */
function tidyTies(t: Transcription): Transcription {
  for (const staff of ['rh', 'lh'] as const) {
    const all = t.bars.flatMap((b) => b[staff]);
    all.forEach((n, i) => {
      if (n.tie && !tieable(n, all[i + 1])) delete n.tie;
    });
  }
  return t;
}

/**
 * Ties a note to the next on its stave (over a bar line too), or takes its tie off. Null when
 * there is nothing to tie it to: a tie needs the next note to have the same pitches.
 */
export function setTie(t: Transcription, ref: ElementRef, on: boolean): Transcription | null {
  const n = elementOf(t, ref);
  if (!n || n.rest) return null;
  if (!on) {
    if (!n.tie) return t;
    const out = copy(t);
    delete out.bars[ref.bar][ref.staff][ref.index].tie;
    return out;
  }
  const after = step(t, ref, 1);
  if (!after || !tieable(n, elementOf(t, after))) return null;
  const out = copy(t);
  out.bars[ref.bar][ref.staff][ref.index].tie = true;
  return out;
}

const copy = (t: Transcription): Transcription => structuredClone(t);

export interface WriteResult {
  transcription: Transcription;
  /** The first element written (where the selection goes). */
  placed: ElementRef;
  /** Where the next note goes, or null at the end of the piece. */
  next: Position | null;
}

/**
 * Writes a note (or a rest, when `pitches` is null) of `ticks` at a position, overwriting what
 * was there. Whatever would run past the bar line is cut off: note input checks that a note
 * fits before writing it.
 */
export function write(t: Transcription, pos: Position, ticks: number, pitches: readonly Pitch[] | null): WriteResult {
  const out = copy(t);
  const length = Math.min(ticks, out.lengths[pos.bar] - pos.tick);
  const sorted = pitches && [...pitches].sort((a, b) => midi(a) - midi(b));
  const note: Note = sorted ? { pitches: sorted.map((p) => ({ ...p })), ticks: length } : { pitches: [], ticks: length, rest: true };
  const voice = overwrite(out.bars[pos.bar][pos.staff], pos.tick, length, [note], out.compound);
  out.bars[pos.bar][pos.staff] = voice;
  const index = onsets(voice).findIndex((s) => Math.abs(s - pos.tick) < EPS);
  return { transcription: tidyTies(out), placed: { bar: pos.bar, staff: pos.staff, index }, next: normalise(out, { ...pos, tick: pos.tick + length }) };
}

/** Adds a note to the chord at `ref` (a rest there becomes that note). */
export function addToChord(t: Transcription, ref: ElementRef, pitch: Pitch): Transcription {
  const out = copy(t);
  const n = out.bars[ref.bar][ref.staff][ref.index];
  if (!n) return t;
  if (n.rest) {
    out.bars[ref.bar][ref.staff][ref.index] = { pitches: [{ ...pitch }], ticks: n.ticks };
  } else if (!n.pitches.some((p) => midi(p) === midi(pitch))) {
    n.pitches = [...n.pitches, { ...pitch }].sort((a, b) => midi(a) - midi(b));
  }
  return tidyTies(out);
}

/** Changes every pitch of a note, or only the one note `ref.note` names (a rest is left alone). */
export function mapPitches(t: Transcription, ref: ElementRef, change: (p: Pitch) => Pitch): Transcription {
  const n = elementOf(t, ref);
  if (!n || n.rest) return t;
  const out = copy(t);
  const target = out.bars[ref.bar][ref.staff][ref.index];
  target.pitches = target.pitches.map((p, i) => (ref.note === undefined || i === ref.note ? change(p) : p)).sort((a, b) => midi(a) - midi(b));
  return tidyTies(out);
}

/** Takes one note out of a chord (the last note of a chord is left: delete the element instead). */
export function removeFromChord(t: Transcription, ref: ElementRef, note: number): Transcription {
  const n = elementOf(t, ref);
  if (!n || n.rest || n.pitches.length < 2 || !n.pitches[note]) return t;
  const out = copy(t);
  const target = out.bars[ref.bar][ref.staff][ref.index];
  target.pitches = target.pitches.filter((_, i) => i !== note);
  return tidyTies(out);
}

/** The selection on one pitch of an element, found again after its chord was re-sorted. */
export function refToPitch(t: Transcription, ref: ElementRef, pitch: Pitch): ElementRef {
  const { bar, staff, index } = ref;
  const n = elementOf(t, { bar, staff, index });
  const note = n && !n.rest ? n.pitches.findIndex((p) => midi(p) === midi(pitch)) : -1;
  return note >= 0 ? { bar, staff, index, note } : { bar, staff, index };
}

/** Gives a note or rest a new length from where it starts, overwriting what follows (or leaving rests). */
export function setDuration(t: Transcription, ref: ElementRef, ticks: number): WriteResult | null {
  const n = elementOf(t, ref);
  if (!n) return null;
  return write(t, positionOf(t, ref), ticks, n.rest ? null : n.pitches);
}

/** Turns a note into a rest of the same length. */
export function clearElement(t: Transcription, ref: ElementRef): Transcription {
  const n = elementOf(t, ref);
  if (!n || n.rest) return t;
  const out = copy(t);
  const from = positionOf(t, ref).tick;
  out.bars[ref.bar][ref.staff].splice(ref.index, 1, ...restsBetween(from, from + n.ticks, t.compound));
  return tidyTies(out);
}

/** The element before or after, across bar lines (null at either end). */
export function step(t: Transcription, ref: ElementRef, by: 1 | -1): ElementRef | null {
  const voice = t.bars[ref.bar][ref.staff];
  const index = ref.index + by;
  if (index >= 0 && index < voice.length) return { ...ref, index };
  const bar = ref.bar + by;
  if (bar < 0 || bar >= t.bars.length) return null;
  return { bar, staff: ref.staff, index: by > 0 ? 0 : t.bars[bar][ref.staff].length - 1 };
}

// ---------------------------------------------------------------------------
// Pitches
// ---------------------------------------------------------------------------

const SHARP_NAMES: [Letter, number][] = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const FLAT_NAMES: [Letter, number][] = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];

/** A MIDI note spelled with sharps (rising) or flats (falling). */
export function spell(m: number, sharps: boolean): Pitch {
  const [letter, alter] = (sharps ? SHARP_NAMES : FLAT_NAMES)[((m % 12) + 12) % 12];
  return { letter, alter, octave: Math.floor(m / 12) - 1 };
}

/** Up or down by semitones, spelled the way the move goes (as MuseScore's arrow keys do). */
export function transpose(p: Pitch, semitones: number): Pitch {
  if (semitones % 12 === 0) return { ...p, octave: p.octave + semitones / 12 };
  return spell(midi(p) + semitones, semitones > 0);
}

/**
 * The pitch written on a line or space: natural, or as the key signature has it when the key
 * signature is shown (a note on the F line in G major is F♯).
 */
export function pitchAt(diatonic: number, key: Key | null): Pitch {
  const natural = naturalAt(diatonic);
  return { ...natural, alter: key ? keySignatureAlter(key, natural.letter) : 0 };
}

/** The octave of a letter nearest the previous note (or the middle of the stave), as MuseScore picks it. */
export function nearestLetter(letter: Letter, near: Pitch | null, staff: Staff): number {
  const centre = near ? diatonicIndex(near) : staff === 'rh' ? diatonicIndex({ letter: 'B', alter: 0, octave: 4 }) : diatonicIndex({ letter: 'D', alter: 0, octave: 3 });
  const step = LETTERS.indexOf(letter);
  const base = Math.floor(centre / 7) * 7 + step;
  return [base - 7, base, base + 7].reduce((best, d) => (Math.abs(d - centre) < Math.abs(best - centre) ? d : best));
}
