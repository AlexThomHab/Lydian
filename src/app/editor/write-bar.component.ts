import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { fullName } from '../music/durations';
import { ACCIDENTAL, DOT, NOTE, REST } from '../score/glyphs';
import { DURATION_KEYS, NoteInputState } from '../note-input/note-input.state';

const DURATIONS = Object.entries(DURATION_KEYS)
  .map(([key, ticks]) => ({ ticks, key, glyph: NOTE[ticks], name: fullName(ticks) }))
  .sort((a, b) => b.ticks - a.ticks);

/**
 * The note-writing toolbar for a page with its own note input (the Stretto and Sequences pages):
 * Write notes, note values, dot and rest, accidentals, undo and redo, Clear — and whatever the
 * page adds after them. It works the page's NoteInputState.
 */
@Component({
  selector: 'app-write-bar',
  templateUrl: './write-bar.component.html',
  styleUrl: './write-bar.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WriteBarComponent {
  protected readonly input = inject(NoteInputState);
  readonly label = input('Write notes');
  protected readonly durations = DURATIONS;
  protected readonly glyph = { dot: DOT, rest: REST[4], ...ACCIDENTAL };
}
