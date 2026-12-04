import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InvertibleComponent } from './invertible.component';

describe('InvertibleComponent', () => {
  let fixture: ComponentFixture<InvertibleComponent>;
  let el: HTMLElement;
  const type = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const cellsOf = (pair: number) => [...el.querySelectorAll('.pair')[pair].querySelectorAll('.cell')] as HTMLElement[];

  beforeEach(async () => {
    localStorage.removeItem('invertible-numbering');
    await TestBed.configureTestingModule({ imports: [InvertibleComponent] }).compileComponents();
    fixture = TestBed.createComponent(InvertibleComponent);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('shows the eight intervals for a shift, each in its category', async () => {
    expect(cellsOf(0).length).toBe(8);
    // Jv = 0 changes nothing: 0, 2, 4, 5, 7 stay consonant.
    expect(cellsOf(0).filter((c) => c.classList.contains('fixedConsonances')).map((c) => c.querySelector('.number')!.textContent)).toEqual(['0', '2', '4', '5', '7']);
    await type(el.querySelector('input.index')!, '-2');
    expect(el.querySelector('.jv')!.textContent).toContain('Jv = -2');
    expect(cellsOf(0)[5].classList.contains('variableConsonances')).toBe(true);
  });

  it('tells what a clicked interval becomes', async () => {
    await type(el.querySelector('input.index')!, '-4');
    (cellsOf(0)[5].querySelector('button.pick') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('.detail h3')!.textContent).toBe('Sixth (5) → second (1)');
    expect(el.querySelector('.detail')!.textContent).toContain('the sixth (5) becomes a second (1)');
    // Clicked again, it closes.
    (cellsOf(0)[5].querySelector('button.pick') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('.detail h3')).toBeNull();
  });

  it('numbers the intervals from 0 (Taneyev) or from 1 (standard), and remembers the choice', async () => {
    const standard = () => [...el.querySelectorAll('.segmented button')].find((b) => b.textContent!.includes('Standard')) as HTMLButtonElement;
    expect(cellsOf(0).map((c) => c.querySelector('.number')!.textContent)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
    standard().click();
    await type(el.querySelector('input.index')!, '-4');
    expect(cellsOf(0).map((c) => c.querySelector('.number')!.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(el.querySelector('.summary')!.textContent).toContain('1, 3, 5');
    (cellsOf(0)[5].querySelector('button.pick') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('.detail h3')!.textContent).toBe('Sixth (6) → second (2)');
    expect(localStorage.getItem('invertible-numbering')).toBe('standard');
    localStorage.removeItem('invertible-numbering');
  });

  it('says "a unison", not "an unison"', async () => {
    await type(el.querySelector('input.index')!, '-2');
    (cellsOf(0)[2].querySelector('button.pick') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('.detail')!.textContent).toContain('becomes a unison (0)');
  });

  it('adds intervals above the octave one at a time, up to two octaves, and takes the last away', async () => {
    const add = () => el.querySelector('.add button') as HTMLButtonElement | null;
    expect(add()!.textContent).toContain('8, ninth');
    add()!.click();
    await fixture.whenStable();
    expect(cellsOf(0).length).toBe(9);
    expect(cellsOf(0)[8].querySelector('.name')!.textContent).toBe('Ninth');
    for (let i = 0; i < 6; i++) {
      add()!.click();
      await fixture.whenStable();
    }
    expect(cellsOf(0).length).toBe(15);
    expect(add()).toBeNull();
    (el.querySelector('.cell .remove') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(cellsOf(0).length).toBe(14);
    expect(add()!.textContent).toContain('14, fifteenth');
  });

  it('with three voices, shows each pair, the third shifted by the sum', async () => {
    ([...el.querySelectorAll('.segmented button')] as HTMLButtonElement[])[1].click();
    await fixture.whenStable();
    const [prime, doublePrime] = [...el.querySelectorAll('input.index')] as HTMLInputElement[];
    await type(prime, '4');
    await type(doublePrime, '-2');
    expect(el.querySelectorAll('.pair').length).toBe(3);
    expect(el.querySelector('output.sum')!.textContent!.trim()).toBe('2');
    expect([...el.querySelectorAll('.jv')].map((j) => j.textContent!.trim())).toEqual(['Jv′ = 4', 'Jv″ = -2', 'JvΣ = 2']);
  });
});
