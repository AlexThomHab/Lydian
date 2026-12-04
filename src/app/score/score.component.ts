import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Piece, Staff } from '../music/model';
import { isPlain } from '../music/durations';
import { BarBox, BarMarks, Drawing, PageLayout, ScoreView, drawPiece, loadVexFlow } from './engraving';
import { DOT, FLAG_DOWN, FLAG_UP, REST, headFor } from './glyphs';
import { InputTarget, topLineOf, elementAt, inputTargetAt, ledgerLines, yOf } from './hit-test';

/** MuseScore's selection blue, for the selected notehead (a lone notehead keeps its stem black, as there). */
const SELECTED = '#1c67d1';

/** A note or rest written on the score. */
export interface NoteRefOnScore {
  bar: number;
  staff: Staff;
  index: number;
  /** One notehead of a chord (low to high); missing: the whole chord or rest. */
  note?: number;
}

/** Note input's state, as the score needs it to draw the ghost note and the input cursor. */
export interface NoteInputView {
  /** Note input mode is on. */
  active: boolean;
  /** The next note's length (ticks) and whether it is a rest. */
  ticks: number;
  rest: boolean;
  cursor: { bar: number; staff: Staff; tick: number } | null;
  selected: NoteRefOnScore | null;
}


/**
 * The score: renders a piece (see engraving.ts). When writable it lets the user select a
 * note, and — in note input — shows a ghost of the next note under the pointer and writes it
 * on a click.
 */
@Component({
  selector: 'app-score',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // VexFlow inserts the SVG itself, so styles must reach it without view encapsulation.
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="score" #host role="img" [attr.aria-label]="label()"></div>
    @if (writable()) {
      @for (box of boxes(); track $index) {
        <button
          type="button"
          class="bar-target"
          [attr.data-bar]="$index"
          [style.left.%]="box.x * 100"
          [style.top.%]="box.y * 100"
          [style.width.%]="box.w * 100"
          [style.height.%]="box.h * 100"
          [attr.aria-label]="'Bar ' + ($index + 1)"
          (pointerdown)="onPointerDown($event)"
        ></button>
      }
    }
    @if (highlight(); as box) {
      <div
        class="highlight"
        [style.left.%]="box.x * 100"
        [style.top.%]="box.y * 100"
        [style.width.%]="box.w * 100"
        [style.height.%]="box.h * 100"
      ></div>
    }
    @if (writable() && drawing(); as d) {
      <svg class="input-overlay" [attr.viewBox]="'0 0 ' + d.width + ' ' + d.height" aria-hidden="true">
        @if (cursorBox(); as c) {
          <rect class="input-cursor" [attr.x]="c.x" [attr.y]="c.y" [attr.width]="c.w" [attr.height]="c.h" rx="1" />
        }
        @if (ghost(); as g) {
          <g class="ghost" [class.invalid]="!g.fits">
            @for (ly of g.ledgers; track ly) {
              <line [attr.x1]="g.x - 5" [attr.x2]="g.x + 17" [attr.y1]="ly" [attr.y2]="ly" />
            }
            @if (g.stem; as st) {
              <line class="stem" [attr.x1]="st.x" [attr.x2]="st.x" [attr.y1]="st.y1" [attr.y2]="st.y2" />
            }
            <text [attr.x]="g.x" [attr.y]="g.y">{{ g.glyph }}</text>
            @if (g.flag; as f) {
              <text [attr.x]="f.x" [attr.y]="f.y">{{ f.glyph }}</text>
            }
            @if (g.dot; as dt) {
              <text [attr.x]="dt.x" [attr.y]="dt.y">{{ dotGlyph }}</text>
            }
            @if (!g.fits) {
              <text class="warning" [attr.x]="g.x - 3" [attr.y]="g.top - 20">Too long for this bar</text>
            }
          </g>
        }
      </svg>
    }
    @if (writable() && noteInput()?.active) {
      <div
        class="input-surface"
        (pointermove)="onInputMove($event)"
        (pointerleave)="pointer.set(null)"
        (pointerdown)="onInputDown($event)"
      ></div>
    }
    @if (error()) {
      <p class="error">The score could not be drawn: {{ error() }}</p>
    }
  `,
  styles: `
    app-score {
      display: block;
      position: relative;
    }
    app-score .score svg {
      display: block;
      width: 100%;
      height: auto;
    }
    /* The bar being played: a light wash of yellow, the same in both modes. */
    app-score .highlight {
      position: absolute;
      background: rgb(255 196 0 / 0.12);
      border-radius: 4px;
      pointer-events: none;
    }
    app-score .bar-target {
      position: absolute;
      padding: 0;
      border: 2px solid transparent;
      border-radius: 4px;
      background-color: transparent;
      cursor: pointer;
      user-select: none;
      -webkit-user-select: none;
      /* Dragging across bars selects them, rather than scrolling the page. */
      touch-action: none;
    }
    /* No outline on hover (as in MuseScore): the cursor shows where a note will go. */
    app-score .bar-target:hover {
      border-color: transparent;
    }
    /* No focus box round a clicked bar, but one when the keyboard reaches it, so a keyboard
       user can see where they are. */
    app-score .bar-target:focus {
      outline: none;
    }
    app-score .bar-target:focus-visible {
      outline: 2px solid var(--accent, #8a3b12);
      outline-offset: -2px;
    }
    /* Note input: the ghost note, the input cursor and the selected note, drawn over the score. */
    app-score .input-overlay {
      position: absolute;
      inset: 0;
      width: 100%;
      height: auto;
      pointer-events: none;
    }
    app-score .ghost text {
      font-family: Bravura, serif;
      font-size: 40px;
      fill: rgb(28 103 209 / 0.6);
    }
    app-score .ghost line {
      stroke: rgb(28 103 209 / 0.6);
      stroke-width: 1.3;
    }
    app-score .ghost line.stem {
      stroke-width: 1.2;
    }
    app-score .ghost.invalid text {
      fill: rgb(217 48 37 / 0.6);
    }
    app-score .ghost.invalid line {
      stroke: rgb(217 48 37 / 0.6);
    }
    app-score .ghost text.warning {
      font-family: var(--sans, sans-serif);
      font-size: 12px;
      font-weight: 600;
      fill: rgb(217 48 37);
    }
    app-score .input-cursor {
      fill: rgb(28 103 209 / 0.8);
    }
    app-score .input-surface {
      position: absolute;
      inset: 0;
      cursor: crosshair;
      touch-action: none;
    }
    app-score .error {
      color: #b3261e;
    }
    @media print {
      app-score .bar-target,
      app-score .highlight,
      app-score .input-overlay,
      app-score .input-surface {
        display: none;
      }
    }
  `,
})
export class ScoreComponent {
  readonly piece = input.required<Piece>();
  /** Index of the bar to highlight during playback, or null. */
  readonly activeBar = input<number | null>(null);
  /** The score takes clicks: notes to select, and note input. */
  readonly writable = input(false);
  /** Note input, or null when the score is not editable. */
  readonly noteInput = input<NoteInputView | null>(null);
  /** Notehead colours, by bar. */
  readonly marks = input<ReadonlyMap<number, BarMarks> | undefined>(undefined);
  /** A click on a written note (or rest) outside note input; null for elsewhere. */
  readonly noteClick = output<NoteRefOnScore | null>();
  /** A click on the stave in note input: where, and whether Shift was held (add to the chord). */
  readonly inputClick = output<{ target: InputTarget; chord: boolean }>();

  protected readonly error = signal('');
  protected readonly boxes = signal<BarBox[]>([]);
  protected readonly drawing = signal<Drawing | null>(null);
  /** The pointer over the score in note input (score units), or null when it is elsewhere. */
  protected readonly pointer = signal<{ x: number; y: number } | null>(null);
  /** Where note input would write under the pointer: snapped to the next note's rhythmic grid. */
  protected readonly hover = computed<InputTarget | null>(
    () => {
      const p = this.pointer();
      const d = this.drawing();
      const input = this.noteInput();
      if (!p || !d || !input?.active) return null;
      const t = inputTargetAt(d.bars, p.x, p.y, input.ticks, this.piece().time.compound);
      return t;
    },
    // Only a change of place, pitch or fit redraws the ghost.
    { equal: (a, b) => a?.bar === b?.bar && a?.staff === b?.staff && a?.tick === b?.tick && a?.diatonic === b?.diatonic && a?.fits === b?.fits && a?.endX === b?.endX },
  );
  protected readonly dotGlyph = DOT;
  /** How wide the score is on screen (CSS pixels), measured as it resizes. */
  private readonly screenWidth = signal(0);
  /**
   * The page to lay out for that width: on a narrow screen a narrower page with fewer bars a line,
   * so the notes stay big enough to read and click (rather than four bars shrunk to fit).
   */
  private readonly layout = computed<PageLayout | undefined>(
    () => {
      const w = this.screenWidth();
      if (w && w < 480) return { width: 440, barsPerLine: 1 };
      if (w && w < 760) return { width: 760, barsPerLine: 2 };
      return undefined;
    },
    { equal: (a, b) => a?.width === b?.width && a?.barsPerLine === b?.barsPerLine },
  );
  private readonly view = computed<ScoreView>(() => ({
    marks: this.withSelection(this.marks()),
    layout: this.layout(),
  }));
  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private renderToken = 0;

  protected readonly label = () => `Sheet music: ${this.piece().title}`;

  /** A pointer position in score units (the drawing's own coordinates). */
  private toScore(event: { clientX: number; clientY: number }): { x: number; y: number } | null {
    const d = this.drawing();
    const svg = this.host().nativeElement.querySelector('svg');
    if (!d || !svg) return null;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: ((event.clientX - r.left) * d.width) / r.width, y: ((event.clientY - r.top) * d.height) / r.height };
  }

  protected onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    // A click does not focus the bar (its focus outline is for keyboard users, reaching it with Tab);
    // it does take focus from a field, so the note-input keys reach the score again.
    event.preventDefault();
    const field = document.activeElement;
    if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) field.blur();
    // A click on a note selects it (as in MuseScore); a click elsewhere clears the selection.
    const p = this.toScore(event);
    const d = this.drawing();
    const hit = p && d ? elementAt(d.bars, p.x, p.y) : null;
    if (hit) this.noteClick.emit(hit);
    else if (this.noteInput()?.selected) this.noteClick.emit(null);
  }

  protected onInputMove(event: PointerEvent): void {
    this.pointer.set(this.toScore(event));
  }

  protected onInputDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    this.onInputMove(event);
    const target = this.hover();
    if (target) this.inputClick.emit({ target, chord: event.shiftKey });
  }

  protected readonly highlight = () => {
    const i = this.activeBar();
    return i === null ? null : (this.boxes()[i] ?? null);
  };

  /** The ghost of the next note (or rest) under the pointer, as MuseScore shows it. */
  protected readonly ghost = computed(() => {
    const input = this.noteInput();
    const t = this.hover();
    const d = this.drawing();
    if (!input?.active || !t || !d) return null;
    const g = d.bars.find((b) => b.bar === t.bar);
    if (!g) return null;
    const top = t.staff === 'rh' ? g.rhTop : g.lhTop;
    const x = t.x;
    const frame = { top, fits: t.fits };
    const dotted = !isPlain(input.ticks);
    const base = dotted ? input.ticks / 1.5 : input.ticks;
    if (input.rest) {
      // A semibreve rest hangs from the fourth line; the others sit round the middle line.
      const y = top + (base === 16 ? 10 : 20);
      return { ...frame, x, y, glyph: REST[base] ?? REST[4], ledgers: [], stem: null, flag: null, dot: dotted ? { x: x + 16, y: top + 15 } : null };
    }
    const y = yOf(t.staff, top, t.diatonic);
    const line = topLineOf(t.staff);
    const up = t.diatonic < line - 4;
    const head = headFor(base);
    const stemX = up ? x + 11.2 : x + 0.6;
    const stemEnd = up ? y - 35 : y + 35;
    const flags = up ? FLAG_UP : FLAG_DOWN;
    const onLine = (line - t.diatonic) % 2 === 0;
    return {
      ...frame,
      x,
      y,
      glyph: head,
      ledgers: ledgerLines(t.staff, top, t.diatonic),
      stem: base < 16 ? { x: stemX, y1: y, y2: stemEnd } : null,
      flag: flags[base] ? { x: stemX - 0.6, y: stemEnd, glyph: flags[base] } : null,
      dot: dotted ? { x: x + (base >= 16 ? 21 : 16), y: onLine ? y - 5 : y } : null,
    };
  });

  /** Where note input will write next: MuseScore's cursor, a slim blue bar across the stave just before that slot. */
  protected readonly cursorBox = computed(() => {
    const input = this.noteInput();
    const d = this.drawing();
    const c = input?.cursor;
    if (!input?.active || !c || !d) return null;
    const g = d.bars.find((b) => b.bar === c.bar);
    const e = g?.elements.find((el) => el.staff === c.staff && Math.abs(el.tick - c.tick) < 1e-6);
    if (!g || !e) return null;
    const top = c.staff === 'rh' ? g.rhTop : g.lhTop;
    return { x: e.x - 7, y: top - 8, w: 3, h: 56 };
  });

  /** The selection drawn as MuseScore does: the selected notehead blue (or the whole chord or rest), over any other colours. */
  private withSelection(marks: ReadonlyMap<number, BarMarks> | undefined): ReadonlyMap<number, BarMarks> | undefined {
    const s = this.noteInput()?.selected;
    if (!s) return marks;
    const out = new Map(marks ?? []);
    const bar = out.get(s.bar);
    const staff = [...(bar?.[s.staff] ?? [])];
    staff[s.index] = s.note === undefined ? Array(16).fill(SELECTED) : Array.from({ length: Math.max(s.note + 2, staff[s.index]?.length ?? 0) }, (_, i) => (i === s.note ? SELECTED : (staff[s.index]?.[i] ?? null)));
    out.set(s.bar, { rh: bar?.rh ?? [], lh: bar?.lh ?? [], [s.staff]: staff });
    return out;
  }

  constructor() {
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(([entry]) => this.screenWidth.set(entry.contentRect.width));
      observer.observe(this.element.nativeElement);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
    effect(() => {
      const piece = this.piece();
      const view = this.view();
      const el = this.host().nativeElement;
      void this.render(piece, view, el);
    });
  }

  private async render(piece: Piece, view: ScoreView, el: HTMLDivElement): Promise<void> {
    const token = ++this.renderToken;
    // Font loading needs a real browser (not jsdom in unit tests).
    if (typeof document === 'undefined' || !document.fonts) return;
    try {
      const vf = await loadVexFlow();
      if (token !== this.renderToken) return;
      el.replaceChildren();
      const drawing = drawPiece(vf, piece, view, el);
      this.boxes.set(drawing.boxes);
      this.drawing.set(drawing);
      this.error.set('');
    } catch (e) {
      console.error(e);
      this.error.set(e instanceof Error ? e.message : String(e));
    }
  }
}
