// SPDX-License-Identifier: GPL-3.0-only
import { z } from "zod";
import { FactCardSchema } from "./craft.js";

export const MAX_JSON_DEPTH = 32;
export const TOTAL_DATA_BUNDLE_BUDGET_BYTES = 2_097_152;

export const FACT_CARD_PROVENANCE_RE =
  /(?:\.lua\b|poe2db\.tw|poe2wiki\.net|pathofexile\.com|Patch\s+\d+\.\d|RePoE\s+[a-z0-9_.[\]]+|EE2\s+[a-z0-9_.]+|PoB2\s+)/i;

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function checkJsonDepth(value: unknown, maxDepth = MAX_JSON_DEPTH): boolean {
  const stack: Array<{ readonly val: unknown; readonly depth: number }> = [
    { val: value, depth: 0 },
  ];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      continue;
    }
    if (current.depth > maxDepth) {
      return false;
    }
    const val = current.val;
    if (isUnknownArray(val)) {
      if (current.depth + 1 > maxDepth && val.length > 0) {
        return false;
      }
      for (let i = 0; i < val.length; i += 1) {
        stack.push({ val: val[i], depth: current.depth + 1 });
      }
    } else if (isUnknownRecord(val)) {
      const entries: readonly unknown[] = Object.values(val);
      if (current.depth + 1 > maxDepth && entries.length > 0) {
        return false;
      }
      for (let i = 0; i < entries.length; i += 1) {
        stack.push({ val: entries[i], depth: current.depth + 1 });
      }
    }
  }
  return true;
}

export const DepthGuardSchema = z.unknown().refine((val) => checkJsonDepth(val, MAX_JSON_DEPTH), {
  message: `JSON nesting depth exceeds maximum allowed depth (${MAX_JSON_DEPTH})`,
});

export const EnBasesDocSchema = z.record(z.string().min(1), z.string().min(1));
export type EnBasesDoc = z.infer<typeof EnBasesDocSchema>;

export const CraftL10nDocSchema = z.object({
  version: z.string().min(1),
  source: z.string().min(1),
  base_to_slug: z.record(z.string().min(1), z.string().min(1)),
  zh_to_base: z.record(z.string().min(1), z.string().min(1)),
  zh_stat_templates: z.record(z.string().min(1), z.string().min(1)),
});
export type CraftL10nDoc = z.infer<typeof CraftL10nDocSchema>;

export const RuneKindAssetSchema = z.enum([
  "Rune",
  "SoulCore",
  "Idol",
  "Talisman",
  "AbyssalEye",
  "CongealedMist",
]);
export type RuneKindAsset = z.infer<typeof RuneKindAssetSchema>;

export const RuneSlotEffectAssetSchema = z.object({
  kind: RuneKindAssetSchema,
  req_level: z.number().int().nonnegative(),
  is_socket_bound: z.boolean(),
  stats: z.array(z.string()),
  bonded: z.array(z.string()),
});
export type RuneSlotEffectAsset = z.infer<typeof RuneSlotEffectAssetSchema>;

export const RuneCatalogEntrySchema = z.object({
  name: z.string().min(1),
  zh_cn: z.string(),
  zh_tw: z.string(),
  kind: RuneKindAssetSchema,
  is_socket_bound: z.boolean(),
  req_level: z.number().int().nonnegative(),
  slots: z.record(z.string().min(1), RuneSlotEffectAssetSchema),
});
export type RuneCatalogEntry = z.infer<typeof RuneCatalogEntrySchema>;

export const EmotionCatalogEntrySchema = z.object({
  short: z.string().min(1),
  legacy_name: z.string().min(1),
  live_name: z.string().min(1),
  metadata_id: z.string(),
  tier_level: z.number().int().positive(),
  zh_cn: z.string(),
  zh_tw: z.string(),
});
export type EmotionCatalogEntry = z.infer<typeof EmotionCatalogEntrySchema>;

export const InstillRecipeEntrySchema = z.object({
  node_id: z.number().int().nonnegative(),
  name: z.string().min(1),
  zh_cn: z.string(),
  recipe: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
  stats: z.array(z.string()),
});
export type InstillRecipeEntry = z.infer<typeof InstillRecipeEntrySchema>;

export const SpiritSupportEntrySchema = z.object({
  name: z.string().min(1),
  skill_id: z.string().min(1),
  spirit_cost: z.number().int().nonnegative(),
  zh_cn: z.string(),
  downgrade_to: z.string().min(1).nullable(),
});
export type SpiritSupportEntry = z.infer<typeof SpiritSupportEntrySchema>;

export const RuneInstillCatalogSchema = z.object({
  version: z.string().min(1),
  source: z.string().min(1),
  runes: z.array(RuneCatalogEntrySchema),
  emotions: z.array(EmotionCatalogEntrySchema),
  excluded_jewel_emotions: z.array(z.string().min(1)),
  instills: z.array(InstillRecipeEntrySchema),
  gold_respec_prices: z.array(z.number().int().nonnegative()),
  spirit_supports: z.array(SpiritSupportEntrySchema),
});
export type RuneInstillCatalog = z.infer<typeof RuneInstillCatalogSchema>;

export const WegameRuneTupleSchema = z.tuple([z.string().min(1), z.string(), z.string()]);
export type WegameRuneTuple = z.infer<typeof WegameRuneTupleSchema>;

export const WegameGemTupleSchema = z.tuple([
  z.string().min(1),
  z.number().int().min(0).max(1),
  z.string().min(1),
  z.string(),
  z.string(),
  z.number().int().min(0).max(1),
  z.string(),
  z.string(),
]);
export type WegameGemTuple = z.infer<typeof WegameGemTupleSchema>;

export const WegameRunesGemsSchema = z.object({
  version: z.string().min(1),
  source: z.string().min(1),
  bases: z.array(z.string().min(1)),
  runes: z.array(WegameRuneTupleSchema),
  gems: z.array(WegameGemTupleSchema),
});
export type WegameRunesGems = z.infer<typeof WegameRunesGemsSchema>;

export const ModsviewModEntrySchema = z.looseObject({
  mod_id: z.string().min(1).nullable(),
  name: z.string().nullable().optional(),
  level: z.number().int().nonnegative().nullable().optional(),
  gen_type_id: z.number().int().nonnegative().nullable().optional(),
  families: z.array(z.string()).optional(),
  drop_chance: z.number().nonnegative().nullable().optional(),
  weight: z.number().nonnegative().nullable().optional(),
  mod_type: z.string().nullable().optional(),
  display_tier: z.number().int().positive().optional(),
  internal_rank_asc: z.number().int().positive().optional(),
  is_active_drop_in_patch: z.boolean().optional(),
});
export type ModsviewModEntry = z.infer<typeof ModsviewModEntrySchema>;

export const ModsviewClassSchema = z.looseObject({
  item_class_label: z.string().min(1),
  has_measured_normal_weights: z.boolean(),
  max_normal_drop_chance: z.number().nonnegative(),
  pools: z.record(z.string().min(1), z.array(ModsviewModEntrySchema)),
});
export type ModsviewClass = z.infer<typeof ModsviewClassSchema>;

export const ModsviewWeightsDocSchema = z.object({
  patch: z.string().min(1),
  client_version: z.string().min(1),
  generated_at: z.string().min(1),
  source: z.string().min(1),
  slug_count: z.number().int().nonnegative(),
  measured_slug_count: z.number().int().nonnegative(),
  classes: z.record(z.string().min(1), ModsviewClassSchema),
});
export type ModsviewWeightsDoc = z.infer<typeof ModsviewWeightsDocSchema>;

export const ModWeightOverrideEntrySchema = z.object({
  weight: z.number().nonnegative(),
  confidence: z.string().min(1),
  note: z.string().min(1).optional(),
});
export type ModWeightOverrideEntry = z.infer<typeof ModWeightOverrideEntrySchema>;

export const WeightsOverridesSchema = z.object({
  patch: z.string().min(1),
  updated_at: z.string().min(1),
  defaults: z.object({
    desecrated_unomen_weight: z.number().nonnegative(),
    unmeasured_normal_pool_weight: z.number().nonnegative(),
    corrupted_implicit_weight: z.number().nonnegative(),
    corruption_upgrade_weight: z.number().nonnegative(),
  }),
  removed_levers_in_patch: z.array(z.string().min(1)),
  dormant_poe1_currencies_blacklist: z.array(z.string().min(1)),
  mod_weight_overrides: z.record(z.string().min(1), ModWeightOverrideEntrySchema),
});
export type WeightsOverrides = z.infer<typeof WeightsOverridesSchema>;

export const VerifiedFactCardSchema = FactCardSchema.refine(
  (card) => FACT_CARD_PROVENANCE_RE.test(card.source_ref.trim()),
  {
    message:
      "FactCard source_ref must cite a verifiable PoB2 Lua / PoE2DB / RePoE / EE2 / Patch source",
  },
);

export const MechanicsFactsDocSchema = z.array(VerifiedFactCardSchema).min(1);
export type MechanicsFactsDoc = z.infer<typeof MechanicsFactsDocSchema>;

export const RealmTranslationStatusSchema = z.enum([
  "translated",
  "patched_pobtools",
  "english_verbatim",
  "missing_id",
  "realm_only",
]);
export type RealmTranslationStatus = z.infer<typeof RealmTranslationStatusSchema>;

export const StatI18nTierSchema = z.enum(["P0", "P1", "P2"]);
export type StatI18nTier = z.infer<typeof StatI18nTierSchema>;

export const StatI18nEntrySchema = z.object({
  g: z.string().min(1),
  en: z.array(z.string().min(1)).min(1),
  tw: z.array(z.string().min(1)).optional(),
  cn: z.array(z.string().min(1)).optional(),
  tw_st: RealmTranslationStatusSchema,
  cn_st: RealmTranslationStatusSchema,
  better: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
  tier: StatI18nTierSchema,
});
export type StatI18nEntry = z.infer<typeof StatI18nEntrySchema>;

export const Trade2StatI18nDocSchema = z.object({
  schema_version: z.literal(1),
  patch: z.string().min(1),
  generated_at: z.string().min(1),
  leagues: z.object({
    intl: z.array(z.object({ id: z.string().min(1), text: z.string().optional() })).min(1),
    tw: z.array(z.object({ id: z.string().min(1), text: z.string().optional() })).min(1),
    cn: z.array(z.object({ id: z.string().min(1), text: z.string().optional() })).min(1),
  }),
  tablet_bases: z.record(
    z.string().min(1),
    z.object({
      implicit_stat_id: z.string().min(1),
      intl: z.string().min(1),
      tw: z.string().min(1).optional(),
      cn: z.string().min(1).optional(),
      max_uses: z.number().int().positive(),
    }),
  ),
  normative_bindings: z.record(z.string().min(1), z.array(z.string().min(1))),
  stats: z.record(z.string().min(1), StatI18nEntrySchema),
  realm_only_stats: z.object({
    tw: z.record(z.string().min(1), z.array(z.string().min(1))),
    cn: z.record(z.string().min(1), z.array(z.string().min(1))),
  }),
  summary: z.object({
    intl_unique_ids: z.number().int().nonnegative(),
    tw_translated: z.number().int().nonnegative(),
    tw_fallback_en: z.number().int().nonnegative(),
    cn_translated: z.number().int().nonnegative(),
    cn_fallback_en: z.number().int().nonnegative(),
  }),
});
export type Trade2StatI18nDoc = z.infer<typeof Trade2StatI18nDocSchema>;

export const QuestSpectreCatalogSchema = z.object({
  schema_version: z.literal(1),
  patch: z.string().min(1),
  tree_version: z.string().min(1),
  generated_at: z.string().min(1),
  classes: z.array(
    z.object({
      name: z.string().min(1),
      ascendancies: z.array(z.string().min(1)),
    }),
  ),
  jewel_slots: z.array(z.number().int().nonnegative()),
  quest_rewards: z.array(
    z.object({
      id: z.string().min(1),
      act: z.number().int().min(1).max(6),
      description: z.string().optional(),
      area: z.string().min(1),
      info: z.string().optional(),
      reward_type: z.string().min(1),
      stat: z.string().optional(),
      quest_points: z.number().int().nonnegative().optional(),
      options: z.array(z.string().min(1)).optional(),
      area_level: z.number().int().nonnegative().optional(),
      use_config: z.boolean().optional(),
      is_permanent: z.boolean(),
    }),
  ),
  spectres: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      spirit_cost: z.number().nonnegative(),
      companion_cost: z.number().nonnegative().optional(),
      monster_category: z.string().optional(),
      areas: z.array(z.string()),
      skills: z.array(z.string()),
      tameable: z.boolean(),
      bindable: z.boolean(),
    }),
  ),
});
export type QuestSpectreCatalog = z.infer<typeof QuestSpectreCatalogSchema>;

export const DataManifestFileEntrySchema = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  disk_bytes: z.number().int().nonnegative(),
  uncompressed_bytes: z.number().int().nonnegative(),
});
export type DataManifestFileEntry = z.infer<typeof DataManifestFileEntrySchema>;

export const DataManifestSchema = z.object({
  schema_version: z.literal(1),
  patch: z.string().min(1),
  tree_version: z.string().min(1),
  generated_at: z.string().min(1),
  total_disk_bytes: z.number().int().nonnegative(),
  budget_bytes: z.number().int().positive().max(TOTAL_DATA_BUNDLE_BUDGET_BYTES),
  within_budget: z.boolean(),
  files: z.record(z.string().min(1), DataManifestFileEntrySchema),
});
export type DataManifest = z.infer<typeof DataManifestSchema>;
