import { Injectable, computed, inject, signal } from '@angular/core';
import { Piece } from '../music/model';
import { lengthName, onsets } from '../music/durations';
import { LETTERS, Letter, Pitch, diatonicIndex } from '../music/theory';
import { PlaybackService } from '../playback/playback.service';
import type { InputTarget } from '../score/hit-test';
import {
  ElementRef,
  Position,
  Staff,
  Transcription,
  WriteResult,
  addToChord,
  clearElement,
  elementOf,
  emptyTranscription,
  indexAt,
  mapPitches,
  nearestLetter,
  pitchAt,
  positionOf,
  refToPitch,
  removeFromChord,
  restsBetween,
  setDuration,
  setTie,
  step,
  transpose,
  write,
} from './transcription';

/** Everything an undo restores: the notes, which bar/staves were attempted, the selection and input cursor. */
interface EditState {
  transcription: Transcription;
  /** "bar:staff" of every bar and stave the listener has written in (kept even if they delete it all again). */
  attempted: ReadonlySet<string>;
  selected: ElementRef | null;
  cursor: Position | null;
}

const NOTHING: ReadonlySet<string> = new Set();
const keyOf = (bar: number, staff: Staff) => `${bar}:${staff}`;

/** The note values on the toolbar and their MuseScore shortcuts (1 = 64th … 7 = whole). */
export const DURATION_KEYS: Readonly<Record<string, number>> = { '2': 0.5, '3': 1, '4': 2, '5': 4, '6': 8, '7': 16 };

/** Input types that take typed text (their keys are theirs, not shortcuts). */
const TEXT_INPUTS = new Set(['text', 'number', 'search', 'email', 'url', 'tel', 'password', '']);

/**
 * Whether a key belongs to the field it was pressed in rather than to note input: anything typed
 * into a text field; arrows, Enter, Space and Home/End in a list or a disclosure. A select that
 * keeps the focus after a choice does not swallow N or the note values (as in MuseScore, where
 * shortcuts work wherever the focus is, except while typing).
 */
export function keyBelongsToField(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target?.closest) return false;
  if (target.closest('textarea, [contenteditable="true"]')) return true;
  const input = target.closest('input');
  if (input && TEXT_INPUTS.has(input.type)) return true;
  if (target.closest('select, summary, input')) return /^(Arrow|Enter$| $|Home$|End$|Page|Tab$)/.test(event.key);
  return false;
}

const HISTORY_LIMIT = 200;
const SOUND_KEY = 'note-input-sound';

/** The listener's choice to hear notes as they write them (off unless they turned it on). */
function soundPreference(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === 'on';
  } catch {
    return false;
  }
}

/**
 * Note input, modelled on MuseScore: N starts and Esc ends note input; the
 * toolbar (or keys 2–7, and . for a dot) sets the next note's value; a click on the stave, or
 * a letter A–G, writes a note at the input cursor, which then moves on by the note's length.
 * Outside note input a click selects a note; arrows change its pitch, 2–7 its length, Delete
 * turns it into a rest. Every change can be undone.
 */
@Injectable({ providedIn: 'root' })
export class NoteInputState {
  private readonly playback = inject(PlaybackService);

  /** Note input mode (N / Esc). */
  readonly active = signal(false);
  /** The next note's value, undotted (ticks), and whether it is dotted. */
  readonly base = signal(4);
  readonly dotted = signal(false);
  /** Clicks (and letters) write rests instead of notes. */
  readonly restMode = signal(false);
  /**
   * Hear each note as it is written or changed (a playback setting, off by default: the
   * listener writes by ear alone). Playback is not affected; the choice is remembered.
   */
  readonly soundOn = signal(soundPreference());
  readonly ticks = computed(() => this.base() * (this.dotted() ? 1.5 : 1));
  /** A short note when something cannot be done (shown briefly, and read out). */
  readonly message = signal('');
  /** Whether the message says something could not be done (shown as a warning), or just confirms. */
  readonly messageIsWarning = signal(false);
  private messageTimer: ReturnType<typeof setTimeout> | undefined;

  /** The piece being transcribed. */
  readonly piece = signal<Piece | null>(null);
  private readonly state = signal<EditState>({ transcription: { bars: [], lengths: [], compound: false }, attempted: NOTHING, selected: null, cursor: null });
  private past: EditState[] = [];
  private future: EditState[] = [];
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

  readonly transcription = computed(() => this.state().transcription);
  readonly selected = computed(() => this.state().selected);
  /** Whether the selected note is tied to the next. */
  readonly selectedTied = computed(() => {
    const s = this.state();
    return !!s.selected && !!elementOf(s.transcription, s.selected)?.tie;
  });
  readonly cursor = computed(() => this.state().cursor);
  readonly attempted = computed(() => this.state().attempted);
  readonly hasNotes = computed(() => this.transcription().bars.some((b) => [...b.rh, ...b.lh].some((n) => !n.rest)));

  /** Starts afresh for a new piece (a piece seen before keeps its notes) — empty, or with `initial` already written. */
  load(piece: Piece, initial?: Transcription): void {
    if (piece === this.piece()) return;
    this.piece.set(piece);
    this.state.set({ transcription: initial ?? emptyTranscription(piece), attempted: NOTHING, selected: null, cursor: null });
    this.past = [];
    this.future = [];
    this.syncHistory();
    this.active.set(false);
  }

  editable(bar: number): boolean {
    return bar >= 0 && bar < this.transcription().bars.length;
  }

  // Mode ---------------------------------------------------------------------

  toggle(): void {
    if (this.active()) this.exit();
    else this.enter();
  }

  enter(): void {
    const s = this.state();
    const start = s.selected ? positionOf(s.transcription, s.selected) : s.cursor;
    const cursor = start && this.editable(start.bar) ? start : this.firstEditable();
    if (!cursor) return;
    this.state.update((st) => ({ ...st, cursor }));
    this.active.set(true);
  }

  exit(): void {
    this.active.set(false);
  }

  private firstEditable(): Position | null {
    const bar = this.transcription().bars.findIndex((_, i) => this.editable(i));
    return bar < 0 ? null : { bar, staff: 'rh', tick: 0 };
  }

  // Values ------------------------------------------------------------------

  /** Picks a note value; with a note selected outside note input, changes that note (as MuseScore does). */
  setBase(ticks: number): void {
    this.base.set(ticks);
    this.applyLengthToSelection();
  }

  toggleDot(): void {
    this.dotted.update((d) => !d);
    this.applyLengthToSelection();
  }

  private applyLengthToSelection(): void {
    const s = this.state();
    if (this.active() || !s.selected || !this.editable(s.selected.bar)) return;
    if (!this.fits(s.selected.bar, positionOf(s.transcription, s.selected).tick, this.ticks())) return;
    const r = setDuration(s.transcription, s.selected, this.ticks());
    if (r) this.commit({ ...s, transcription: r.transcription, selected: r.placed, cursor: r.next });
  }

  toggleRest(): void {
    const s = this.state();
    // A selected note becomes a rest; otherwise the toggle decides what input writes.
    if (!this.active() && s.selected && !elementOf(s.transcription, s.selected)?.rest) {
      this.deleteSelected();
      return;
    }
    this.restMode.update((r) => !r);
  }

  // Writing -----------------------------------------------------------------

  /** A click on the stave in note input: a note (or rest) there; with Shift, added to the chord there. */
  clickAt(target: InputTarget, chord: boolean): void {
    if (!this.active()) return;
    if (!this.editable(target.bar)) return;
    const s = this.state();
    const pitch = pitchAt(target.diatonic, this.key());
    const voice = s.transcription.bars[target.bar][target.staff];
    const index = onsets(voice).findIndex((t) => Math.abs(t - target.tick) < 1e-6);
    // Shift-click on a note adds to its chord.
    if (chord && !this.restMode() && index >= 0 && !voice[index].rest) {
      const ref: ElementRef = { bar: target.bar, staff: target.staff, index };
      const t = addToChord(s.transcription, ref, pitch);
      this.commit({ ...s, transcription: t, selected: refToPitch(t, ref, pitch) });
      this.sound([pitch]);
      return;
    }
    this.writeAt({ bar: target.bar, staff: target.staff, tick: target.tick }, this.restMode() ? null : [pitch]);
  }

  /** A letter A–G in note input: at the cursor, in the octave nearest the last note; with Shift, added to the chord. */
  letter(letter: Letter, chord: boolean): void {
    const s = this.state();
    if (!this.active()) return;
    const near = this.lastPitch();
    if (chord && s.selected && this.editable(s.selected.bar)) {
      const pitch = pitchAt(nearestLetter(letter, near, s.selected.staff), this.key());
      const t = addToChord(s.transcription, s.selected, pitch);
      this.commit({ ...s, transcription: t, selected: refToPitch(t, s.selected, pitch) });
      this.sound([pitch]);
      return;
    }
    if (!s.cursor) return;
    this.writeAt(s.cursor, [pitchAt(nearestLetter(letter, near, s.cursor.staff), this.key())]);
  }

  /** Alt + a number: a note that interval above the selected note, or the chord's top note (Alt+3 a 3rd, Alt+5 a 5th), in the key. */
  addInterval(size: number): void {
    const s = this.state();
    const n = s.selected && elementOf(s.transcription, s.selected);
    if (!s.selected || !n || n.rest || !this.editable(s.selected.bar)) {
      this.say('Select a note (or write one) first — Alt + a number adds a note that interval above it.');
      return;
    }
    const from = n.pitches[s.selected.note ?? -1] ?? n.pitches.reduce((a, p) => (diatonicIndex(p) > diatonicIndex(a) ? p : a));
    const pitch = pitchAt(diatonicIndex(from) + size - 1, this.key());
    const t = addToChord(s.transcription, s.selected, pitch);
    // As in MuseScore, the note just added is selected, so Alt + numbers build the chord upwards.
    this.commit({ ...s, transcription: t, selected: refToPitch(t, s.selected, pitch) });
    this.sound([pitch]);
  }

  /**
   * + (as in MuseScore). In note input: the note just written again at the cursor, tied to it (a
   * longer note, or one held over the bar line). Otherwise: ties the selected note to the next of
   * the same pitch, or takes its tie off.
   */
  tie(): void {
    const s = this.state();
    const n = s.selected && elementOf(s.transcription, s.selected);
    if (!s.selected || !n || n.rest || !this.editable(s.selected.bar)) {
      this.say('Select a note (or write one) first — + ties it to the next note.');
      return;
    }
    const from = { bar: s.selected.bar, staff: s.selected.staff, index: s.selected.index };
    if (this.active() && s.cursor) {
      const pos = s.cursor;
      if (!this.editable(pos.bar) || !this.fits(pos.bar, pos.tick, this.ticks())) return;
      const r = write(s.transcription, pos, this.ticks(), n.pitches.map((p) => ({ ...p })));
      const tied = setTie(r.transcription, from, true);
      if (!tied) return;
      this.commit({ ...s, transcription: tied, selected: r.placed, cursor: r.next });
      if (!r.next) this.exit();
      return;
    }
    const t = setTie(s.transcription, from, !n.tie);
    if (!t) {
      this.say('A tie joins a note to the next one of the same pitch — the next note is different.');
      return;
    }
    if (t !== s.transcription) this.commit({ ...s, transcription: t });
  }

  /** 0 in note input: a rest at the cursor. */
  rest(): void {
    const s = this.state();
    if (this.active() && s.cursor) this.writeAt(s.cursor, null);
  }

  private writeAt(pos: Position, pitches: Pitch[] | null): void {
    if (!this.editable(pos.bar)) return;
    if (!this.fits(pos.bar, pos.tick, this.ticks())) return;
    const s = this.state();
    const r: WriteResult = write(s.transcription, pos, this.ticks(), pitches);
    const selected = r.placed && pitches?.length === 1 ? refToPitch(r.transcription, r.placed, pitches[0]) : r.placed;
    this.commit({ ...s, transcription: r.transcription, selected, cursor: r.next });
    if (pitches) this.sound(pitches);
    // At the end of the piece there is nowhere left to write (but a note just written can still take Shift + letters to make a chord).
    if (!r.next && !pitches) this.exit();
  }

  // Editing the selection -------------------------------------------------------

  select(ref: ElementRef | null): void {
    this.state.update((s) => ({ ...s, selected: ref && this.editable(ref.bar) ? ref : null }));
  }

  /** Up/down a semitone (Ctrl/Cmd: an octave), spelled the way it moves: the selected note, or the whole chord. */
  transposeSelected(semitones: number): void {
    this.changePitch((p) => transpose(p, semitones));
  }

  /** Sharp, flat or natural on the selected note (or every note of a selected chord). */
  setAccidental(alter: -1 | 0 | 1): void {
    this.changePitch((p) => ({ ...p, alter }));
  }

  /** Changes the selected note's pitch (or each pitch of a selected chord), keeping that note selected. */
  private changePitch(change: (p: Pitch) => Pitch): void {
    const s = this.state();
    if (!s.selected || !this.editable(s.selected.bar)) return;
    const n = elementOf(s.transcription, s.selected);
    const t = mapPitches(s.transcription, s.selected, change);
    if (!n || t === s.transcription) return;
    const one = s.selected.note !== undefined ? n.pitches[s.selected.note] : undefined;
    const selected = one ? refToPitch(t, s.selected, change(one)) : s.selected;
    this.commit({ ...s, transcription: t, selected });
    this.sound(one ? [change(one)] : (elementOf(t, s.selected)?.pitches ?? []));
  }

  /** Delete: the selected note leaves its chord (as in MuseScore); a lone note or whole chord becomes a rest. */
  deleteSelected(): void {
    const s = this.state();
    if (!s.selected || !this.editable(s.selected.bar)) return;
    const note = s.selected.note;
    const { bar, staff, index } = s.selected;
    const n = elementOf(s.transcription, s.selected);
    if (note !== undefined && n && !n.rest && n.pitches.length > 1) {
      const t = removeFromChord(s.transcription, s.selected, note);
      if (t !== s.transcription) this.commit({ ...s, transcription: t, selected: { bar, staff, index, note: Math.max(0, note - 1) } });
      return;
    }
    const t = clearElement(s.transcription, s.selected);
    if (t !== s.transcription) this.commit({ ...s, transcription: t, selected: { bar, staff, index } });
  }

  /** Alt + Up/Down: the next note up or down the selected chord. */
  selectInChord(by: 1 | -1): void {
    const s = this.state();
    const n = s.selected && elementOf(s.transcription, s.selected);
    if (!s.selected || !n || n.rest) return;
    const top = n.pitches.length - 1;
    const from = s.selected.note ?? (by > 0 ? -1 : top + 1);
    const note = Math.min(top, Math.max(0, from + by));
    this.state.set({ ...s, selected: { ...s.selected, note } });
  }

  /** Left/right: the input cursor in note input, otherwise the selection. */
  move(by: 1 | -1): void {
    const s = this.state();
    if (this.active() && s.cursor) {
      const here: ElementRef = { bar: s.cursor.bar, staff: s.cursor.staff, index: indexAt(s.transcription, s.cursor) };
      const there = step(s.transcription, here, by);
      if (there) this.state.set({ ...s, cursor: positionOf(s.transcription, there), selected: there });
      return;
    }
    if (s.selected) {
      const there = step(s.transcription, s.selected, by);
      if (there) this.state.set({ ...s, selected: there });
    }
  }

  /** Start over: every note gone and nothing attempted. */
  clearAll(): void {
    const piece = this.piece();
    if (!piece || (!this.hasNotes() && !this.attempted().size)) return;
    const empty: EditState = { transcription: emptyTranscription(piece), attempted: NOTHING, selected: null, cursor: null };
    this.commit({ ...empty, cursor: this.active() ? this.firstEditable() : null }, false);
  }

  /** Clears one bar of one stave and marks it not attempted again (the explicit reset). */
  resetAttempt(bar: number, staff: Staff): void {
    const s = this.state();
    const len = s.transcription.lengths[bar];
    if (len === undefined) return;
    const transcription = structuredClone(s.transcription);
    transcription.bars[bar][staff] = restsBetween(0, len, transcription.compound);
    const attempted = new Set(s.attempted);
    attempted.delete(keyOf(bar, staff));
    const selected = s.selected?.bar === bar && s.selected.staff === staff ? null : s.selected;
    this.commit({ ...s, transcription, attempted, selected }, false);
  }

  // Undo ----------------------------------------------------------------------

  /**
   * Records a change (undoable). Unless told otherwise, every bar and stave whose notes changed
   * becomes attempted.
   */
  private commit(next: EditState, markAttempts = true): void {
    const prev = this.state();
    if (markAttempts) {
      const attempted = new Set(next.attempted);
      next.transcription.bars.forEach((b, bar) => {
        for (const staff of ['rh', 'lh'] as const) {
          if (JSON.stringify(b[staff]) !== JSON.stringify(prev.transcription.bars[bar]?.[staff])) attempted.add(keyOf(bar, staff));
        }
      });
      next = { ...next, attempted };
    }
    this.past.push(prev);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.state.set(next);
    this.syncHistory();
  }

  undo(): void {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(this.state());
    this.state.set(prev);
    this.syncHistory();
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.state());
    this.state.set(next);
    this.syncHistory();
  }

  private syncHistory(): void {
    this.canUndo.set(this.past.length > 0);
    this.canRedo.set(this.future.length > 0);
  }

  // Keyboard ------------------------------------------------------------------

  /** Handles a key press; true when it was a note-input shortcut. */
  handleKey(e: KeyboardEvent): boolean {
    const command = e.ctrlKey || e.metaKey;
    const key = e.key;
    if (command && !e.altKey) {
      const k = key.toLowerCase();
      if (k === 'z') {
        if (e.shiftKey) this.redo();
        else this.undo();
        return true;
      }
      if (k === 'y') {
        this.redo();
        return true;
      }
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        this.transposeSelected(key === 'ArrowUp' ? 12 : -12);
        return true;
      }
      return false;
    }
    // Alt + 2–9: a note that interval above the chord's top note (as in MuseScore).
    if (e.altKey) {
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        this.selectInChord(key === 'ArrowUp' ? 1 : -1);
        return true;
      }
      const n = /^Digit([2-9])$/.exec(e.code ?? '');
      if (!n) return false;
      this.addInterval(Number(n[1]));
      return true;
    }
    if (key === 'm' || key === 'M') {
      this.toggleSound();
      return true;
    }
    if (key === 'n' || key === 'N') {
      this.toggle();
      return true;
    }
    if (key === 'Escape') {
      if (this.active()) this.exit();
      else if (this.selected()) this.select(null);
      else return false;
      return true;
    }
    if (DURATION_KEYS[key] !== undefined) {
      this.setBase(DURATION_KEYS[key]);
      return true;
    }
    if (key === '.') {
      this.toggleDot();
      return true;
    }
    if (key === '+') {
      this.tie();
      return true;
    }
    if (key === '0') {
      if (this.active()) this.rest();
      else this.toggleRest();
      return true;
    }
    const upper = key.toUpperCase();
    if (key.length === 1 && (LETTERS as readonly string[]).includes(upper) && this.active()) {
      this.letter(upper as Letter, e.shiftKey);
      return true;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      if (!this.selected()) return false;
      this.transposeSelected(key === 'ArrowUp' ? 1 : -1);
      return true;
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (!this.selected() && !this.active()) return false;
      this.move(key === 'ArrowRight' ? 1 : -1);
      return true;
    }
    if (key === 'Delete' || key === 'Backspace') {
      if (!this.selected()) return false;
      this.deleteSelected();
      return true;
    }
    return false;
  }

  // Helpers -------------------------------------------------------------------

  /** Lines and spaces follow the key signature (a note on the F line in G major is F♯). */
  private key() {
    return this.piece()?.key ?? null;
  }

  /** Whether a note of `ticks` fits in the bar from `tick`; says why not when it does not. */
  private fits(bar: number, tick: number, ticks: number): boolean {
    const room = this.transcription().lengths[bar] - tick;
    if (ticks <= room + 1e-6) return true;
    const left = lengthName(room).endsWith('beats') ? `${room / 4} crotchet beats are` : `a ${lengthName(room)} is`;
    this.say(room > 0 ? `A ${lengthName(ticks)} doesn't fit here — only ${left} left in the bar.` : `A ${lengthName(ticks)} doesn't fit in this bar.`);
    return false;
  }

  /** Shows a short message for a few seconds. */
  say(text: string, warning = true): void {
    clearTimeout(this.messageTimer);
    this.message.set(text);
    this.messageIsWarning.set(warning);
    this.messageTimer = setTimeout(() => this.message.set(''), 3500);
  }

  /** The note to pitch the next letter from: the selected (last entered) note, or the chord's top note. */
  private lastPitch(): Pitch | null {
    const s = this.state();
    const n = s.selected && elementOf(s.transcription, s.selected);
    return n && !n.rest ? (n.pitches[s.selected!.note ?? -1] ?? n.pitches[n.pitches.length - 1]) : null;
  }

  toggleSound(): void {
    this.soundOn.update((on) => !on);
    this.say(this.soundOn() ? 'Notes sound as you write them.' : 'Notes are silent as you write them — Play to hear your notes.', false);
    try {
      localStorage.setItem(SOUND_KEY, this.soundOn() ? 'on' : 'off');
    } catch {
      // (Storage unavailable: the choice lasts for this visit.)
    }
  }

  /** MuseScore sounds each note as it is written or changed (unless the listener has muted that). */
  private sound(pitches: readonly Pitch[]): void {
    if (pitches.length && this.soundOn()) void this.playback.preview(pitches);
  }
}
