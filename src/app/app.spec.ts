import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('opens on the Stretto page, with Sequences a click away', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1 .entry')?.textContent).toBe('Lydian');
    expect(el.querySelector('app-stretto')).not.toBeNull();
    await router.navigateByUrl('/sequences');
    await fixture.whenStable();
    expect(el.querySelector('app-sequences')).not.toBeNull();
    expect(el.querySelector('a.selected .tab-name')?.textContent).toBe('Sequences');
  });
});
