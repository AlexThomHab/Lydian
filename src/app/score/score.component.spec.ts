import { ComponentFixture, TestBed } from '@angular/core/testing';
import { blankPiece } from '../testing/blank-piece';
import { BarBox } from './engraving';
import { ScoreComponent } from './score.component';

/** VexFlow cannot draw in jsdom, so the bar boxes are supplied directly. */
describe('ScoreComponent', () => {
  let fixture: ComponentFixture<ScoreComponent>;
  const targets = () => fixture.nativeElement.querySelectorAll('.bar-target').length;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ScoreComponent] }).compileComponents();
    fixture = TestBed.createComponent(ScoreComponent);
    fixture.componentRef.setInput('piece', blankPiece());
    const boxes: BarBox[] = Array.from({ length: 4 }, (_, i) => ({ x: i * 0.25, y: 0, w: 0.25, h: 0.4 }));
    (fixture.componentInstance as unknown as { boxes: { set(b: BarBox[]): void } }).boxes.set(boxes);
    await fixture.whenStable();
  });

  it('takes clicks only when writable: one target per bar', async () => {
    expect(targets()).toBe(0);
    fixture.componentRef.setInput('writable', true);
    await fixture.whenStable();
    expect(targets()).toBe(4);
  });
});
