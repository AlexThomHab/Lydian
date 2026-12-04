/**
 * Engraving: lays out a piece on a treble and a bass stave (or the treble alone) with VexFlow —
 * systems of four bars, clefs, key and time signatures, beams and ties, with two voices sharing
 * a stave where a piece has three — and reports where each bar, stave and note is drawn, for
 * highlighting, note selection and note input.
 */
import type * as VF from 'vexflow/bravura';
import { totalTicks, valueOf } from '../music/durations';
import { Bar, Note, Piece, Staff } from '../music/model';
import { Pitch } from '../music/theory';
import { beamGroups } from './beaming';

/** Logical drawing width; the SVG scales to its container (and to A4 when printing). */
const PAGE_WIDTH = 1100;
const LEFT = 36;
const RIGHT = 12;
const BARS_PER_LINE = 4;
const TOP = 56;
const STAVE_GAP = 110;
const SYSTEM_HEIGHT = 250;

/** How the score is shown. */
export interface ScoreView {
  /** Notehead colours, by bar (voice colours, the selected note). */
  marks?: ReadonlyMap<number, BarMarks>;
  /** A narrower page with fewer bars a line, for a small screen (so the notes stay a readable size). */
  layout?: PageLayout;
}

/** The drawing's logical width and how many bars share a line. */
export interface PageLayout {
  width: number;
  barsPerLine: number;
}

/** Notehead colours for one bar: per stave, per note, per notehead (null or missing: black). */
export interface BarMarks {
  rh: (readonly (string | null)[] | undefined)[];
  lh: (readonly (string | null)[] | undefined)[];
}

/** Bar position as fractions of the drawing, for the playback highlight. */
export interface BarBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a note or rest is drawn (score units), for note selection and input. */
export interface ElementGeometry {
  staff: Staff;
  index: number;
  /** Ticks from the start of the bar, and the length. */
  tick: number;
  ticks: number;
  rest: boolean;
  /** Left edge and width of the notehead (or rest). */
  x: number;
  w: number;
  /** Notehead (or rest) centres, top to bottom. */
  ys: number[];
}

/** Where a bar's staves and notes are drawn: bars of one voice to a stave only (others have no elements). */
export interface BarGeometry {
  bar: number;
  /** The bar's left and right edges. */
  left: number;
  right: number;
  /** Where the notes begin (after clef, key and time signature on a line's first bar). */
  noteStart: number;
  /** The y of each stave's top line; lines are STAFF_SPACE apart. */
  rhTop: number;
  lhTop: number;
  /** Only the treble stave is drawn: every point is on it. */
  trebleOnly?: boolean;
  /** The bar's length in ticks. */
  length: number;
  elements: ElementGeometry[];
}

/** One drawing of the score. */
export interface Drawing {
  boxes: BarBox[];
  bars: BarGeometry[];
  width: number;
  height: number;
}

export const STAFF_SPACE = 10;

function vexKey(p: Pitch): string {
  const acc = p.alter > 0 ? '#'.repeat(p.alter) : 'b'.repeat(-p.alter);
  return `${p.letter.toLowerCase()}${acc}/${p.octave}`;
}

let vexflow: Promise<typeof VF> | undefined;

/** Loads VexFlow (with its embedded Bravura font) on first use, keeping it out of the initial bundle. */
export function loadVexFlow(): Promise<typeof VF> {
  vexflow ??= import('vexflow/bravura').then(async (vf) => {
    await Promise.all([document.fonts.load('30px Bravura'), document.fonts.load('16px Academico')]);
    // Tempo words default to "Bravura,Academico"; Bravura's tiny space glyph squashes
    // "Tempo di valse" together, so use the text font alone.
    (vf.MetricsDefaults['StaveTempo'] as { name: Record<string, unknown> }).name['fontFamily'] = 'Academico';
    vf.Metrics.clear('StaveTempo');
    return vf;
  });
  return vexflow;
}

interface BuiltBar {
  /** One voice per stave; two (stems up and down) where two voices share it. */
  treble: VF.Voice[];
  bass: VF.Voice[];
  beams: VF.Beam[];
  ties: VF.StaveTie[];
  /** The treble stave's (top voice's) notes, for ties over the bar line. */
  melody: VF.StaveNote[];
  /** The bass stave's notes (empty where two voices share a stave), for ties over the bar line. */
  bassNotes: VF.StaveNote[];
}

/** Splits bars into lines of at most BARS_PER_LINE, as evenly as possible (no lonely last bar). */
function lineBreaks(count: number, perLine: number): number[][] {
  const lines = Math.ceil(count / perLine);
  const out: number[][] = [];
  let next = 0;
  for (let line = 0; line < lines; line++) {
    const size = Math.floor(count / lines) + (line < count % lines ? 1 : 0);
    out.push(Array.from({ length: size }, (_, i) => next + i));
    next += size;
  }
  return out;
}

export function drawPiece(vf: typeof VF, piece: Piece, view: ScoreView, el: HTMLDivElement): Drawing {
  const { Renderer, Stave, StaveConnector, Formatter, BarlineType } = vf;
  const pageWidth = view.layout?.width ?? PAGE_WIDTH;
  const layout = lineBreaks(piece.bars.length, view.layout?.barsPerLine ?? BARS_PER_LINE);
  const lines = layout.length;
  const top = TOP;
  const single = !!piece.trebleOnly;
  // (A single stave keeps room below it for ledger lines.)
  const systemHeight = SYSTEM_HEIGHT - (single ? STAVE_GAP - 40 : 0);
  const height = top + lines * systemHeight - 40;
  const renderer = new Renderer(el, Renderer.Backends.SVG);
  renderer.resize(pageWidth, height);
  const ctx = renderer.getContext();
  const svg = el.querySelector('svg');
  if (svg) {
    svg.setAttribute('viewBox', `0 0 ${pageWidth} ${height}`);
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    // VexFlow also sets an inline pixel size; drop it so the SVG scales to its container.
    svg.style.removeProperty('width');
    svg.style.removeProperty('height');
  }

  const keySpec = piece.key.id;
  const timeSpec = `${piece.time.num}/${piece.time.den}`;
  const boxes: BarBox[] = [];
  const geometry: BarGeometry[] = [];
  for (let line = 0; line < lines; line++) {
    const bars = layout[line].map((i) => piece.bars[i]);
    /** Formatted right- and left-hand notes of this line's bars. */
    const lineMelody = new Map<number, VF.StaveNote[]>();
    const lineBass = new Map<number, VF.StaveNote[]>();
    const y = top + line * systemHeight;

    // Width taken by clef, key and (first line) time signature.
    const probeT = new Stave(LEFT, y, 400).addClef('treble').addKeySignature(keySpec);
    const probeB = new Stave(LEFT, y + STAVE_GAP, 400).addClef('bass').addKeySignature(keySpec);
    if (line === 0) {
      probeT.addTimeSignature(timeSpec);
      probeB.addTimeSignature(timeSpec);
    }
    Stave.formatBegModifiers([probeT, probeB]);
    const modifierWidth = probeT.getNoteStartX() - LEFT;

    const available = pageWidth - LEFT - RIGHT - modifierWidth;
    // Give each bar at least the room its notes need, then share out the rest.
    const minWidths = bars.map((bar, i) => {
      const built = buildBar(vf, piece, bar);
      const bass = single ? [] : built.bass;
      const formatter = new Formatter().joinVoices(built.treble);
      if (bass.length) formatter.joinVoices(bass);
      return formatter.preCalculateMinTotalWidth([...built.treble, ...bass]) + 36;
    });
    const total = minWidths.reduce((a, b) => a + b, 0);
    // Spare room goes to bars in proportion to their length, so a one-beat upbeat stays narrow.
    const lengths = bars.map((bar) => totalTicks(bar.rh));
    const totalLength = lengths.reduce((a, b) => a + b, 0);
    const widths =
      total <= available
        ? minWidths.map((w, i) => w + ((available - total) * lengths[i]) / totalLength)
        : minWidths.map((w) => (w * available) / total);

    let x = LEFT;
    bars.forEach((bar, i) => {
      const barIndex = layout[line][i];
      const first = i === 0;
      const isFinal = barIndex === piece.bars.length - 1;
      const width = widths[i] + (first ? modifierWidth : 0);
      const treble = new Stave(x, y, width);
      const bass = new Stave(x, y + STAVE_GAP, width);
      if (first) {
        treble.addClef('treble').addKeySignature(keySpec);
        bass.addClef('bass').addKeySignature(keySpec);
        if (line === 0) {
          treble.addTimeSignature(timeSpec);
          bass.addTimeSignature(timeSpec);
        }
        if (line === 0 && !piece.hideTempo) {
          const t = piece.tempo;
          treble.setTempo(
            {
              name: t.marking,
              duration: t.beatUnit === 'qd' ? 'q' : t.beatUnit,
              dots: t.beatUnit === 'qd' ? 1 : 0,
              bpm: t.bpm,
            },
            -6,
          );
        }
        Stave.formatBegModifiers(single ? [treble] : [treble, bass]);
      }
      if (isFinal) {
        treble.setEndBarType(BarlineType.END);
        bass.setEndBarType(BarlineType.END);
      }
      treble.setContext(ctx).draw();
      if (!single) {
        bass.setContext(ctx).draw();
        if (first) {
          new StaveConnector(treble, bass).setType('brace').setContext(ctx).draw();
          new StaveConnector(treble, bass).setType('singleLeft').setContext(ctx).draw();
        }
        new StaveConnector(treble, bass).setType(isFinal ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw();
      }

      const built = buildBar(vf, piece, bar, view.marks?.get(barIndex));
      if (single) {
        built.bass = [];
        built.bassNotes = [];
      }
      lineMelody.set(barIndex, built.melody);
      lineBass.set(barIndex, built.bassNotes);
      built.treble.forEach((v) => v.setStave(treble));
      built.bass.forEach((v) => v.setStave(bass));
      const justify = treble.getNoteEndX() - treble.getNoteStartX() - 14;
      const formatter = new Formatter().joinVoices(built.treble);
      if (built.bass.length) formatter.joinVoices(built.bass);
      formatter.format([...built.treble, ...built.bass], justify);
      built.treble.forEach((v) => v.draw(ctx, treble));
      built.bass.forEach((v) => v.draw(ctx, bass));
      built.beams.forEach((b) => b.setContext(ctx).draw());
      built.ties.forEach((t) => t.setContext(ctx).draw());

      // Where the notes landed, for selecting them and for note input.
      if (!bar.voices) {
        const elements: ElementGeometry[] = [];
        const staves: [Staff, Note[], VF.StaveNote[]][] = [['rh', bar.rh, built.melody]];
        if (!single) staves.push(['lh', bar.lh, built.bassNotes]);
        for (const [staff, notes, drawn] of staves) {
          let tick = 0;
          notes.forEach((n, index) => {
            const sn = drawn[index];
            const left = sn.getNoteHeadBeginX();
            const ys = [...sn.getYs()].sort((a, b) => a - b);
            elements.push({ staff, index, tick, ticks: n.ticks, rest: !!n.rest, x: left, w: Math.max(8, sn.getNoteHeadEndX() - left), ys });
            tick += n.ticks;
          });
        }
        geometry.push({
          bar: barIndex,
          left: x,
          right: x + width,
          noteStart: treble.getNoteStartX(),
          rhTop: treble.getYForLine(0),
          lhTop: bass.getYForLine(0),
          ...(single ? { trebleOnly: true } : {}),
          length: totalTicks(bar.rh),
          elements,
        });
      }

      const top = y + 10;
      const bottom = y + (single ? 0 : STAVE_GAP) + 90;
      const left = first ? treble.getNoteStartX() - 8 : x;
      boxes[barIndex] = {
        x: left / pageWidth,
        y: top / height,
        w: (x + width - left) / pageWidth,
        h: (bottom - top) / height,
      };
      x += width;
    });
    drawCrossBarTies(vf, ctx, piece, layout[line], { rh: lineMelody, lh: lineBass });
  }
  return { boxes, bars: geometry, width: pageWidth, height };
}

/**
 * Right-hand ties over a bar line (a suspension held into the next bar): drawn note to note
 * within a line, or out to the line's end and in from the next line's start.
 */
function drawCrossBarTies(
  vf: typeof VF,
  ctx: VF.RenderContext,
  piece: Piece,
  barsInLine: number[],
  drawn: Record<Staff, Map<number, VF.StaveNote[]>>,
): void {
  const { StaveTie } = vf;
  const first = barsInLine[0];
  const last = barsInLine[barsInLine.length - 1];
  // One voice to a stave only (where two share a stave, they tie within their bars).
  const joins = (a: number, b: number) => !piece.bars[a].voices && !piece.bars[b].voices;
  for (const staff of ['rh', 'lh'] as const) {
    const notes = drawn[staff];
    const tie = (firstNote: VF.StaveNote | null, lastNote: VF.StaveNote | null) => {
      const indexes = Array.from({ length: (firstNote ?? lastNote)!.getKeys().length }, (_, i) => i);
      new StaveTie({ firstNote, lastNote, firstIndexes: indexes, lastIndexes: indexes }).setContext(ctx).draw();
    };
    for (const b of barsInLine) {
      const voice = piece.bars[b][staff];
      if (!voice[voice.length - 1]?.tie || b + 1 >= piece.bars.length || !joins(b, b + 1)) continue;
      const from = notes.get(b)?.[voice.length - 1] ?? null;
      if (b < last) tie(from, notes.get(b + 1)?.[0] ?? null);
      else if (from) tie(from, null);
    }
    // A tie arriving from the end of the previous line.
    const before = piece.bars[first - 1]?.[staff];
    if (before && before[before.length - 1]?.tie && joins(first - 1, first)) {
      const to = notes.get(first)?.[0];
      if (to) tie(null, to);
    }
  }
}

function buildBar(vf: typeof VF, piece: Piece, bar: Bar, marks?: BarMarks): BuiltBar {
  const { Voice, Accidental, Beam, StaveTie, Stem } = vf;
  const groups = Beam.getDefaultBeamGroups(`${piece.time.num}/${piece.time.den}`);
  const beams: VF.Beam[] = [];
  const ties: VF.StaveTie[] = [];
  /** Ticks (semiquavers) per beat of the time signature's denominator. */
  const unit = 16 / piece.time.den;

  const toVoice = (notes: Note[], clef: 'treble' | 'bass', stem?: number, colours?: BarMarks['rh']) => {
    const staveNotes = notes.map((n) => makeNote(vf, n, clef, stem));
    // A note all one colour (stem and flag too), or each notehead its own.
    colours?.forEach((keys, i) => {
      const sn = staveNotes[i];
      if (!sn || !keys) return;
      const first = keys[0];
      if (first && keys.every((c) => c === first)) sn.setStyle({ fillStyle: first, strokeStyle: first });
      else keys.forEach((c, k) => c && sn.setKeyStyle(k, { fillStyle: c, strokeStyle: c }));
    });
    // A bar's rest in a bar of its own sits in the middle of the bar, as engravers place it.
    if (notes.length === 1 && notes[0].rest && stem === undefined) staveNotes[0].setCenterAlignment(true);
    notes.forEach((n, i) => {
      if (n.tie && staveNotes[i + 1]) {
        const indexes = n.pitches.map((_, k) => k);
        ties.push(new StaveTie({ firstNote: staveNotes[i], lastNote: staveNotes[i + 1], firstIndexes: indexes, lastIndexes: indexes }));
      }
    });
    const voice = new Voice({ numBeats: totalTicks(notes) / unit, beatValue: piece.time.den });
    voice.addTickables(staveNotes);
    if (stem === undefined) {
      // One voice to a stave: beam groups follow the metre (four quavers together where they
      // fill a half bar), with stems chosen for each beam.
      for (const group of beamGroups(notes, piece.time)) beams.push(new Beam(group.map((i) => staveNotes[i]), true));
    } else {
      beams.push(...Beam.generateBeams(staveNotes, { groups, stemDirection: stem }));
    }
    return { voice, staveNotes };
  };

  let treble: ReturnType<typeof toVoice>[];
  let bass: ReturnType<typeof toVoice>[];
  if (bar.voices) {
    // Two voices share the treble stave (stems up and down); the bass stave has one, or two.
    treble = [toVoice(bar.voices.s, 'treble', Stem.UP), toVoice(bar.voices.a, 'treble', Stem.DOWN)];
    bass = bar.voices.t.length ? [toVoice(bar.voices.t, 'bass', Stem.UP), toVoice(bar.voices.b, 'bass', Stem.DOWN)] : [toVoice(bar.voices.b, 'bass')];
  } else {
    treble = [toVoice(bar.rh, 'treble', undefined, marks?.rh)];
    bass = [toVoice(bar.lh, 'bass', undefined, marks?.lh)];
  }
  Accidental.applyAccidentals(treble.map((v) => v.voice), piece.key.id);
  Accidental.applyAccidentals(bass.map((v) => v.voice), piece.key.id);
  return {
    treble: treble.map((v) => v.voice),
    bass: bass.map((v) => v.voice),
    beams,
    ties,
    melody: treble[0].staveNotes,
    bassNotes: bar.voices ? [] : bass[0].staveNotes,
  };
}

/**
 * Where a rest sits: the middle of the stave, or — with two voices on a stave — two spaces
 * above it for the upper voice (stems up) and two below for the lower, clear of each other's notes.
 */
function restKey(clef: 'treble' | 'bass', stem?: number): string {
  const [middle, high, low] = clef === 'bass' ? ['d/3', 'a/3', 'g/2'] : ['b/4', 'f/5', 'e/4'];
  if (stem === undefined) return middle;
  return stem > 0 ? high : low;
}

function makeNote(vf: typeof VF, n: Note, clef: 'treble' | 'bass', stem?: number): VF.StaveNote {
  const { StaveNote, Dot } = vf;
  const value = valueOf(n.ticks);
  if (!value) throw new Error(`No notation for a duration of ${n.ticks} semiquavers`);
  const d = { duration: value.vex, dots: value.dotted ? 1 : 0 };
  const note = n.rest
    ? new StaveNote({ keys: [restKey(clef, stem)], duration: d.duration, dots: d.dots, type: 'r', clef })
    : new StaveNote({
        keys: n.pitches.map(vexKey),
        duration: d.duration,
        dots: d.dots,
        clef,
        ...(stem === undefined ? { autoStem: true } : { stemDirection: stem }),
      });
  if (d.dots) Dot.buildAndAttach([note], { all: true });
  return note;
}
