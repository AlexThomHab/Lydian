/**
 * Turns a Piece into timed playback events.
 *
 * Pure and independent of Tone.js, so it can be unit-tested. Times are in seconds from the
 * start of playback.
 */
import { Note, Piece } from '../music/model';
import { midi } from '../music/theory';
import { totalTicks } from '../music/durations';

export interface ScheduledNote {
  time: number;
  duration: number;
  midis: number[];
  velocity: number;
}

export interface Schedule {
  notes: ScheduledNote[];
  /** When each bar starts, for the current-bar indicator. */
  bars: { bar: number; time: number }[];
  /** When the last bar ends. */
  end: number;
}

/** How much of its written length a note sounds: a little short, so repeated notes are heard. */
const LEGATO = 0.95;

export function buildSchedule(piece: Piece, bpm: number): Schedule {
  const secondsPerTick = 60 / bpm / piece.time.beatTicks;
  const barStarts: number[] = [];
  const endTick = piece.bars.reduce((start, bar, i) => ((barStarts[i] = start), start + totalTicks(bar.rh)), 0);

  // Each voice with its loudness, the top one a little louder: the two staves, or (three
  // voices) the two sharing the treble stave and the one on the bass.
  const voices: [Note[][], number][] = piece.bars[0]?.voices
    ? [
        [piece.bars.map((b) => b.voices!.s), 0.72],
        [piece.bars.map((b) => b.voices!.a), 0.5],
        [piece.bars.map((b) => b.voices!.t), 0.5],
        [piece.bars.map((b) => b.voices!.b), 0.62],
      ]
    : [
        [piece.bars.map((b) => b.rh), 0.75],
        [piece.bars.map((b) => b.lh), 0.55],
      ];

  const notes: ScheduledNote[] = [];
  for (const [bars, velocity] of voices) {
    const line = bars.flatMap((list, i) => {
      let tick = barStarts[i];
      return list.map((note) => ({ note, start: (tick += note.ticks) - note.ticks }));
    });
    for (let i = 0; i < line.length; i++) {
      const { note, start } = line[i];
      // A tied note sounds once, for the combined length.
      let last = line[i];
      while (last.note.tie && line[i + 1]) last = line[++i];
      if (note.rest) continue;
      notes.push({
        time: start * secondsPerTick,
        duration: (last.start + last.note.ticks - start) * secondsPerTick * LEGATO,
        midis: note.pitches.map(midi),
        velocity,
      });
    }
  }
  notes.sort((a, b) => a.time - b.time);

  const bars = barStarts.map((tick, bar) => ({ bar, time: tick * secondsPerTick }));
  return { notes, bars, end: endTick * secondsPerTick };
}
