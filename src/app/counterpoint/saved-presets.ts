/**
 * The user's own counterpoint rule presets, kept in this browser (localStorage). Storage may be
 * unavailable (private windows, blocked site data): then saving lasts for this visit only.
 */
import { CounterpointRules, PRESETS, sanitiseRules } from '../music/counterpoint-rules';

export interface SavedPreset {
  name: string;
  rules: CounterpointRules;
}

const STORAGE_KEY = 'stretto-rule-presets';
const MAX_NAME = 40;

export function loadSavedPresets(): SavedPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x.name === 'string' && x.name.trim())
      .map((x) => ({ name: String(x.name).trim().slice(0, MAX_NAME), rules: sanitiseRules(x.rules) }));
  } catch {
    return [];
  }
}

export function storeSavedPresets(presets: readonly SavedPreset[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

/** Why a name cannot be used for a new preset, or null. */
export function presetNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give the preset a name.';
  if (n.length > MAX_NAME) return `Keep the name under ${MAX_NAME} characters.`;
  if (PRESETS.some((p) => p.name.toLowerCase() === n.toLowerCase()) || n.toLowerCase() === 'custom') return `“${n}” is a built-in style — choose another name.`;
  return null;
}

/** Adds a preset, or replaces the one of the same name. */
export function withPreset(presets: readonly SavedPreset[], name: string, rules: CounterpointRules): SavedPreset[] {
  const n = name.trim();
  const rest = presets.filter((p) => p.name.toLowerCase() !== n.toLowerCase());
  return [...rest, { name: n, rules: { ...rules } }].sort((a, b) => a.name.localeCompare(b.name));
}
