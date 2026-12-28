import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createEmptyWorldDraft } from '../data/sandboxWorld';
import { buildCustomSolWorldState } from '../data/solTemplates';
import {
  buildSolProtagonistAssistPrompt,
  buildSolWorldBuilderPrompt,
  mergeSolWorldPatchIntoDraft,
  parseSolProtagonistAssistJson,
  parseSolWorldBuilderJson,
} from '../engine';
import { RulesetSchema } from '../types/ruleset';

const ruleset = RulesetSchema.parse(rawRuleset);

describe('Slice-of-Life World Builder autocomplete & Aoi Hill routing', () => {
  it('parses SoL JSON, rejects underage NPCs, attaches optional explicit fields only when enabled, and builds connected venues', () => {
    const promptStd = buildSolWorldBuilderPrompt('cozy hillside town', { explicitMode: false, mode: 'autocomplete' });
    expect(promptStd).toContain('age >= 18');
    expect(promptStd).not.toContain('bedsideVoice');

    const promptExp = buildSolWorldBuilderPrompt('cozy hillside town', { explicitMode: true, mode: 'organize' });
    expect(promptExp).toContain('bedsideVoice');
    expect(promptExp).toContain('USER RAW NOTES');

    const raw = JSON.stringify({
      worldName: 'Maple Hill',
      neighborhood: 'East Ridge',
      premise: 'Quiet uphill neighborhood near the tram line.',
      venues: [
        { id: 'bakery', name: 'Dawn Bakery', description: 'Warm sourdough at 7 AM.' },
        { id: 'record_bar', name: 'Needle Bar', description: 'Vinyl booth and coffee.' },
      ],
      cast: [
        {
          name: 'Eli Park',
          age: 25,
          pronouns: 'he/they',
          occupation: 'Baker',
          bio: 'Early riser.',
          lovedTags: ['baked'],
          likedTags: ['coffee'],
          dislikedTags: ['fitness'],
          birthday: { season: 'autumn', day: 9 },
          preferredTempo: 'gentle',
          sexRole: 'service',
          bedsideVoice: 'soft factual note',
          turnOns: ['praise'],
        },
        {
          name: 'Rejected Entry',
          age: 17,
          pronouns: 'she/her',
          bio: 'Should be skipped',
        },
      ],
      jobs: [{ title: 'Morning Baker', venueId: 'bakery', statKey: 'craft', basePay: 70 }],
    });

    const parsedExp = parseSolWorldBuilderJson(raw, { explicitMode: true });
    expect(parsedExp.ok).toBe(true);
    if (!parsedExp.ok) return;
    expect(parsedExp.patch.cast).toHaveLength(1);
    expect(parsedExp.patch.cast![0].name).toBe('Eli Park');
    expect(parsedExp.patch.skippedUnderage).toEqual(['Rejected Entry']);
    expect(parsedExp.patch.cast![0].explicitProfile?.sexRole).toBe('service');

    const baseDraft = createEmptyWorldDraft();
    baseDraft.gameMode = 'slice_of_life';
    baseDraft.solConfig = { templateId: 'custom', contentMode: 'explicit' };
    baseDraft.protagonist.name = 'Jordan';
    baseDraft.protagonist.age = '24';

    const merged = mergeSolWorldPatchIntoDraft(baseDraft, parsedExp.patch, 'overwrite_present', true);
    expect(merged.draft.worldName).toBe('Maple Hill');
    expect(merged.draft.solVenues).toHaveLength(2);
    expect(merged.draft.people).toHaveLength(1);
    expect(merged.draft.people[0].lifeMeta?.explicitProfile?.preferredTempo).toBe('gentle');

    const world = buildCustomSolWorldState(merged.draft, ruleset, { campaignId: 'sol_wb_1', seed: 9 });
    expect(world.campaignName).toBe('Maple Hill');
    expect(world.dynamicNodes.some((n) => n.id === 'bakery')).toBe(true);
    expect(world.dynamicNodes.find((n) => n.id === 'sol_origin')?.exits.some((e) => e.toNodeId === 'bakery')).toBe(true);
    expect(world.entities.sol_npc_1.lifeProfile?.age).toBe(25);
    expect(world.entities.sol_npc_1.lifeProfile?.sexRole).toBe('service');
  });

  it('rejects underage protagonist age in parseSolProtagonistAssistJson and parses explicitProfile', () => {
    const draft = createEmptyWorldDraft();
    draft.gameMode = 'slice_of_life';
    draft.solConfig = { templateId: 'custom', contentMode: 'explicit' };
    const p = buildSolProtagonistAssistPrompt(draft, 'night shift barista');
    expect(p).toContain('integer age >= 18');
    expect(p).toContain('explicitProfile');

    const bad = parseSolProtagonistAssistJson(
      JSON.stringify({
        name: 'Sam',
        age: '16',
        pronouns: 'they/them',
        background: 'Barista in town.',
      }),
      { explicitMode: true },
    );
    expect(bad.ok).toBe(false);

    const parsed = parseSolProtagonistAssistJson(
      JSON.stringify({
        name: 'Sam',
        age: '24',
        pronouns: 'they/them',
        background: 'Barista in town.',
        explicitProfile: { preferredTempo: 'steady', sexRole: 'switch', turnOns: ['eye_contact'] },
      }),
      { explicitMode: true },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.age).toBe('24');
    expect(parsed.data.explicitProfile?.sexRole).toBe('switch');
  });

  it('routes templateId === aoi_hill to Aoi Hill Sharehouse in buildCustomSolWorldState', () => {
    const draft = createEmptyWorldDraft();
    draft.gameMode = 'slice_of_life';
    draft.solConfig = { templateId: 'aoi_hill', contentMode: 'standard' };
    draft.protagonist.name = 'Kai';
    draft.protagonist.age = '22';
    const world = buildCustomSolWorldState(draft, ruleset, { campaignId: 'sol_aoi_route', seed: 11 });
    expect(world.campaignName).toBe('Aoi Hill Sharehouse');
    expect(world.entities.aoi_hana).toBeTruthy();
    expect(world.dynamicNodes.length).toBeGreaterThanOrEqual(6);
  });
});
