import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { Piece } from '../music/model';
import { NoteInputState, keyBelongsToField } from '../note-input/note-input.state';
import { NoteInputView, ScoreComponent } from '../score/score.component';
import { WriteBarComponent } from './write-bar.component';
import { writtenPiece } from './written-piece';

/**
 * A stave to write on, as in MuseScore: the note toolbar, a hint saying what to do next, and the
 * stave with what has been written on it. N starts writing, 2–7 pick a note value, A–G write a
 * note (with Shift, add it to the chord), Alt + 2–9 adds an interval above; Space asks the page to play. It works the page's
 * NoteInputState (which the page loads with the stave and anything already written).
 *
 * Anything placed inside goes at the end of the toolbar (a Play button, say).
 */
@Component({
  selector: 'app-stave-editor',
  imports: [ScoreComponent, WriteBarComponent],
  templateUrl: './stave-editor.component.html',
  styleUrl: './stave-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'onKey($event)' },
})
export class StaveEditorComponent {
  protected readonly input = inject(NoteInputState);

  /** The blank stave being written on. */
  readonly piece = input.required<Piece>();
  /** The toolbar's name, for screen readers ("Write the subject"). */
  readonly label = input('Write notes');
  /** Writing chords: a click on a note adds to its chord (no Shift needed). */
  readonly chords = input(false);
  /** The hint before anything is written, and once something has been. */
  readonly idleHint = input('Write on the stave.');
  readonly readyHint = input('');
  /** The bar being played, to highlight. */
  readonly activeBar = input<number | null>(null);
  /** Space: the page plays what has been written. */
  readonly play = output<void>();

  protected readonly score = computed(() => writtenPiece(this.piece(), this.input.transcription()));
  protected readonly view = computed<NoteInputView>(() => ({
    active: this.input.active(),
    ticks: this.input.ticks(),
    rest: this.input.restMode(),
    cursor: this.input.cursor(),
    selected: this.input.selected(),
  }));
  /** What to say under the toolbar: a message when there is one, otherwise the page's prompt (none while writing). */
  protected readonly hint = computed<{ text: string; warning: boolean }>(() => {
    const message = this.input.message();
    if (message) return { text: message, warning: this.input.messageIsWarning() };
    if (this.input.active() || this.input.selected()) return { text: '', warning: false };
    return { text: this.input.hasNotes() && this.readyHint() ? this.readyHint() : this.idleHint(), warning: false };
  });

  protected onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || keyBelongsToField(event)) return;
    if (event.key === ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) this.play.emit();
      return;
    }
    if (this.input.handleKey(event)) event.preventDefault();
  }
}
