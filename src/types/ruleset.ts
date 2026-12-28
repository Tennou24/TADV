import { z } from 'zod';

export const AttributeDefSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  shortLabel: z.string().min(1),
  defaultValue: z.number().int().min(0),
  description: z.string().optional(),
});

export const DerivedStatDefSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  formula: z.string().min(1),
  round: z.enum(['floor', 'ceil', 'round', 'none']).default('floor'),
  min: z.number().optional(),
  max: z.number().optional(),
});

export const ResourcePoolDefSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  maxStatKey: z.string().min(1),
  color: z.string().min(1),
});

export const CurrencyDefSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  shortLabel: z.string().min(1),
});

export const EquipmentSlotDefSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
});

export const RarityTierDefSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  color: z.string().min(1),
  priceMult: z.number().positive(),
});

export const StatusEffectDefSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(['buff', 'debuff', 'dot', 'hot', 'control', 'downed']),
  defaultDuration: z.number().int().min(1),
  tickType: z.enum(['round', 'minute']).default('round'),
  color: z.string().default('#94a3b8'),
  description: z.string(),
  statModifiers: z.record(z.string(), z.number()).default({}),
  damagePerTickFormula: z.string().optional(),
  healPerTickFormula: z.string().optional(),
  damageTakenMult: z.number().positive().optional(),
  attackRollBonus: z.number().optional(),
  skipsTurn: z.boolean().optional(),
  blocksSkills: z.boolean().optional(),
  forcesTargetSource: z.boolean().optional(),
});

export const RangeBandSchema = z.enum(['Melee', 'Close', 'Far']);

export const RulesetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  genre: z.string().min(1),
  version: z.string().min(1),
  attributes: z.array(AttributeDefSchema).min(1),
  derivedStats: z.array(DerivedStatDefSchema).min(1),
  resourcePools: z.array(ResourcePoolDefSchema).min(1),
  currencies: z.array(CurrencyDefSchema).min(1),
  equipmentSlots: z.array(EquipmentSlotDefSchema).min(1),
  rarityTiers: z.array(RarityTierDefSchema).min(1),
  statusEffects: z.array(StatusEffectDefSchema),
  rangeBands: z.array(RangeBandSchema).length(3),
  xpCurve: z.object({
    base: z.number().int().positive(),
    growthPerLevel: z.number().int().nonnegative(),
  }),
  diceRules: z.object({
    attackDie: z.string().default('1d20'),
    baseCritThreshold: z.number().int().min(2).max(20).default(20),
    fumbleThreshold: z.number().int().min(1).max(19).default(1),
    critDamageMult: z.number().positive().default(1.75),
    deathSaveDc: z.number().int().min(1).max(20).default(10),
    deathSaveSuccessesNeeded: z.number().int().min(1).max(5).default(3),
    deathSaveFailuresNeeded: z.number().int().min(1).max(5).default(3),
  }),
  safetyBounds: z.object({
    maxAdHocDamagePerLevel: z.number().int().positive().default(15),
    maxAdHocStatusDuration: z.number().int().positive().default(5),
  }),
});

export type AttributeDef = z.infer<typeof AttributeDefSchema>;
export type DerivedStatDef = z.infer<typeof DerivedStatDefSchema>;
export type ResourcePoolDef = z.infer<typeof ResourcePoolDefSchema>;
export type CurrencyDef = z.infer<typeof CurrencyDefSchema>;
export type EquipmentSlotDef = z.infer<typeof EquipmentSlotDefSchema>;
export type RarityTierDef = z.infer<typeof RarityTierDefSchema>;
export type StatusEffectDef = z.infer<typeof StatusEffectDefSchema>;
export type RangeBand = z.infer<typeof RangeBandSchema>;
export type Ruleset = z.infer<typeof RulesetSchema>;
