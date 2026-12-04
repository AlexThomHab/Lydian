/**
 * Each voice's colour, as MuseScore colours its voices (1 blue, 2 green, 3 orange). The only colour
 * in the app: it always means a voice. Kept in step with --voice-1…3 in styles.css (VexFlow draws
 * with these values directly, so they cannot be CSS variables there).
 */
export const VOICE_COLOURS = { 1: '#1c67d1', 2: '#1e8a4c', 3: '#c4660f' } as const;
