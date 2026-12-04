import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CounterpointRules, DEFAULT_RULES } from '../music/counterpoint-rules';
import { TIME_SIGNATURES } from '../music/time-signatures';
import type { Piece } from '../music/model';
import { KEYS, KEY_PAIRS, LETTERS, Pitch, diatonicIndex, keyById, keyName, keyPairOf, midi, pitchName } from '../music/theory';
import { className } from '../music/canon/anchor-counterpoint';
import { CanonContext } from '../music/canon/compatibility';
import { CanonResult, CanonStatus, STATUS_LABELS, discoverCanons } from '../music/canon/engine';
import { Chord, SCALES, ScaleId, chordName, describeMove, intervalName, memberName, withArticle } from '../music/canon/harmony';
import { DEFAULT_RANGE, ImitationMode, PairingRange } from '../music/canon/pairing';
import { DISPLACEMENT_SIZES, Displacement, SEQUENCE_PRESETS, generateSequence, presetChords, unitSteps } from '../music/canon/sequence-generator';
import { NoteInputState } from '../note-input/note-input.state';
import { Transcription, relaid } from '../note-input/transcription';
import { RulesSettingsComponent } from '../counterpoint/rules-settings.component';
import { StaveEditorComponent } from '../editor/stave-editor.component';
import { NOTE_INPUT_PROVIDERS, writtenPiece } from '../editor/written-piece';
import { PlayToggle } from '../playback/play-toggle';
import { PlaybackService } from '../playback/playback.service';
import { ScoreComponent } from '../score/score.component';
import { AnchorLinesDirective } from './anchor-lines.directive';
import { SEQUENCE_BPM, VOICE_COLOURS, VoicedChord, addedNotes, blankChordsPiece, frameworkNotation, readChords, voiceSequence } from './sequence-notation';

const BAR = TIME_SIGNATURES['4/4'];
/** How many times the pair is sequenced after it is written: twice is enough to show a stretto holds. */
const REPETITIONS = 2;

type Filter = 'voicing' | 'move' | 'members' | 'entry' | 'invertible';

interface Found {
  /** The chords transcription and settings it was worked out from (to notice later changes). */
  from: Transcription;
  displacement: Displacement;
  range: PairingRange;
  results: CanonResult[];
  events: readonly Chord[];
  voiced: readonly VoicedChord[];
  context: CanonContext;
  rules: CounterpointRules;
}

/** A result as the page shows it. */
interface View {
  result: CanonResult;
  status: CanonStatus;
  /** Anchor notes not in the chords as voiced (0: the stretto lies in the written voicing). */
  added: number;
  voicing: string;
  move: string;
  members: string;
  entry: string;
  invertible: string;
}

/**
 * Sequences: write two chords and say how the pair moves; the page finds the strettos a subject
 * can make over that sequence — each framework drawn as notation, the two voices' anchors in their
 * own colours. The detail (pairing, validation, invertible counterpoint, settings) is there on demand.
 */
@Component({
  selector: 'app-sequences',
  imports: [ScoreComponent, StaveEditorComponent, RulesSettingsComponent, AnchorLinesDirective],
  templateUrl: './sequences.component.html',
  styleUrl: './sequences.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: NOTE_INPUT_PROVIDERS,
})
export class SequencesComponent {
  protected readonly input = inject(NoteInputState);
  /** The play buttons: the chords as written, the framework shown. */
  protected readonly player = new PlayToggle<'chords' | 'framework'>(inject(PlaybackService));

  /** One choice per key signature: the Scale menu picks the major or its relative minor. */
  protected readonly keys = KEY_PAIRS.map((p) => ({ id: p.id, name: p.name }));
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly chordName = chordName;
  protected readonly intervalName = intervalName;
  protected readonly className = className;

  // 1. The two chords ------------------------------------------------------------------
  protected readonly keyId = signal('C');
  /** Playback speed, in crotchets a minute. */
  protected readonly bpm = signal(SEQUENCE_BPM);
  protected readonly key = computed(() => keyById(this.keyId()) ?? KEYS[0]);
  /** The key signature's pair (its id is the Key menu's value). */
  protected readonly pairId = computed(() => keyPairOf(this.key()).id);
  protected readonly scale = signal<ScaleId>('major');
  /** Major, or one of the relative minor's scales: choosing one sets the key's mode. */
  protected readonly scales = SCALES;
  /** The relative minor's name, for the Scale menu's tooltip ("In C♯ minor"). */
  protected readonly minorName = computed(() => keyName(keyPairOf(this.key()).minor));
  /** The stave depends on the key signature alone: moving between relative major and minor keeps the chords. */
  private readonly staveKey = computed(() => keyPairOf(this.key()).major);
  protected readonly blank = computed(() => blankChordsPiece(this.staveKey(), 2));
  /** What the chords written so far are (named as they are written). */
  protected readonly written = computed(() => {
    const t = this.input.transcription();
    if (!t.bars.some((b) => [...b.rh, ...b.lh].some((n) => !n.rest))) return null;
    return readChords(t, BAR.barTicks);
  });
  // 2. How the pair moves ----------------------------------------------------------------------
  protected readonly displacement = signal<Displacement>({ direction: -1, steps: 1, semitones: 2, mode: 'diatonic' });
  /** The intervals a sequence moves by: diatonic (within the scale), one per step size. */
  protected readonly sizes = DISPLACEMENT_SIZES.filter((s, i, all) => all.findIndex((x) => x.steps === s.steps) === i).map((s) => ({
    id: `${s.steps}:${s.semitones}`,
    name: s.diatonic,
  }));
  protected readonly sizeId = computed(() => {
    const d = this.displacement();
    return this.sizes.find((s) => s.id.startsWith(`${d.steps}:`))?.id ?? '';
  });
  protected readonly sequenceError = signal('');
  /** How the chords written past the first two were read (the displacement they show). */
  protected readonly sequenceNote = signal('');

  // Advanced settings (hidden until asked for) ------------------------------------------
  protected readonly mode = signal<ImitationMode>('diatonic');
  protected readonly rules = signal<CounterpointRules>(DEFAULT_RULES);
  protected readonly range = signal<PairingRange>(DEFAULT_RANGE);

  // The strettos found --------------------------------------------------------------------------
  protected readonly found = signal<Found | null>(null);
  protected readonly events = computed(() => this.found()?.events ?? []);
  /** A known schema, named — only to say so, never required. */
  protected readonly schemaName = computed(() => {
    const f = this.found();
    if (!f) return null;
    const written = f.voiced.slice(0, 2).map((v) => chordName(v.chord)).join(' ');
    const d = f.displacement;
    return (
      SEQUENCE_PRESETS.find(
        (p) =>
          p.displacement.direction === d.direction &&
          p.displacement.steps === d.steps &&
          p.displacement.mode === d.mode &&
          (d.mode === 'diatonic' || p.displacement.semitones === d.semitones) &&
          presetChords(p, f.context.key, f.context.scale).map(chordName).join(' ') === written,
      )?.name ?? null
    );
  });
  /** The strettos in the chords as voiced first, then those that add notes to them (fewest first). */
  protected readonly views = computed(() => {
    const f = this.found();
    return f ? f.results.map((r) => view(r, addedNotes(f.voiced, r))).sort((a, b) => a.added - b.added) : [];
  });
  protected readonly includeInvalid = signal(false);
  protected readonly filters = signal<Partial<Record<Filter, string>>>({});
  protected readonly filterFields: { id: Filter; label: string }[] = [
    { id: 'voicing', label: 'Voicing' },
    { id: 'move', label: 'Shared move' },
    { id: 'entry', label: 'Entry' },
    { id: 'invertible', label: 'Inverts at' },
    { id: 'members', label: 'Chord tones' },
  ];
  /** Valid frameworks — or every one, when asked. */
  private readonly pool = computed(() => (this.includeInvalid() ? this.views() : this.views().filter((v) => v.status === 'works')));
  protected readonly filterOptions = computed((): Record<Filter, string[]> => {
    const pool = this.pool();
    const distinct = (f: Filter) => [...new Set(pool.map((v) => v[f]))];
    return { voicing: distinct('voicing'), move: distinct('move'), entry: distinct('entry'), invertible: distinct('invertible'), members: distinct('members') };
  });
  protected readonly shown = computed(() => {
    const f = this.filters();
    return this.pool().filter((v) => (Object.keys(f) as Filter[]).every((k) => !f[k] || v[k] === f[k]));
  });
  protected readonly index = signal(0);
  protected readonly position = computed(() => Math.min(this.index(), Math.max(0, this.shown().length - 1)));
  protected readonly current = computed(() => this.shown()[this.position()] ?? null);
  protected readonly counts = computed(() => {
    const all = this.views();
    const works = all.filter((v) => v.status === 'works');
    return { total: all.length, works: works.length, inVoicing: works.filter((v) => !v.added).length };
  });
  protected readonly notation = computed(() => {
    const f = this.found();
    const c = this.current();
    return f && c ? frameworkNotation(this.key(), f.voiced, c.result) : null;
  });
  /** How many noteheads each voice's colour has in the drawn framework (a unison is voice 1's). */
  protected readonly lines = computed(() => {
    const c = this.current();
    if (!c) return [];
    const anchors = c.result.unfolded.anchors;
    const same = (a: Pitch, b: Pitch) => midi(a) === midi(b) && diatonicIndex(a) === diatonicIndex(b);
    const drawn = anchors.filter((a, i) => anchors.findIndex((b) => b.event === a.event && same(a.pitch, b.pitch)) === i);
    return ([1, 2] as const).map((v) => ({ colour: VOICE_COLOURS[v], count: drawn.filter((a) => a.voice === v).length }));
  });
  /** The current framework's anchors, voice by voice, A → B per statement. */
  protected readonly statements = computed(() => {
    const c = this.current();
    if (!c) return [];
    const anchors = c.result.unfolded.anchors;
    return ([1, 2] as const).map((voice) => {
      const mine = anchors.filter((a) => a.voice === voice);
      const pairs: string[] = [];
      for (let i = 0; i + 1 < mine.length; i += 2) pairs.push(`${pitchName(mine[i].pitch)} → ${pitchName(mine[i + 1].pitch)}`);
      return { voice, colour: VOICE_COLOURS[voice], first: pairs[0] ?? '', more: pairs.length - 1 };
    });
  });
  protected readonly foundStale = computed(() => {
    const f = this.found();
    if (!f) return false;
    const d = this.displacement();
    const g = f.displacement;
    const moved = d.direction !== g.direction || d.steps !== g.steps || d.semitones !== g.semitones || d.mode !== g.mode;
    return moved || f.from !== this.input.transcription() || f.context.mode !== this.mode() || f.rules !== this.rules() || f.range !== this.range();
  });

  constructor() {
    // A new key or scale only clears the strettos found: the chords stay (a new key signature
    // moves them into it).
    let lastBlank: Piece | null = null;
    effect(() => {
      const blank = this.blank();
      this.key();
      this.scale();
      untracked(() => {
        this.player.stop();
        this.found.set(null);
        this.sequenceError.set('');
        if (blank === lastBlank) return;
        const before = lastBlank;
        lastBlank = blank;
        // A new key signature: the chords as written, moved into it.
        if (!before || !this.input.hasNotes()) return this.input.load(blank);
        this.input.load(blank, relaid(this.input.transcription(), blank, { from: before.key, to: blank.key }));
      });
    });
  }

  // Settings --------------------------------------------------------------------------------

  /** A key signature from the Key menu: its major, or its relative minor when a minor scale is chosen. */
  protected setKey(id: string): void {
    const pair = KEY_PAIRS.find((p) => p.id === id);
    if (pair) this.keyId.set(this.key().mode === 'minor' ? pair.minor.id : pair.major.id);
  }

  protected setBpm(value: string): void {
    const n = Math.round(Number(value));
    if (n >= 30 && n <= 240) {
      this.bpm.set(n);
      // (Takes effect from the next play.)
      this.player.stop();
    }
  }

  /** A scale: a minor one moves to the relative minor (same key signature), Major back to the major. */
  protected setScale(id: string): void {
    const s = SCALES.find((x) => x.id === id);
    if (!s) return;
    const pair = keyPairOf(this.key());
    this.keyId.set(s.mode === 'minor' ? pair.minor.id : pair.major.id);
    this.scale.set(s.id);
  }

  protected setDirection(direction: 1 | -1): void {
    this.displacement.update((d) => ({ ...d, direction }));
  }

  protected setSize(id: string): void {
    const [steps, semitones] = id.split(':').map(Number);
    if (steps > 0) this.displacement.update((d) => ({ ...d, steps, semitones }));
  }

  protected setMode(mode: ImitationMode): void {
    this.mode.set(mode);
  }

  protected setRange(field: keyof PairingRange, value: string): void {
    const n = Number(value);
    if (Number.isInteger(n)) this.range.update((r) => ({ ...r, [field]: n }));
  }

  // Find the strettos ------------------------------------------------------------------------

  /** Sequences the first two chords as set (a third shows how they move) and finds the strettos over it. */
  protected findStrettos(): void {
    this.player.stop();
    this.input.exit();
    const t = this.input.transcription();
    const read = readChords(t, BAR.barTicks);
    this.sequenceNote.set('');
    const fail = (message: string) => {
      this.sequenceError.set(message);
      this.found.set(null);
    };
    if (read.error !== undefined) return fail(read.error);
    if (read.chords.length < 2) return fail('Write two chords — there is only one on the stave.');
    this.sequenceError.set('');
    const [c1, c2] = read.chords as [VoicedChord, VoicedChord];
    // More than two: the third shows how the pair moves.
    if (read.chords.length > 2) {
      const d = displacementBetween(c1.chord, read.chords[2].chord, this.displacement().mode);
      if (d) {
        this.displacement.set(d);
        this.sequenceNote.set(`Your third chord moves the pair ${d.direction < 0 ? 'down' : 'up'} a ${this.sizes.find((x) => x.id === this.sizeId())?.name ?? ''} — sequenced from the first two.`);
      }
    }
    const displacement = this.displacement();
    const events = generateSequence({ key: this.key(), scale: this.scale(), chords: [c1.chord, c2.chord], displacement, repetitions: REPETITIONS });
    // The chords as written stand where they fit the sequence (their own voicing).
    const voiced = voiceSequence([c1, c2], events, displacement, this.key(), this.scale()).map((v, i) => {
      const own = read.chords[i];
      return own && i >= 2 && chordName(own.chord) === chordName(v.chord) ? { ...own, chord: v.chord } : v;
    });
    const differs = read.chords.findIndex((c, i) => i < events.length && chordName(c.chord) !== chordName(events[i]));
    if (differs >= 0) this.sequenceNote.set(`Chord ${differs + 1} as written (${chordName(read.chords[differs].chord)}) is not what the sequence gives (${chordName(events[differs])}) — the sequence follows the first two chords and the settings.`);
    const context: CanonContext = { key: this.key(), scale: this.scale(), mode: this.mode(), unitSteps: unitSteps(displacement) };
    const rules = this.rules();
    const range = this.range();
    this.found.set({ results: discoverCanons(events, context, range, rules), events, voiced, context, rules, from: t, displacement, range });
    this.index.set(0);
    this.filters.set({});
    this.includeInvalid.set(false);
  }

  protected go(by: number): void {
    const n = this.shown().length;
    if (!n) return;
    this.player.stop();
    this.index.set((this.position() + by + n) % n);
  }

  protected setFilter(f: Filter, value: string): void {
    this.filters.update((all) => ({ ...all, [f]: value || undefined }));
    this.index.set(0);
  }

  protected setIncludeInvalid(on: boolean): void {
    this.includeInvalid.set(on);
    this.filters.set({});
    this.index.set(0);
  }

  // Playback ------------------------------------------------------------------------------------

  /** The chords written so far (Space in the editor). */
  protected playChords(): void {
    if (this.input.hasNotes() || this.player.isPlaying('chords')) this.player.toggle('chords', writtenPiece(this.blank(), this.input.transcription()), this.bpm());
  }

  protected playFramework(): void {
    this.player.toggle('framework', this.notation()?.piece, this.bpm());
  }
}

/** The move from one chord's root to another's, the nearer way (none for the same root). */
function displacementBetween(from: Chord, to: Chord, mode: Displacement['mode']): Displacement | null {
  const up = (LETTERS.indexOf(to.root.letter) - LETTERS.indexOf(from.root.letter) + 7) % 7;
  if (up === 0) return null;
  const semis = (((midi({ ...to.root, octave: 4 }) - midi({ ...from.root, octave: 4 })) % 12) + 12) % 12;
  return up <= 3 ? { direction: 1, steps: up, semitones: semis, mode } : { direction: -1, steps: 7 - up, semitones: (12 - semis) % 12, mode };
}

function view(r: CanonResult, added: number): View {
  const c = r.config;
  return {
    result: r,
    status: r.status,
    added,
    voicing: added ? 'Adds notes' : 'Your voicing',
    move: describeMove(c.move),
    members: `${memberName(c.voice1.a.member)} → ${memberName(c.voice1.b.member)}, ${memberName(c.voice2.a.member)} → ${memberName(c.voice2.b.member)}`,
    entry: entryName(c.entry),
    invertible: r.counterpoint.invertible?.name ?? '—',
  };
}

/** "a major 6th above", "an octave below", "at the unison". */
function entryName(i: { steps: number; semitones: number }): string {
  if (i.steps === 0 && i.semitones === 0) return 'at the unison';
  const up = i.steps > 0 || (i.steps === 0 && i.semitones > 0);
  return `${withArticle(intervalName(i))} ${up ? 'above' : 'below'}`;
}
