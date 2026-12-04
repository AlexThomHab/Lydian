import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { VOICE_COLOURS } from '../music/voices';
import { CounterpointRules, DEFAULT_RULES, sameRules } from '../music/counterpoint-rules';
import { TIME_SIGNATURES, TimeSignatureId } from '../music/time-signatures';
import { REJECT_REASONS, RejectReason, Stretto, StrettoSearch, Subject, describeHorizontal, describeVertical, findStrettosAsync } from '../music/stretto';
import type { TimeSignature } from '../music/time-signatures';
import type { Piece } from '../music/model';
import { KEYS, KEY_PAIRS, keyById } from '../music/theory';
import { NoteInputState } from '../note-input/note-input.state';
import { Transcription, relaid } from '../note-input/transcription';
import { RulesSettingsComponent } from '../counterpoint/rules-settings.component';
import { StaveEditorComponent } from '../editor/stave-editor.component';
import { NOTE_INPUT_PROVIDERS, writtenPiece } from '../editor/written-piece';
import { PlayToggle } from '../playback/play-toggle';
import { PlaybackService } from '../playback/playback.service';
import { ScoreComponent } from '../score/score.component';
import { STRETTO_BPM, blankSubjectPiece, readSubject, strettoPiece } from './stretto-piece';

/** The metres a subject can be written in (simple and compound; irregular metres have no regular beat to judge). */
const TIMES: TimeSignatureId[] = ['2/4', '3/4', '4/4', '6/8', '9/8', '12/8'];

/** What a finished search was for, so the page can say when the subject or settings have changed since. */
interface Finished {
  search: StrettoSearch;
  subject: Subject;
  transcription: Transcription;
  voices: 2 | 3;
  rules: CounterpointRules;
}

/**
 * The Stretto generator: write a subject on the stave (with Ear Training's note input), choose
 * two or three voices and a counterpoint style, and see every valid stretto of the subject with
 * itself, most complex first, each engraved and playable.
 */
@Component({
  selector: 'app-stretto',
  imports: [ScoreComponent, StaveEditorComponent, RulesSettingsComponent],
  templateUrl: './stretto.component.html',
  styleUrl: './stretto.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: NOTE_INPUT_PROVIDERS,
})
export class StrettoComponent {
  protected readonly input = inject(NoteInputState);
  /** The subject's Play, and each result's (by index). */
  protected readonly player = new PlayToggle<number | 'subject'>(inject(PlaybackService));

  /** One choice per key signature (the major and its relative minor share one). */
  protected readonly keys = KEY_PAIRS.map((p) => ({ id: p.id, name: p.name }));
  protected readonly times = TIMES;

  // The subject stave.
  protected readonly keyId = signal('C');
  /** The speed to play at (crotchets a minute), from the BPM box. */
  protected readonly bpm = signal(STRETTO_BPM);
  protected readonly timeId = signal<TimeSignatureId>('4/4');
  protected readonly barCount = signal(2);
  protected readonly key = computed(() => keyById(this.keyId()) ?? KEYS[0]);
  protected readonly time = computed(() => TIME_SIGNATURES[this.timeId()]);
  protected readonly blank = computed(() => blankSubjectPiece(this.key(), this.time(), this.barCount()));

  // The search settings.
  protected readonly voices = signal<2 | 3>(2);
  protected readonly rules = signal<CounterpointRules>(DEFAULT_RULES);

  // The search and its results.
  protected readonly searching = signal(false);
  protected readonly progress = signal(0);
  protected readonly error = signal('');
  protected readonly finished = signal<Finished | null>(null);
  private abort: AbortController | null = null;

  /** Which strettos come first: those that sound best, or the most complex. */
  protected readonly order = signal<'accessible' | 'complex'>('accessible');

  protected readonly results = computed(() => {
    const f = this.finished();
    if (!f) return [];
    return (this.order() === 'complex' ? f.search.mostComplex : f.search.results).map((s, i) => ({ rank: i + 1, stretto: s, piece: strettoPiece(f.subject, s, STRETTO_BPM), entries: entryRows(s, f.subject.time) }));
  });
  /** The subject, voices or rules changed after the search: the results are for what was there before. */
  protected readonly stale = computed(() => {
    const f = this.finished();
    return !!f && (f.transcription !== this.input.transcription() || f.voices !== this.voices() || !sameRules(f.rules, this.rules()));
  });
  /** The rules that ruled most combinations out, most first (for the "nothing found" message). */
  protected readonly topReasons = computed(() => {
    const r = this.finished()?.search.rejected ?? {};
    return (Object.entries(r) as [RejectReason, number][])
      .filter(([reason, n]) => n > 0 && reason !== 'noOverlap')
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([reason]) => REJECT_REASONS[reason]);
  });

  constructor() {
    // A new stave (key, metre or length): the subject as written, laid onto it (in a new key, moved with it).
    let last: Piece | null = null;
    effect(() => {
      const blank = this.blank();
      untracked(() => {
        this.player.stop();
        const before = last;
        last = blank;
        if (!before || !this.input.hasNotes()) return this.input.load(blank);
        const keys = before.key.id === blank.key.id ? undefined : { from: before.key, to: blank.key };
        this.input.load(blank, relaid(this.input.transcription(), blank, keys));
      });
    });
  }

  // Settings --------------------------------------------------------------------

  protected setBpm(value: string): void {
    const n = Math.round(Number(value));
    if (n >= 30 && n <= 240) {
      this.bpm.set(n);
      // (Takes effect from the next play.)
      this.player.stop();
    }
  }

  protected setKey(id: string): void {
    if (keyById(id)) this.keyId.set(id);
  }

  protected setTime(id: string): void {
    if (!(TIMES as string[]).includes(id)) return;
    // Enough bars of the new metre (up to four) to hold the subject as written.
    const t = this.input.transcription();
    const ends = (['rh', 'lh'] as const).flatMap((staff) => {
      let at = 0;
      return t.bars.flatMap((b) => b[staff].map((n) => ((at += n.ticks), n.rest ? 0 : at)));
    });
    const end = Math.max(0, ...ends);
    const needed = Math.ceil(end / TIME_SIGNATURES[id as TimeSignatureId].barTicks - 1e-6);
    if (needed > this.barCount()) this.barCount.set(Math.min(4, needed));
    this.timeId.set(id as TimeSignatureId);
  }

  protected setBars(value: string): void {
    const n = Number(value);
    if (n >= 1 && n <= 4) this.barCount.set(n);
  }

  protected setVoices(n: 2 | 3): void {
    this.voices.set(n);
  }

  // Search ------------------------------------------------------------------------

  protected async find(): Promise<void> {
    this.player.stop();
    this.input.exit();
    const read = readSubject(this.input.transcription(), this.key(), this.time());
    if (read.error !== undefined) {
      this.error.set(read.error);
      return;
    }
    this.error.set('');
    this.abort?.abort();
    const abort = (this.abort = new AbortController());
    const settings = { voices: this.voices(), rules: { ...this.rules() }, transcription: this.input.transcription() };
    this.searching.set(true);
    this.progress.set(0);
    try {
      const search = await findStrettosAsync(read.subject, { voices: settings.voices, rules: settings.rules }, { signal: abort.signal, onProgress: (f) => this.progress.set(f) });
      this.finished.set({ search, subject: read.subject, ...settings });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
    } finally {
      if (this.abort === abort) {
        this.searching.set(false);
        this.abort = null;
      }
    }
  }

  protected cancel(): void {
    this.abort?.abort();
    this.abort = null;
    this.searching.set(false);
  }

  // Playback ------------------------------------------------------------------------

  protected setOrder(order: 'accessible' | 'complex'): void {
    this.player.stop();
    this.order.set(order);
  }

  protected toggleResult(index: number): void {
    this.player.toggle(index, this.results()[index]?.piece, this.bpm());
  }

  /** Play subject (or Space). */
  protected toggleSubject(): void {
    if (this.input.hasNotes() || this.player.isPlaying('subject')) this.player.toggle('subject', writtenPiece(this.blank(), this.input.transcription()), this.bpm());
  }

  protected percent(x: number): number {
    return Math.round(x * 100);
  }
}

/** Each later entry: which voice, when it comes in, and the interval. */
function entryRows(s: Stretto, time: TimeSignature): { voice: number; colour: string; when: string; interval: string }[] {
  return s.entries.slice(1).map((e, i) => ({
    voice: i + 2,
    colour: VOICE_COLOURS[(i + 2) as 2 | 3],
    when: describeHorizontal(e.horizontal, time),
    interval: describeVertical(e.vertical),
  }));
}
