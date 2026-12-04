import { TIME_SIGNATURES } from '../music/time-signatures';
import { KEYS, keyById } from '../music/theory';
import { blankSubjectPiece } from '../stretto/stretto-piece';

/** For tests: an empty two-stave piece to write into (8 bars of 4/4 in C, unless asked otherwise). */
export function blankPiece({
  keyId = 'C',
  timeId = '4/4',
  bars = 8,
}: { keyId?: string; timeId?: keyof typeof TIME_SIGNATURES; bars?: number } = {}) {
  return blankSubjectPiece(keyById(keyId) ?? KEYS[0], TIME_SIGNATURES[timeId], bars);
}
