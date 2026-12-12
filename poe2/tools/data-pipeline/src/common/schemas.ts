// SPDX-License-Identifier: GPL-3.0-only
import { z } from "zod";
import { TOTAL_BUNDLE_BUDGET_BYTES } from "../guards.js";

export const FACT_CARD_PROVENANCE_RE =
  /(?:\.lua\b|poe2db\.tw|poe2wiki\.net|pathofexile\.com|Patch\s+\d+\.\d|RePoE\s+[a-z0-9_.[\]]+|EE2\s+[a-z0-9_.]+|PoB2\s+)/i;

export const Pob2LiquidEmotionSchema = z.object({
  id: z.string().min(1),
  short: z.string().min(1),
  legacyName: z.string().min(1),
  liveName: z.string().min(1),
  tierLevel: z.number().int().positive(),
  radiusJewel: z.boolean(),
});
export type Pob2LiquidEmotion = z.infer<typeof Pob2LiquidEmotionSchema>;

export const Pob2MiscDataSchema = z.object({
  goldRespecPrices: z.array(z.number().int().nonnegative()),
  gameConstants: z.record(z.string().min(1), z.number()),
  characterConstants: z.record(z.string().min(1), z.number()),
});
export type Pob2MiscData = z.infer<typeof Pob2MiscDataSchema>;

export const Pob2SkillQualityStatSchema = z.object({
  stat: z.string().min(1),
  perQuality: z.number(),
});
export type Pob2SkillQualityStat = z.infer<typeof Pob2SkillQualityStatSchema>;

export const Pob2SkillMetadataSchema = z.object({
  skillId: z.string().min(1),
  name: z.string().optional(),
  support: z.boolean(),
  isLineage: z.boolean(),
  spiritReservationFlat: z.number().int().nonnegative().optional(),
  gemFamily: z.array(z.string().min(1)),
  qualityStats: z.array(Pob2SkillQualityStatSchema),
  altQualityStats: z.array(Pob2SkillQualityStatSchema).optional(),
});
export type Pob2SkillMetadata = z.infer<typeof Pob2SkillMetadataSchema>;

export const Pob2TreeClassSchema = z.object({
  name: z.string().min(1),
  ascendancies: z.array(z.string().min(1)),
});
export type Pob2TreeClass = z.infer<typeof Pob2TreeClassSchema>;

export const Pob2TreeInstillNodeSchema = z.object({
  nodeId: z.number().int().nonnegative(),
  name: z.string().min(1),
  recipe: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
  stats: z.array(z.string()),
});
export type Pob2TreeInstillNode = z.infer<typeof Pob2TreeInstillNodeSchema>;

export const Pob2TreeSummarySchema = z.object({
  treeVersion: z.string().min(1),
  classes: z.array(Pob2TreeClassSchema),
  jewelSlots: z.array(z.number().int().nonnegative()),
  instills: z.array(Pob2TreeInstillNodeSchema),
});
export type Pob2TreeSummary = z.infer<typeof Pob2TreeSummarySchema>;

export const CdnCxMarketSchema = z.object({
  league: z.string().min(1),
  market_id: z.string().min(1),
  volume_traded: z.record(z.string(), z.number().nonnegative()).optional(),
  lowest_stock: z.record(z.string(), z.number().nonnegative()).optional(),
  highest_stock: z.record(z.string(), z.number().nonnegative()).optional(),
  lowest_ratio: z.record(z.string(), z.number().nonnegative()).optional(),
  highest_ratio: z.record(z.string(), z.number().nonnegative()).optional(),
});
export type CdnCxMarket = z.infer<typeof CdnCxMarketSchema>;

export const CdnCxSnapshotSchema = z.object({
  next_change_id: z.union([z.number(), z.string()]).optional(),
  markets: z.array(CdnCxMarketSchema),
});
export type CdnCxSnapshot = z.infer<typeof CdnCxSnapshotSchema>;

export const BetterDirectionSchema = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
export type BetterDirection = z.infer<typeof BetterDirectionSchema>;

export const Ee2StatLineSchema = z.looseObject({
  ref: z.string().optional(),
  better: BetterDirectionSchema.optional(),
  trade: z
    .object({
      ids: z.record(z.string(), z.array(z.string().min(1))).optional(),
    })
    .optional(),
  matchers: z.array(z.looseObject({ string: z.string().optional() })).optional(),
});
export type Ee2StatLine = z.infer<typeof Ee2StatLineSchema>;

export const Ee2ItemLineSchema = z.looseObject({
  name: z.string().min(1),
  refName: z.string().optional(),
  namespace: z.string().optional(),
  release_state: z.string().optional(),
});
export type Ee2ItemLine = z.infer<typeof Ee2ItemLineSchema>;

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
  better: BetterDirectionSchema.optional(),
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

export const WeightsOverridesDocSchema = z.object({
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
  mod_weight_overrides: z.record(
    z.string().min(1),
    z.object({
      weight: z.number().nonnegative(),
      confidence: z.string().min(1),
      note: z.string().min(1).optional(),
    }),
  ),
});
export type WeightsOverridesDoc = z.infer<typeof WeightsOverridesDocSchema>;

export const MechanicsFactCardSchema = z
  .object({
    slug: z.string().min(1),
    title: z.string().min(1),
    category: z.string().min(1),
    tags: z.array(z.string().min(1)),
    poe1_or_stale_trap: z.string(),
    poe2_live_rule: z.string().min(1),
    formula_expr: z.string(),
    source_ref: z.string().min(1),
    patch_verified: z.string().min(1),
    keywords: z.array(z.string()).optional(),
    zh: z.array(z.string()).optional(),
  })
  .refine((c) => FACT_CARD_PROVENANCE_RE.test(c.source_ref.trim()), {
    message:
      "FactCard source_ref must cite a verifiable PoB2 Lua / RePoE / EE2 / PoE2DB / Patch source",
  });
export type MechanicsFactCard = z.infer<typeof MechanicsFactCardSchema>;

export const MechanicsFactsDocSchema = z.array(MechanicsFactCardSchema).min(1);
export type MechanicsFactsDoc = z.infer<typeof MechanicsFactsDocSchema>;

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

export const RuneInstillCatalogDocSchema = z.object({
  version: z.string().min(1),
  source: z.string().min(1),
  runes: z.array(
    z.object({
      name: z.string().min(1),
      zh_cn: z.string(),
      zh_tw: z.string(),
      kind: z.string().min(1),
      is_socket_bound: z.boolean(),
      req_level: z.number().int().nonnegative(),
      slots: z.record(
        z.string().min(1),
        z.object({
          kind: z.string().min(1),
          req_level: z.number().int().nonnegative(),
          is_socket_bound: z.boolean(),
          stats: z.array(z.string()),
          bonded: z.array(z.string()),
        }),
      ),
    }),
  ),
  emotions: z.array(
    z.object({
      short: z.string().min(1),
      legacy_name: z.string().min(1),
      live_name: z.string().min(1),
      metadata_id: z.string(),
      tier_level: z.number().int().positive(),
      zh_cn: z.string(),
      zh_tw: z.string(),
    }),
  ),
  excluded_jewel_emotions: z.array(z.string().min(1)),
  instills: z.array(
    z.object({
      node_id: z.number().int().nonnegative(),
      name: z.string().min(1),
      zh_cn: z.string(),
      recipe: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
      stats: z.array(z.string()),
    }),
  ),
  gold_respec_prices: z.array(z.number().int().nonnegative()),
  spirit_supports: z.array(
    z.object({
      name: z.string().min(1),
      skill_id: z.string().min(1),
      spirit_cost: z.number().int().nonnegative(),
      zh_cn: z.string(),
      downgrade_to: z.string().min(1).nullable(),
    }),
  ),
});
export type RuneInstillCatalogDoc = z.infer<typeof RuneInstillCatalogDocSchema>;

export const WegameRunesGemsDocSchema = z.object({
  version: z.string().min(1),
  source: z.string().min(1),
  bases: z.array(z.string().min(1)),
  runes: z.array(z.tuple([z.string().min(1), z.string(), z.string()])),
  gems: z.array(
    z.tuple([
      z.string().min(1),
      z.number().int().min(0).max(1),
      z.string().min(1),
      z.string(),
      z.string(),
      z.number().int().min(0).max(1),
      z.string(),
      z.string(),
    ]),
  ),
});
export type WegameRunesGemsDoc = z.infer<typeof WegameRunesGemsDocSchema>;

export const QuestSpectreCatalogDocSchema = z.object({
  schema_version: z.literal(1),
  patch: z.string().min(1),
  tree_version: z.string().min(1),
  generated_at: z.string().min(1),
  classes: z.array(Pob2TreeClassSchema),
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
export type QuestSpectreCatalogDoc = z.infer<typeof QuestSpectreCatalogDocSchema>;

export const WegameCnStatPatchDocSchema = z.object({
  schema_version: z.literal(1),
  patch: z.string().min(1),
  source: z.string().min(1),
  max_placeholders: z.literal(1),
  stat_count: z.number().int().nonnegative(),
  multiline_count: z.number().int().nonnegative(),
  rejected_multi_hash_count: z.number().int().nonnegative(),
  templates: z.record(z.string().min(1), z.string().min(1)),
  zh_to_unique: z.record(z.string().min(1), z.string().min(1)),
  static_en_to_cn: z.record(z.string().min(1), z.string().min(1)).optional(),
  base_en_to_cn: z.record(z.string().min(1), z.string().min(1)).optional(),
  cn_leagues: z.array(z.string().min(1)).optional(),
});
export type WegameCnStatPatchDoc = z.infer<typeof WegameCnStatPatchDocSchema>;

export const DataManifestDocSchema = z.object({
  schema_version: z.literal(1),
  patch: z.string().min(1),
  tree_version: z.string().min(1),
  generated_at: z.string().min(1),
  total_disk_bytes: z.number().int().nonnegative(),
  budget_bytes: z.number().int().positive().max(TOTAL_BUNDLE_BUDGET_BYTES),
  within_budget: z.boolean(),
  files: z.record(
    z.string().min(1),
    z.object({
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      disk_bytes: z.number().int().nonnegative(),
      uncompressed_bytes: z.number().int().nonnegative(),
    }),
  ),
});
export type DataManifestDoc = z.infer<typeof DataManifestDocSchema>;
