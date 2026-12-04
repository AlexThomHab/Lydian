import { ChangeDetectionStrategy, Component, model, signal } from '@angular/core';
import { CounterpointRules, PRESETS, RULE_DEFINITIONS, RuleDefinition, RuleId, applyPreset, presetById, sameRules } from '../music/counterpoint-rules';
import { SavedPreset, loadSavedPresets, presetNameProblem, storeSavedPresets, withPreset } from './saved-presets';

/** The rules the presets set, by group (the rules panel). */
const STYLE_RULES = RULE_DEFINITIONS.filter((d) => !d.independent);
const GROUPS = [...new Set(STYLE_RULES.map((d) => d.group))].map((group) => ({ group, rules: STYLE_RULES.filter((d) => d.group === group) }));
/** The rules set apart from the presets (the perfect fourths), shown beside the preset menu. */
const INDEPENDENT_RULES = RULE_DEFINITIONS.filter((d) => d.independent);

/**
 * The counterpoint rules, as the Stretto and Sequences pages set them: a style preset (built in,
 * one of the user's own, or Custom), the rules set apart from the presets, and — on Edit rules —
 * every rule, with saving the set as a preset of one's own. Its fields sit in the page's own row
 * of settings; the rules panel takes a line of its own.
 */
@Component({
  selector: 'app-rules-settings',
  templateUrl: './rules-settings.component.html',
  styleUrl: './rules-settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
})
export class RulesSettingsComponent {
  readonly rules = model.required<CounterpointRules>();

  protected readonly ruleGroups = GROUPS;
  protected readonly independentRules = INDEPENDENT_RULES;
  protected readonly presets = PRESETS;
  /** The style chosen: a built-in preset's id, "saved:<name>", or "custom". */
  protected readonly presetId = signal('baroque');
  protected readonly saved = signal<SavedPreset[]>(loadSavedPresets());
  protected readonly open = signal(false);
  protected readonly presetName = signal('');
  protected readonly message = signal('');

  /** Choosing a style fills in its rules. */
  protected choosePreset(id: string): void {
    if (id === 'custom') {
      this.presetId.set('custom');
      this.open.set(true);
      return;
    }
    const builtIn = presetById(id);
    const mine = id.startsWith('saved:') ? this.saved().find((p) => `saved:${p.name}` === id) : undefined;
    const rules = builtIn?.rules ?? mine?.rules;
    if (!rules) return;
    // (The perfect fourths are set apart from the styles: a preset leaves them as they are.)
    this.rules.set(applyPreset(this.rules(), rules));
    this.presetId.set(id);
    this.message.set('');
  }

  /**
   * Changing a rule makes the rules your own (Custom), unless it brings them back to a preset.
   * A rule set apart from the presets (the fourths) changes without touching the preset.
   */
  protected setRule(def: RuleDefinition, raw: string): void {
    const value = def.number ? Math.max(def.number.min, Math.min(def.number.max, Math.round(Number(raw) || 0))) : raw;
    if (def.choices && !def.choices.some((c) => c.value === value)) return;
    this.rules.update((r) => ({ ...r, [def.id]: value }));
    if (def.independent) return;
    const match = PRESETS.find((p) => sameRules(p.rules, this.rules(), true));
    const mine = this.saved().find((p) => sameRules(p.rules, this.rules(), true));
    this.presetId.set(match ? match.id : mine ? `saved:${mine.name}` : 'custom');
    this.message.set('');
  }

  protected ruleValue(id: RuleId): string {
    return String(this.rules()[id]);
  }

  protected savePreset(): void {
    const name = this.presetName().trim();
    const problem = presetNameProblem(name);
    if (problem) {
      this.message.set(problem);
      return;
    }
    const next = withPreset(this.saved(), name, this.rules());
    this.saved.set(next);
    const stored = storeSavedPresets(next);
    this.presetId.set(`saved:${name}`);
    this.presetName.set('');
    this.message.set(stored ? `Saved “${name}”.` : `Saved “${name}” for this visit — this browser isn't keeping site data.`);
  }

  protected deletePreset(name: string): void {
    const next = this.saved().filter((p) => p.name !== name);
    this.saved.set(next);
    storeSavedPresets(next);
    if (this.presetId() === `saved:${name}`) this.presetId.set('custom');
    this.message.set(`Deleted “${name}”.`);
  }
}
