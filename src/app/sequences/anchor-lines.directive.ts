import { Directive, ElementRef, OnDestroy, afterNextRender, inject, input } from '@angular/core';

const SVG = 'http://www.w3.org/2000/svg';
/** More than this many pixels between two heads, one above the other, and they are on different systems. */
const SYSTEM_GAP = 70;

/**
 * Joins each voice's anchors in a drawn framework: a line from every A notehead to the B that
 * follows it, in the voice's colour. Noteheads are found by their colour once the score has
 * drawn (and again whenever it redraws), so the score itself needs no changes. If the heads
 * found do not match the anchors expected, no lines are drawn.
 */
@Directive({ selector: '[appAnchorLines]', host: { style: 'position: relative; display: block' } })
export class AnchorLinesDirective implements OnDestroy {
  /** Per voice: its colour and how many anchors it has (A, B, A, B…). */
  readonly appAnchorLines = input.required<{ colour: string; count: number }[]>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private observer?: MutationObserver;
  private overlay?: SVGSVGElement;
  private frame = 0;

  constructor() {
    afterNextRender(() => {
      this.observer = new MutationObserver((records) => {
        if (records.every((r) => this.overlay && (r.target === this.overlay || this.overlay.contains(r.target)))) return;
        this.schedule();
      });
      this.observer.observe(this.host, { childList: true, subtree: true });
      window.addEventListener('resize', this.schedule);
      this.schedule();
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    window.removeEventListener('resize', this.schedule);
    cancelAnimationFrame(this.frame);
  }

  private readonly schedule = () => {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  };

  private draw(): void {
    this.overlay?.remove();
    this.overlay = undefined;
    const score = this.host.querySelector('svg');
    if (!score) return;
    const box = this.host.getBoundingClientRect();
    // (Measured against the scrolled content, which the overlay scrolls with.)
    const dx = this.host.scrollLeft - box.left;
    const dy = this.host.scrollTop - box.top;
    const lines: { x1: number; y1: number; x2: number; y2: number; colour: string }[] = [];
    for (const { colour, count } of this.appAnchorLines()) {
      const heads = this.headsOf(score, colour);
      if (heads.length !== count) continue;
      for (let i = 0; i + 1 < heads.length; i += 2) {
        const [a, b] = [heads[i], heads[i + 1]];
        // An A at the end of one system and its B on the next: no line.
        if (a.system !== b.system) continue;
        lines.push({ x1: a.right + dx, y1: a.y + dy, x2: b.left + dx, y2: b.y + dy, colour });
      }
    }
    if (!lines.length) return;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'anchor-lines');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', String(this.host.scrollWidth));
    svg.setAttribute('height', String(this.host.scrollHeight));
    svg.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;overflow:visible';
    for (const l of lines) {
      const line = document.createElementNS(SVG, 'line');
      for (const [k, v] of Object.entries({ x1: l.x1 + 3, y1: l.y1, x2: l.x2 - 3, y2: l.y2 })) line.setAttribute(k, String(v));
      line.setAttribute('stroke', l.colour);
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-opacity', '0.7');
      line.setAttribute('stroke-linecap', 'round');
      svg.appendChild(line);
    }
    this.overlay = svg;
    this.host.appendChild(svg);
  }

  /** Noteheads drawn in a colour, in reading order: system by system, left to right (one per head, however many shapes draw it). */
  private headsOf(score: SVGSVGElement, colour: string): { left: number; right: number; y: number; system: number }[] {
    const want = colour.toLowerCase();
    const found: { left: number; right: number; y: number; system: number }[] = [];
    for (const el of Array.from(score.querySelectorAll<SVGGraphicsElement>('[fill]'))) {
      if (el.getAttribute('fill')?.toLowerCase() !== want) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.width > 40) continue;
      const head = { left: r.left, right: r.right, y: r.top + r.height / 2, system: 0 };
      if (!found.some((f) => Math.abs(f.left - head.left) < 2 && Math.abs(f.y - head.y) < 2)) found.push(head);
    }
    // Systems: the heads (all on one stave) fall into bands, a wide gap between one system and the next.
    const byY = [...found].sort((a, b) => a.y - b.y);
    byY.forEach((h, i) => (h.system = i && h.y - byY[i - 1].y > SYSTEM_GAP ? byY[i - 1].system + 1 : i ? byY[i - 1].system : 0));
    return found.sort((a, b) => a.system - b.system || a.left - b.left || a.y - b.y);
  }
}
