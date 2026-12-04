import { signal } from '@angular/core';
import type { Piece } from '../music/model';
import { PlaybackService } from './playback.service';

/**
 * Which of a page's play buttons is playing: one at a time, each a toggle (Play, then Stop).
 * Every play button on a page shares one of these.
 */
export class PlayToggle<Id extends string | number = string> {
  private readonly playingId = signal<Id | null>(null);

  constructor(readonly playback: PlaybackService) {}

  /** Plays `piece` for this button, or stops it if it is the one playing. */
  toggle(id: Id, piece: Piece | null | undefined, bpm: number): void {
    if (this.isPlaying(id)) {
      this.stop();
      return;
    }
    if (!piece) return;
    this.playback.stop();
    this.playingId.set(id);
    void this.playback.play(piece, bpm);
  }

  /** This button's piece is playing (or its piano is loading). */
  isPlaying(id: Id): boolean {
    return this.playingId() === id && (this.playback.playing() || this.playback.loading());
  }

  /** The bar to highlight on this button's score, while it plays. */
  barFor(id: Id): number | null {
    return this.isPlaying(id) ? this.playback.currentBar() : null;
  }

  /** "▶ Play", "Loading piano…" or "■ Stop", for this button. */
  label(id: Id, play = '▶ Play'): string {
    return this.isPlaying(id) ? (this.playback.loading() ? 'Loading piano…' : '■ Stop') : play;
  }

  stop(): void {
    this.playback.stop();
    this.playingId.set(null);
  }
}
