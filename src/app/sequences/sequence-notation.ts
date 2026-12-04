/**
 * Between the canonic sequence engine (music/canon) and the stave: chords read from what was
 * written, the generated sequence voiced as the chords were written, and a framework drawn as
 * notation — the chords as voiced, each voice's anchors coloured. All on the treble stave alone.
 */
import { TIME_SIGNATURES } from '../music/time-signatures';
import type { Bar, Note, Piece } from '../music/model';
import { Key, Pitch, diatonicIndex, midi } from '../music/theory';
import { ScaleId, chordName, identifyChord, transposeBy, transposeInScale } from '../music/canon/harmony';
import type { Chord } from '../music/canon/harmony';
import { CanonResult } from '../music/canon/engine';
import { Displacement } from '../music/canon/sequence-generator';
import type { BarMarks } from '../score/engraving';
import { Transcription, restsBetween } from '../note-input/transcription';

/** A chord as written: its notes on each stave, and what it is. */
export interface VoicedChord {
  rh: Pitch[];
  lh: Pitch[];
  chord: Chord;
}

/** The speed the page starts at (crotchets a minute). */
export const SEQUENCE_BPM = 72;
export { VOICE_COLOURS } from '../music/voices';
import { VOICE_COLOURS } from '../music/voices';
const EPS = 1e-6;
const byPitch = (a: Pitch, b: Pitch) => midi(a) - midi(b) || diatonicIndex(a) - diatonicIndex(b);

export type ChordsRead = { chords: VoicedChord[]; error?: undefined } | { chords?: undefined; error: string };

/**
 * The chords written on both staves, in order: a new chord wherever the notes sounding together
 * change (a held or tied chord is one chord). Each must be at least two notes stacked in thirds.
 */
export function readChords(t: Transcription, barTicks: number): ChordsRead {
  const spans = (['rh', 'lh'] as const).flatMap((staff) => {
    const out: { staff: 'rh' | 'lh'; pitch: Pitch; from: number; to: number }[] = [];
    t.bars.forEach((bar, b) => {
      let at = b * barTicks;
      for (const n of bar[staff]) {
        if (!n.rest) for (const pitch of n.pitches) out.push({ staff, pitch, from: at, to: at + n.ticks });
        at += n.ticks;
      }
    });
    return out;
  });
  const onsets = [...new Set(spans.map((s) => s.from))].sort((a, b) => a - b);
  const chords: VoicedChord[] = [];
  let lastKey = '';
  for (const t0 of onsets) {
    const sounding = spans.filter((s) => s.from <= t0 + EPS && t0 < s.to - EPS);
    const key = [...new Set(sounding.map((s) => `${s.pitch.letter}${s.pitch.alter}`))].sort().join(' ');
    if (!sounding.length || key === lastKey) continue;
    lastKey = key;
    const chord = identifyChord(sounding.map((s) => s.pitch));
    const names = [...new Set(sounding.map((s) => `${s.pitch.letter}${['♭', '', '♯'][s.pitch.alter + 1] ?? ''}`))].join(' ');
    if (sounding.length < 2 || new Set(sounding.map((s) => `${s.pitch.letter}${s.pitch.alter}`)).size < 2) {
      return { error: `Chord ${chords.length + 1} is a single note (${names}) — write at least two notes together (click on a note to add another to it, or Shift + a letter).` };
    }
    if (!chord) return { error: `Chord ${chords.length + 1} (${names}) isn't a chord built in thirds.` };
    chords.push({
      rh: sounding.filter((s) => s.staff === 'rh').map((s) => ({ ...s.pitch })).sort(byPitch),
      lh: sounding.filter((s) => s.staff === 'lh').map((s) => ({ ...s.pitch })).sort(byPitch),
      chord,
    });
  }
  if (!chords.length) return { error: 'Write two chords first: press Write notes (N), type a letter, then Shift + letters to add the other notes.' };
  return { chords };
}

/** The sequence voiced as the two chords were written: each repetition moves every note by the displacement. */
export function voiceSequence(initial: readonly [VoicedChord, VoicedChord], events: readonly Chord[], d: Displacement, key: Key, scale: ScaleId): VoicedChord[] {
  return events.map((chord, k) => {
    const r = Math.floor(k / 2);
    const steps = r * d.direction * d.steps;
    const move = (p: Pitch) => (d.mode === 'diatonic' ? transposeInScale(p, steps, key, scale) : transposeBy(p, { steps, semitones: r * d.direction * d.semitones }));
    const source = initial[k % 2];
    return { rh: source.rh.map(move), lh: source.lh.map(move), chord };
  });
}

const whole = (pitches: Pitch[], ticks: number): Note[] => (pitches.length ? [{ pitches: [...pitches].sort(byPitch), ticks }] : restsBetween(0, ticks, false));

function piece(key: Key, bars: Bar[], title: string): Piece {
  const time = TIME_SIGNATURES['4/4'];
  return { title, key, mode: key.mode, time, tempo: { bpm: SEQUENCE_BPM, beatUnit: 'q', marking: '' }, bars, trebleOnly: true, hideTempo: true };
}

/** A blank stave (treble only) to write chords on. */
export function blankChordsPiece(key: Key, barCount: number, title = 'Your chords'): Piece {
  const ticks = TIME_SIGNATURES['4/4'].barTicks;
  return piece(key, Array.from({ length: barCount }, (): Bar => ({ harmony: [], rh: restsBetween(0, ticks, false), lh: restsBetween(0, ticks, false) })), title);
}

const samePitch = (a: Pitch, b: Pitch) => midi(a) === midi(b) && diatonicIndex(a) === diatonicIndex(b);

/**
 * How many of a framework's anchor notes are not already in the chords as voiced: 0 when the
 * stretto lies in the written voicing; otherwise the notes it adds to it (each counted once).
 */
export function addedNotes(voiced: readonly VoicedChord[], result: CanonResult): number {
  const added: { event: number; pitch: Pitch }[] = [];
  for (const a of result.unfolded.anchors) {
    const v = voiced[a.event];
    const inVoicing = !!v && [...v.rh, ...v.lh].some((p) => samePitch(p, a.pitch));
    if (!inVoicing && !added.some((x) => x.event === a.event && samePitch(x.pitch, a.pitch))) added.push(a);
  }
  return added.length;
}

/**
 * A framework as notation, a chord a bar: each chord as voiced, with the anchors each voice begins
 * A and B on added to it and coloured — voice 1 blue, voice 2 green (a unison in voice 1's colour).
 * With the colours, by bar.
 */
export function frameworkNotation(key: Key, voiced: readonly VoicedChord[], result: CanonResult): { piece: Piece; marks: Map<number, BarMarks> } {
  const ticks = TIME_SIGNATURES['4/4'].barTicks;
  const marks = new Map<number, BarMarks>();
  const bars = voiced.map((v, event): Bar => {
    const anchors = result.unfolded.anchors.filter((a) => a.event === event);
    const pitches: Pitch[] = [];
    for (const p of [...v.rh, ...v.lh, ...anchors.map((a) => a.pitch)]) if (!pitches.some((q) => samePitch(p, q))) pitches.push(p);
    pitches.sort(byPitch);
    const colours = pitches.map((p) => {
      const a = anchors.find((x) => samePitch(x.pitch, p));
      return a ? VOICE_COLOURS[a.voice] : null;
    });
    marks.set(event, { rh: [colours], lh: [] });
    return { harmony: [{ symbol: chordName(v.chord), at: 0 }], rh: whole(pitches, ticks), lh: whole([], ticks) };
  });
  return { piece: piece(key, bars, 'Framework'), marks };
}
