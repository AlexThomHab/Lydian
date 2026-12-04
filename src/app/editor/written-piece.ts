import type { Bar, Piece } from '../music/model';
import { Transcription } from '../note-input/transcription';
import { NoteInputState } from '../note-input/note-input.state';

/** A page's own note input: a fresh note-input state for each page. */
export const NOTE_INPUT_PROVIDERS = [NoteInputState];

/**
 * A blank stave with what has been written on it: the transcription's notes, each bar keeping
 * the stave's own harmony. A transcription of another length (for another stave) leaves it blank.
 */
export function writtenPiece(blank: Piece, t: Transcription | null | undefined): Piece {
  if (!t || t.bars.length !== blank.bars.length) return blank;
  return { ...blank, bars: t.bars.map((b, i): Bar => ({ harmony: blank.bars[i].harmony, rh: b.rh, lh: b.lh })) };
}
