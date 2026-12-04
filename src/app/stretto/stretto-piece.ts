/**
 * Between the stretto search (music/stretto.ts) and the screen: the blank stave the subject is
 * written on, the subject read back from what was written, and each stretto as a piece the
 * score can draw and playback can play.
 */
import { snapTicks, splitTicks } from '../music/durations';
import type { TimeSignature } from '../music/time-signatures';
import type { Bar, Note, Piece } from '../music/model';
import { LineNote, Stretto, Subject, SubjectNote, describeHorizontal, describeVertical } from '../music/stretto';
import { Key, Pitch, diatonicIndex, midi } from '../music/theory';
import { Transcription, restsBetween } from '../note-input/transcription';

const EPS = 1e-6;
/** The tempo strettos (and the subject) play at by default. */
export const STRETTO_BPM = 72;

function tempoFor(time: TimeSignature, bpm: number): Piece['tempo'] {
  return { bpm, beatUnit: time.compound ? 'qd' : time.beatTicks === 2 ? '8' : 'q', marking: '' };
}

function pieceOf(key: Key, time: TimeSignature, bars: Bar[], title: string, bpm: number): Piece {
  return {
    title,
    key,
    mode: key.mode,
    time,
    tempo: tempoFor(time, bpm),
    bars,
    // (The BPM box sets the speed: no tempo mark on the stave.)
    hideTempo: true,
  };
}

/** Empty bars to write the subject in, on the treble stave (the left hand rests, not drawn). */
export function blankSubjectPiece(key: Key, time: TimeSignature, barCount: number, bpm = STRETTO_BPM): Piece {
  const bars = Array.from({ length: barCount }, (): Bar => ({
    harmony: [],
    rh: restsBetween(0, time.barTicks, time.compound),
    lh: restsBetween(0, time.barTicks, time.compound),
  }));
  // A single melody: written on the treble stave alone (the strettos found are drawn on two).
  return { ...pieceOf(key, time, bars, 'Subject', bpm), trebleOnly: true };
}

export type SubjectRead = { subject: Subject; error?: undefined } | { subject?: undefined; error: string };

/**
 * The subject as written: one stave's notes in order, tied notes joined, leading and trailing
 * rests dropped (remembering where in the bar it starts, so its beats stay where they were).
 */
export function readSubject(t: Transcription, key: Key, time: TimeSignature): SubjectRead {
  const hasNotes = (staff: 'rh' | 'lh') => t.bars.some((b) => b[staff].some((n) => !n.rest));
  const [rh, lh] = [hasNotes('rh'), hasNotes('lh')];
  if (!rh && !lh) return { error: 'Write a subject first: press Write notes (N), then click the stave.' };
  if (rh && lh) return { error: 'Write the subject on one stave only — it is a single melody.' };
  const staff = rh ? 'rh' : 'lh';
  const notes: SubjectNote[] = [];
  let tiedFrom: Note | null = null;
  for (const n of t.bars.flatMap((b) => b[staff])) {
    if (!n.rest && n.pitches.length > 1) return { error: 'The subject must be a single melody line — remove the chords.' };
    const pitch: Pitch | null = n.rest ? null : n.pitches[0];
    const last = notes[notes.length - 1];
    if (tiedFrom && pitch && last?.pitch && midi(last.pitch) === midi(pitch)) last.ticks = snapTicks(last.ticks + n.ticks);
    else if (!pitch && last && !last.pitch) last.ticks = snapTicks(last.ticks + n.ticks);
    else notes.push({ pitch: pitch && { ...pitch }, ticks: n.ticks });
    tiedFrom = !n.rest && n.tie ? n : null;
  }
  const leading = notes[0] && !notes[0].pitch ? notes[0].ticks : 0;
  let from = 0;
  let to = notes.length;
  while (from < to && !notes[from].pitch) from++;
  while (to > from && !notes[to - 1].pitch) to--;
  const trimmed = notes.slice(from, to);
  if (trimmed.filter((n) => n.pitch).length < 2) return { error: 'Write at least two notes for the subject.' };
  return { subject: { notes: trimmed, key, time, startTick: leading % time.barTicks } };
}

/** One voice, laid out in bars from `offset` ticks into the first: notes split at bar lines (tied), rests filled in. */
function voiceBars(line: readonly LineNote[], offset: number, barCount: number, time: TimeSignature): Note[][] {
  const B = time.barTicks;
  // The voice's notes in absolute time; everything else is rest.
  const spans = line.filter((n) => n.pitch).map((n) => ({ pitch: n.pitch!, from: n.start + offset, to: n.start + offset + n.ticks }));
  return Array.from({ length: barCount }, (_, b) => {
    const [start, end] = [b * B, (b + 1) * B];
    const out: Note[] = [];
    let at = start;
    for (const s of spans) {
      if (s.to <= start + EPS || s.from >= end - EPS) continue;
      const from = Math.max(s.from, start);
      const to = Math.min(s.to, end);
      if (from > at + EPS) out.push(...restsBetween(at - start, from - start, time.compound));
      const lengths = splitTicks(snapTicks(to - from));
      lengths.forEach((ticks, i) => {
        const last = i === lengths.length - 1 && to >= s.to - EPS;
        out.push({ pitches: [{ ...s.pitch }], ticks, ...(last ? {} : { tie: true }) });
      });
      at = to;
    }
    if (at < end - EPS) out.push(...restsBetween(at - start, B, time.compound));
    return out;
  });
}

/** "Voice 2 at the 5th above, after 2 beats; voice 3 …" — each later entry's displacement. */
export function describeEntries(s: Stretto, time: TimeSignature): string {
  return s.entries
    .slice(1)
    .map((e, i) => `${s.entries.length > 2 ? `voice ${i + 2} ` : ''}${describeVertical(e.vertical)}, ${describeHorizontal(e.horizontal, time)}`)
    .join('; ');
}

/** Middle C as a diatonic index: one ledger line above the bass stave. */
const MIDDLE_C = 4 * 7;

const octaveDown = (notes: readonly LineNote[], octaves: number): LineNote[] =>
  notes.map((n) => (n.pitch ? { ...n, pitch: { ...n.pitch, octave: n.pitch.octave - octaves } } : n));

/**
 * The whole stretto moved down by as few octaves as put the lowest voice on the bass stave (no
 * higher than middle C), the other voices moving with it, so the intervals stay as they are.
 */
function lowered(lines: readonly LineNote[][]): LineNote[][] {
  const lowest = lines[lines.length - 1].filter((n) => n.pitch).map((n) => diatonicIndex(n.pitch!));
  const octaves = Math.max(0, Math.ceil((Math.max(...lowest) - MIDDLE_C) / 7));
  return lines.map((l) => octaveDown(l, octaves));
}

/**
 * A stretto as a piece, on a treble and a bass stave, moved down by octaves to read easily (see
 * `lowered`). Two voices: the upper on the treble stave, the lower on the bass. Three voices:
 * the top two on the treble stave (stems up and down), the lowest on the bass stave.
 */
export function strettoPiece(subject: Subject, s: Stretto, bpm = STRETTO_BPM): Piece {
  const { time, key } = subject;
  const offset = subject.startTick ?? 0;
  const lines = lowered(s.order.map((i) => s.entries[i].notes));
  const end = Math.max(...lines.flat().map((n) => n.start + n.ticks)) + offset;
  const barCount = Math.max(1, Math.ceil(end / time.barTicks - EPS));
  const laid = lines.map((l) => voiceBars(l, offset, barCount, time));
  const title = `Stretto: ${describeEntries(s, time)}`;
  if (lines.length === 2) {
    const bars = laid[0].map((notes, b): Bar => ({ harmony: [], rh: notes, lh: laid[1][b] }));
    return pieceOf(key, time, bars, title, bpm);
  }
  const [top, middle, bottom] = laid;
  const bars = top.map((notes, b): Bar => ({ harmony: [], rh: notes, lh: bottom[b], voices: { s: notes, a: middle[b], t: [], b: bottom[b] } }));
  return pieceOf(key, time, bars, title, bpm);
}
