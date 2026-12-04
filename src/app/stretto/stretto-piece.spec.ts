import { totalTicks } from '../music/durations';
import { TIME_SIGNATURES } from '../music/time-signatures';
import { findStrettos } from '../music/stretto';
import { keyById, midi } from '../music/theory';
import { emptyTranscription, write } from '../note-input/transcription';
import { blankSubjectPiece, readSubject, strettoPiece } from './stretto-piece';

const C = keyById('C')!;
const T44 = TIME_SIGNATURES['4/4'];
const pitch = (letter: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B', octave = 4) => ({ letter, alter: 0, octave });

/** Writes notes on the treble stave from the start of bar 1 (or from `tick`). */
function written(notes: [ReturnType<typeof pitch> | null, number][], tick = 0, barCount = 2) {
  const blank = blankSubjectPiece(C, T44, barCount);
  let t = emptyTranscription(blank);
  let at = tick;
  for (const [p, ticks] of notes) {
    const bar = Math.floor(at / T44.barTicks);
    t = write(t, { bar, staff: 'rh', tick: at - bar * T44.barTicks }, ticks, p && [p]).transcription;
    at += ticks;
  }
  return t;
}

describe('the subject stave', () => {
  it('starts as empty bars in the chosen key and metre', () => {
    const blank = blankSubjectPiece(C, TIME_SIGNATURES['6/8'], 3);
    expect(blank.bars.length).toBe(3);
    for (const b of blank.bars) {
      expect(totalTicks(b.rh)).toBe(12);
      expect(b.rh.every((n) => n.rest)).toBe(true);
    }
  });

  it('reads back the written melody, without leading or trailing rests, remembering where it starts', () => {
    const t = written([[pitch('C'), 4], [pitch('E'), 4], [pitch('G'), 4]], 4);
    const r = readSubject(t, C, T44);
    expect(r.error).toBeUndefined();
    expect(r.subject!.notes.map((n) => [n.pitch && midi(n.pitch), n.ticks])).toEqual([
      [60, 4],
      [64, 4],
      [67, 4],
    ]);
    expect(r.subject!.startTick).toBe(4);
  });

  it('joins tied notes into one', () => {
    let t = written([[pitch('C'), 4], [pitch('D'), 12], [pitch('D'), 4], [pitch('E'), 4]]);
    // Tie the D across the bar line.
    t = structuredClone(t);
    t.bars[0].rh[1].tie = true;
    const r = readSubject(t, C, T44);
    expect(r.subject!.notes.map((n) => n.ticks)).toEqual([4, 16, 4]);
  });

  it('explains what is wrong with an unusable subject', () => {
    expect(readSubject(emptyTranscription(blankSubjectPiece(C, T44, 2)), C, T44).error).toMatch(/Write a subject/);
    expect(readSubject(written([[pitch('C'), 4]]), C, T44).error).toMatch(/two notes/);
    const both = written([[pitch('C'), 4], [pitch('E'), 4]]);
    both.bars[1].lh[0] = { pitches: [pitch('C', 3)], ticks: 4 };
    expect(readSubject(both, C, T44).error).toMatch(/one stave/);
  });
});

describe('a stretto as a piece', () => {
  const subject = readSubject(
    written([[pitch('C'), 4], [pitch('G'), 4], [pitch('F'), 2], [pitch('E'), 2], [pitch('D'), 2], [pitch('C'), 2], [pitch('D'), 4], [pitch('B', 3), 4], [pitch('C'), 8]], 0, 3),
    C,
    T44,
  ).subject!;
  const results = findStrettos(subject).results;

  it('fills every bar exactly, on both staves', () => {
    for (const s of results) {
      const piece = strettoPiece(subject, s);
      for (const b of piece.bars) {
        expect(totalTicks(b.rh)).toBe(16);
        expect(totalTicks(b.lh)).toBe(16);
      }
    }
  });

  it('puts the upper entry on the treble stave and keeps every note, tied across bar lines', () => {
    const s = results[0];
    const piece = strettoPiece(subject, s);
    const upper = s.entries[s.order[0]].notes;
    // Rejoin tied notes and compare with the entry's notes.
    const heard: number[] = [];
    let tied = false;
    for (const n of piece.bars.flatMap((b) => b.rh)) {
      if (!n.rest && !tied) heard.push(midi(n.pitches[0]));
      tied = !!n.tie;
    }
    // The whole stretto may be moved down by octaves, to read on the treble and bass staves.
    const written = upper.filter((n) => n.pitch).map((n) => midi(n.pitch!));
    const shift = written[0] - heard[0];
    expect(shift % 12).toBe(0);
    expect(heard).toEqual(written.map((m) => m - shift));
  });

  it('moves the stretto down so the lower voice reads on the bass stave', () => {
    for (const s of results) {
      const piece = strettoPiece(subject, s);
      const low = piece.bars.flatMap((b) => b.lh).filter((n) => !n.rest).map((n) => midi(n.pitches[0]));
      // No higher than middle C (sharpened, at most).
      expect(Math.max(...low)).toBeLessThanOrEqual(61);
      const written = Math.max(...s.entries[s.order[1]].notes.filter((n) => n.pitch).map((n) => midi(n.pitch!)));
      // Moved down only when it lay above middle C, and then by no more than that needs.
      if (written <= 61) expect(Math.max(...low)).toBe(written);
      else expect(Math.max(...low) + 12).toBeGreaterThan(61);
    }
  });

  it('names the stretto in its title', () => {
    expect(strettoPiece(subject, results[0]).title).toMatch(/^Stretto: at the .+, after .+/);
  });

  it('writes three voices as two on the treble stave and one on the bass, every bar full', () => {
    const three = findStrettos(subject, { voices: 3 }).results;
    expect(three.length).toBeGreaterThan(0);
    const piece = strettoPiece(subject, three[0]);
    expect(piece.title).toMatch(/voice 2 .+; voice 3 /);
    for (const b of piece.bars) {
      expect(b.voices).toBeDefined();
      for (const v of [b.voices!.s, b.voices!.a, b.voices!.b]) expect(totalTicks(v)).toBe(16);
      expect(b.voices!.t).toEqual([]);
    }
  });
});
