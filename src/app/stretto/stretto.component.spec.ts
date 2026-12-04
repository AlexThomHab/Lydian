import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoteInputState } from '../note-input/note-input.state';
import { StrettoComponent } from './stretto.component';

describe('Stretto page', () => {
  let fixture: ComponentFixture<StrettoComponent>;
  let el: HTMLElement;
  let input: NoteInputState;
  const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text));
  const select = (hasValue: string) => [...el.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === hasValue))!;
  const choose = async (s: HTMLSelectElement, value: string) => {
    s.value = value;
    s.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  };
  /** Writes notes from the start: [letter, ticks] pairs. */
  const write = async (notes: [string, number][]) => {
    input.enter();
    for (const [letter, ticks] of notes) {
      input.setBase(ticks);
      input.letter(letter as 'C', false);
    }
    input.exit();
    await fixture.whenStable();
  };
  /** Presses Find and waits for the search (it yields to the page as it goes). */
  const find = async () => {
    button('Find')!.click();
    for (let i = 0; i < 200 && (el.querySelector('progress') || !el.querySelector('.results, .notice.error')); i++) {
      await new Promise((r) => setTimeout(r, 10));
      await fixture.whenStable();
    }
  };

  beforeEach(async () => {
    localStorage.removeItem('stretto-rule-presets');
    await TestBed.configureTestingModule({ imports: [StrettoComponent] }).compileComponents();
    fixture = TestBed.createComponent(StrettoComponent);
    await fixture.whenStable();
    el = fixture.nativeElement;
    input = fixture.debugElement.injector.get(NoteInputState);
  });

  it('lets the stave be clicked: notes to select, and a surface to write on in note input', async () => {
    // (The bars' click targets follow the engraving, which jsdom cannot draw; the browser check covers them.)
    const stave = el.querySelector('app-stave-editor app-score')!;
    expect(stave.querySelector('.input-surface')).toBeNull();
    el.querySelector<HTMLButtonElement>('.write-toggle')!.click();
    await fixture.whenStable();
    expect(stave.querySelector('.input-surface')).not.toBeNull();
  });

  it('asks for a subject before searching', async () => {
    await find();
    expect(el.querySelector('.notice.error')?.textContent).toMatch(/Write a subject/);
  });

  it('finds two-voice strettos for a written subject, each with its displacements, score, notation and Play', async () => {
    await write([['C', 4], ['G', 4], ['F', 2], ['E', 2], ['D', 2], ['C', 2], ['D', 4], ['B', 4], ['C', 8]]);
    await find();
    const cards = el.querySelectorAll('.result');
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.length).toBeLessThanOrEqual(20);
    expect(el.querySelector('.summary')?.textContent).toMatch(/combinations tried/);
    const first = cards[0];
    expect(first.querySelector('.entries')?.textContent).toMatch(/Voice 2\s+enters after .+ at the /);
    expect(first.querySelector('app-score')).not.toBeNull();
    expect(first.textContent).toContain('Play');
    // No complexity score or meters on the cards.
    expect(el.querySelector('.score-value, meter')).toBeNull();
    // The ones that sound best first; the most complex on request.
    const shown = () => (fixture.componentInstance['results']() as { stretto: { accessibility: number; score: { total: number } } }[]).map((r) => r.stretto);
    const accessible = shown().map((s) => s.accessibility);
    expect(accessible).toEqual([...accessible].sort((a, b) => b - a));
    button('Most complex')!.click();
    await fixture.whenStable();
    const complex = shown().map((s) => s.score.total);
    expect(complex).toEqual([...complex].sort((a, b) => b - a));
  }, 30_000);

  it('finds three-voice strettos, listing both later entries', async () => {
    await write([['C', 4], ['G', 4], ['F', 2], ['E', 2], ['D', 2], ['C', 2], ['D', 4], ['B', 4], ['C', 8]]);
    button('3')!.click();
    await fixture.whenStable();
    expect(button('Find three-voice')).toBeDefined();
    await find();
    const first = el.querySelector('.result .entries')?.textContent ?? '';
    expect(first).toMatch(/Voice 2/);
    expect(first).toMatch(/Voice 3/);
  }, 30_000);

  it('fills in the rules from a style, switches to Custom when one is changed, and saves presets', async () => {
    const presets = select('renaissance');
    await choose(presets, 'renaissance');
    button('Edit rules')!.click();
    await fixture.whenStable();
    const consecutive = el.querySelector<HTMLInputElement>('#rules-panel input[type=number]')!;
    expect(consecutive.value).toBe('3');
    await choose(select('outer'), 'allow');
    expect(presets.value).toBe('custom');

    const name = el.querySelector<HTMLInputElement>('.save-row input[type=text]')!;
    name.value = 'Loose Palestrina';
    name.dispatchEvent(new Event('input'));
    button('Save preset')!.click();
    await fixture.whenStable();
    expect(JSON.parse(localStorage.getItem('stretto-rule-presets')!)[0].name).toBe('Loose Palestrina');
    expect(presets.value).toBe('saved:Loose Palestrina');

    // Back to Baroque and then to the saved preset: its rules come back.
    await choose(presets, 'baroque');
    expect(select('outer').value).toBe('allow');
    await choose(presets, 'saved:Loose Palestrina');
    expect(select('outer').value).toBe('allow');
    expect(el.querySelector<HTMLInputElement>('#rules-panel input[type=number]')!.value).toBe('3');
  });

  it('sets the perfect fourths apart from the presets', async () => {
    const presets = select('renaissance');
    const fourths = select('imperfect');
    await choose(presets, 'renaissance');
    await choose(fourths, 'imperfect');
    expect(presets.value).toBe('renaissance');
    await choose(presets, 'baroque');
    expect(fourths.value).toBe('imperfect');
    // (And it is not among the rules the presets set.)
    button('Edit rules')!.click();
    await fixture.whenStable();
    expect(el.querySelector('#rules-panel')!.textContent).not.toContain('Perfect fourths');
  });

  it('refuses a built-in name for a saved preset', async () => {
    button('Edit rules')!.click();
    await fixture.whenStable();
    const name = el.querySelector<HTMLInputElement>('.save-row input[type=text]')!;
    name.value = 'Baroque';
    name.dispatchEvent(new Event('input'));
    button('Save preset')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.save-row .status')?.textContent).toMatch(/built-in/);
    expect(localStorage.getItem('stretto-rule-presets')).toBeNull();
  });

  it('explains when the subject itself breaks the rules', async () => {
    await choose(select('renaissance'), 'renaissance');
    // Leaps a 4th down, then keeps falling: no step back.
    await write([['C', 4], ['G', 4], ['F', 4], ['E', 4]]);
    await find();
    expect(el.querySelector('.results .notice')?.textContent).toMatch(/not followed by a step back/);
  }, 30_000);

});
