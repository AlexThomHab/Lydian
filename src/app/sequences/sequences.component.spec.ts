import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoteInputState } from '../note-input/note-input.state';
import { chordName } from '../music/canon/harmony';
import { SequencesComponent } from './sequences.component';

describe('Sequences page', () => {
  let fixture: ComponentFixture<SequencesComponent>;
  let el: HTMLElement;
  let input: NoteInputState;
  const settle = () => fixture.whenStable();
  const change = async (s: HTMLSelectElement, value: string) => {
    s.value = value;
    s.dispatchEvent(new Event('change'));
    await settle();
  };
  const byLabel = (label: string) => el.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text))!;
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  /** Writes whole-note chords, one a bar: each a letter, then Shift + letters. */
  const writeChords = async (...chords: string[][]) => {
    input.enter();
    input.setBase(16);
    for (const [first, ...rest] of chords) {
      input.letter(first as 'C', false);
      for (const l of rest) input.letter(l as 'C', true);
    }
    input.exit();
    await settle();
  };
  const events = () => (fixture.componentInstance['events']() as Parameters<typeof chordName>[0][]).map(chordName);
  const legend = () => el.querySelector('.legend')?.textContent?.replace(/\s+/g, ' ') ?? '';
  /** Steps through the results until the legend shows both voices' A → B. */
  const findResult = async (v1: string, v2: string) => {
    const total = Number(/of (\d+)/.exec(el.querySelector('.pager .count')!.textContent!)![1]);
    for (let i = 0; i < total && !(legend().includes(`Voice 1: ${v1}`) && legend().includes(`Voice 2: ${v2}`)); i++) await click(button('Next'));
    expect(legend()).toContain(`Voice 1: ${v1}`);
    expect(legend()).toContain(`Voice 2: ${v2}`);
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [SequencesComponent] }).compileComponents();
    fixture = TestBed.createComponent(SequencesComponent);
    input = fixture.debugElement.injector.get(NoteInputState);
    await settle();
    el = fixture.nativeElement;
  });

  it('names the chords as written and finds the strettos over their sequence, with no step to confirm it', async () => {
    await writeChords(['C', 'E', 'G'], ['F', 'A', 'C']);
    expect([...el.querySelectorAll('[aria-live] .chord-name')].map((c) => c.textContent!.trim())).toEqual(['C', 'F']);
    // Nothing to confirm or repeat: no generate step, no repetitions.
    expect(button('Generate sequence')).toBeUndefined();
    expect(byLabel('Repetitions')).toBeNull();
    // Advanced settings are there, but closed.
    expect(el.querySelector<HTMLDetailsElement>('details.advanced')!.open).toBe(false);
    await click(button('Find strettos'));
    expect(events()).toEqual(['C', 'F', 'Bdim', 'Em', 'Am', 'Dm']);
    expect(el.textContent).toContain('Over the Descending fifths sequence');
    expect(el.querySelector('.pager .count')?.textContent).toMatch(/Result 1 of \d+/);
    // No tempo mark on the staves: the BPM box sets the speed.
    expect(el.textContent).not.toContain('= 72');
    const bpm = el.querySelector<HTMLInputElement>('input[aria-label="BPM"]')!;
    bpm.value = '100';
    bpm.dispatchEvent(new Event('change'));
    await settle();
    expect(fixture.componentInstance['bpm']()).toBe(100);
  });

  it('sequences the same chords other ways: the Romanesca, a 3rd lower each time', async () => {
    await writeChords(['C', 'E', 'G'], ['G', 'B', 'D']);
    await change(byLabel('Interval'), '2:3');
    await click(button('Find strettos'));
    expect(events()).toEqual(['C', 'G', 'Am', 'Em', 'F', 'C']);
    expect(el.textContent).toContain('Romanesca');
  });

  it('reads how the pair moves from a third chord: the Romanesca, written as four chords on the treble stave', async () => {
    input.enter();
    input.setBase(4);
    for (const [first, ...rest] of [['C', 'E', 'G'], ['G', 'B', 'D'], ['A', 'C', 'E'], ['E', 'G', 'B']]) {
      input.letter(first as 'C', false);
      for (const l of rest) input.letter(l as 'C', true);
    }
    input.exit();
    await settle();
    expect(input.transcription().bars[0].lh.every((n) => n.rest)).toBe(true);
    await click(button('Find strettos'));
    expect(events()).toEqual(['C', 'G', 'Am', 'Em', 'F', 'C']);
    expect(el.querySelector('.written-note')?.textContent).toContain('down a 3rd');
    expect(el.textContent).toContain('Romanesca');
  });

  it('says what is wrong when the stave does not hold two chords', async () => {
    await writeChords(['C']);
    await click(button('Find strettos'));
    expect(el.querySelector('.notice.error')?.textContent).toContain('single note');
    expect(el.querySelector('.results')).toBeNull();
  });

  it('shows the strettos in the chords as voiced first, then those that add notes', async () => {
    // C4 E4 G4, then C4 F4 A4 (the common tone held): a voicing that holds strettos of its own.
    await writeChords(['G', 'E', 'C'], ['C', 'F', 'A']);
    await click(button('Find strettos'));
    const views = fixture.componentInstance['views']() as { added: number; status: string }[];
    const added = views.map((v) => v.added);
    expect(added).toEqual([...added].sort((a, b) => a - b));
    expect(added.some((n) => n > 0)).toBe(true);
    expect(views.filter((v) => !v.added && v.status === 'works').length).toBeGreaterThan(0);
    expect(el.querySelector('.results .voicing-tag')?.textContent).toContain('In your voicing');
    expect(el.querySelector('.results .summary')?.textContent).toMatch(/\d+ in your voicing/);
  });

  it('says when no stretto lies in the voicing as written', async () => {
    await writeChords(['C', 'E', 'G'], ['F', 'A', 'C']);
    await click(button('Find strettos'));
    expect(el.querySelector('.results .voicing-tag.added')).not.toBeNull();
    expect(el.querySelector('.results')!.textContent).toContain('None of these lie in your voicing alone');
  });

  it('says when the chords or settings change after the strettos were found', async () => {
    await writeChords(['C', 'E', 'G'], ['F', 'A', 'C']);
    await click(button('Find strettos'));
    expect(el.querySelector('.results .stale')).toBeNull();
    await change(byLabel('Interval'), '2:3');
    expect(el.querySelector('.results .stale')).not.toBeNull();
  });

  it('finds the example framework, drawn in colour, with its facts and the detail on demand — entries under a 12th only', async () => {
    await writeChords(['C', 'E', 'G'], ['F', 'A', 'C']);
    await click(button('Find strettos'));
    expect(el.querySelector('.pager .count')?.textContent).toMatch(/Result 1 of \d+/);
    expect([...byLabel('Entry').options].map((o) => o.value).filter((v) => /12th|13th|14th|15th|octaves/.test(v))).toEqual([]);
    expect(button('Compose')).toBeUndefined();
    await change(byLabel('Entry'), 'a major 6th above');
    await findResult('C4 → F4', 'A4 → D5');
    const facts = el.querySelector('.results > .facts')!.textContent!;
    expect(facts).toContain('up a perfect 4th');
    expect(facts).toContain('a major 6th above, one chord later');
    expect(facts).toContain('the 12th');
    expect(el.querySelector('.framework app-score')).not.toBeNull();
    // The detail is there, closed.
    const details = el.querySelector<HTMLDetailsElement>('details.details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('root → root, 3rd → 3rd');
    expect(details.textContent).toContain('major 3rd');
    expect(details.textContent).toContain('double counterpoint at the 12th');
  });

  it('keeps invalid frameworks behind the filters: chromatic imitation breaks later', async () => {
    await writeChords(['C', 'E', 'G'], ['F', 'A', 'C']);
    const chromatic = [...el.querySelectorAll<HTMLButtonElement>('[aria-labelledby="imitation-label"] button')].find((b) => b.textContent?.includes('Chromatic'))!;
    await click(chromatic);
    await click(button('Find strettos'));
    const box = el.querySelector<HTMLInputElement>('details.filters input[type="checkbox"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    const total = Number(/of (\d+)/.exec(el.querySelector('.pager .count')!.textContent!)![1]);
    let broken = false;
    for (let i = 0; i < total && !broken; i++) {
      broken = !!el.querySelector('.checks .bad')?.textContent?.match(/breaks at chord \d/);
      if (!broken) await click(button('Next'));
    }
    expect(broken).toBe(true);
    expect(el.querySelector('.results .status-tag')).not.toBeNull();
  });
});
