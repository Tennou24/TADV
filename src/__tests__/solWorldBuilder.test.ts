import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createEmptyWorldDraft } from '../data/sandboxWorld';
import { buildCustomSolWorldState } from '../data/solTemplates';
import {
  buildCharacterStaticXml,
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
    draft.protagonist.appearance = 'Short dark hair, oversized cardigan.';
    draft.protagonist.profile = {
      gender: 'Female',
      height: '164 cm',
      weight: '54 kg',
      hairStyle: 'Bob',
      hairColor: 'Black',
      eyeColor: 'Brown',
      bwh: '86-58-87 cm',
      build: 'Slender',
      notableFeatures: 'Small mole under left eye',
      outfit: 'Cream cardigan, dark jeans',
    };
    const world = buildCustomSolWorldState(draft, ruleset, { campaignId: 'sol_aoi_route', seed: 11 });
    expect(world.campaignName).toBe('Aoi Hill Sharehouse');
    expect(world.entities.aoi_hana).toBeTruthy();
    expect(world.dynamicNodes.length).toBeGreaterThanOrEqual(6);
    expect(world.entities.pc_player.appearance).toBe('Short dark hair, oversized cardigan.');
    expect(world.entities.pc_player.profile?.bwh).toBe('86-58-87 cm');
    expect(world.entities.pc_player.profile?.hairColor).toBe('Black');
  });

  it('requests and persists full Physical Profile (with BWH for female only) for SoL protagonist and cast NPCs', () => {
    const draft = createEmptyWorldDraft();
    draft.gameMode = 'slice_of_life';
    draft.solConfig = { templateId: 'custom', contentMode: 'standard' };
    draft.protagonist.profile = { gender: 'Female' };

    const protagStd = buildSolProtagonistAssistPrompt(draft, 'bookshop clerk');
    expect(protagStd).toContain('"profile"');
    expect(protagStd).toContain('hairStyle');
    expect(protagStd).toContain('notableFeatures');
    expect(protagStd).toContain('required if female');
    expect(protagStd).toContain('Gender: Female');

    draft.solConfig.contentMode = 'explicit';
    const protagExp = buildSolProtagonistAssistPrompt(draft, 'bookshop clerk');
    expect(protagExp).toContain('"profile"');
    expect(protagExp).toContain('explicitProfile');
    expect(protagExp).toContain('required if female');

    const wbStd = buildSolWorldBuilderPrompt('coastal bookstore district', { explicitMode: false });
    expect(wbStd).toContain('"profile"');
    expect(wbStd).toContain('required if female');
    const wbExp = buildSolWorldBuilderPrompt('coastal bookstore district', { explicitMode: true });
    expect(wbExp).toContain('"profile"');
    expect(wbExp).toContain('required if female');

    const femaleProtag = parseSolProtagonistAssistJson(
      JSON.stringify({
        name: 'Mina',
        age: '24',
        pronouns: 'she/her',
        appearance: 'Tall with tied-back chestnut hair.',
        profile: {
          gender: 'Female',
          age: '24',
          height: '169 cm',
          weight: '57 kg',
          hairStyle: 'Low ponytail',
          hairColor: 'Chestnut',
          eyeColor: 'Hazel',
          bwh: '88-59-89 cm',
          build: 'Athletic',
          notableFeatures: 'Light freckles',
          outfit: 'Linen shirt, cropped trousers',
        },
        background: 'Runs morning inventory at a neighborhood bookstore.',
      }),
    );
    expect(femaleProtag.ok).toBe(true);
    if (!femaleProtag.ok) return;
    expect(femaleProtag.data.profile?.bwh).toBe('88-59-89 cm');
    expect(femaleProtag.data.profile?.hairStyle).toBe('Low ponytail');

    const maleProtag = parseSolProtagonistAssistJson(
      JSON.stringify({
        name: 'Ren',
        age: '26',
        pronouns: 'he/him',
        profile: {
          gender: 'Male',
          age: '26',
          height: '181 cm',
          bwh: '99-88-99 cm',
          build: 'Athletic',
        },
      }),
    );
    expect(maleProtag.ok).toBe(true);
    if (!maleProtag.ok) return;
    expect(maleProtag.data.profile?.bwh).toBeUndefined();
    expect(maleProtag.data.profile?.height).toBe('181 cm');

    const wbParsed = parseSolWorldBuilderJson(
      JSON.stringify({
        worldName: 'Harbor Cove',
        venues: [{ id: 'bookshop', name: 'Tide Bookshop', description: 'Secondhand books.' }],
        cast: [
          {
            name: 'Sora Sato',
            age: 25,
            pronouns: 'she/her',
            bio: 'Bookbinder.',
            profile: {
              gender: 'Female',
              age: '25',
              height: '162 cm',
              weight: '52 kg',
              hairStyle: 'Wavy shoulder-length',
              hairColor: 'Auburn',
              eyeColor: 'Green',
              bwh: '84-57-86 cm',
              build: 'Slender',
              notableFeatures: 'Ink smudge on thumb',
              outfit: 'Canvas apron, knit sweater',
            },
          },
          {
            name: 'Theo Cruz',
            age: 28,
            pronouns: 'he/him',
            bio: 'Barista.',
            profile: {
              gender: 'Male',
              age: '28',
              height: '179 cm',
              bwh: '100-85-98 cm',
              build: 'Average',
            },
          },
          {
            name: 'Bad Profile Age',
            age: 24,
            pronouns: 'they/them',
            bio: 'Should be skipped.',
            profile: { age: '17', gender: 'Non-binary' },
          },
        ],
      }),
    );
    expect(wbParsed.ok).toBe(true);
    if (!wbParsed.ok) return;
    expect(wbParsed.patch.skippedUnderage).toEqual(['Bad Profile Age']);
    expect(wbParsed.patch.cast).toHaveLength(2);
    expect(wbParsed.patch.cast![0].profile?.bwh).toBe('84-57-86 cm');
    expect(wbParsed.patch.cast![1].profile?.bwh).toBeUndefined();

    const customDraft = createEmptyWorldDraft();
    customDraft.gameMode = 'slice_of_life';
    customDraft.solConfig = { templateId: 'custom', contentMode: 'standard' };
    customDraft.protagonist = {
      ...customDraft.protagonist,
      name: femaleProtag.data.name!,
      age: femaleProtag.data.age!,
      pronouns: femaleProtag.data.pronouns!,
      appearance: femaleProtag.data.appearance!,
      profile: femaleProtag.data.profile,
      background: femaleProtag.data.background!,
    };
    const merged = mergeSolWorldPatchIntoDraft(customDraft, wbParsed.patch, 'overwrite_present', false);
    const customWorld = buildCustomSolWorldState(merged.draft, ruleset, { campaignId: 'sol_prof_custom', seed: 13 });
    expect(customWorld.entities.pc_protagonist.profile?.bwh).toBe('88-59-89 cm');
    expect(customWorld.entities.pc_protagonist.appearance).toBe('Tall with tied-back chestnut hair.');
    expect(customWorld.entities.sol_npc_1.profile?.bwh).toBe('84-57-86 cm');
    expect(customWorld.entities.sol_npc_1.profile?.outfit).toBe('Canvas apron, knit sweater');
    expect(customWorld.entities.sol_npc_2.profile?.bwh).toBeUndefined();
    expect(customWorld.entities.sol_npc_2.profile?.height).toBe('179 cm');

    const xml = buildCharacterStaticXml([customWorld.entities.sol_npc_1], []);
    expect(xml).toContain('bwh="84-57-86 cm"');
    expect(xml).toContain('height="162 cm"');
    expect(xml).toContain('<features>Ink smudge on thumb</features>');
    expect(xml).toContain('<outfit>Canvas apron, knit sweater</outfit>');

    const harborDraft = { ...customDraft, solConfig: { templateId: 'harborlight' as const, contentMode: 'standard' as const } };
    const harborWorld = buildCustomSolWorldState(harborDraft, ruleset, { campaignId: 'sol_prof_hl', seed: 14 });
    expect(harborWorld.entities.pc_protagonist.profile?.bwh).toBe('88-59-89 cm');
    expect(harborWorld.entities.pc_protagonist.appearance).toBe('Tall with tied-back chestnut hair.');
  });
});
