// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  buildFactCardIndex,
  buildPoe2ReferenceIndex,
  EMPTY_COOKBOOK_RUNTIME_BUNDLE,
  EMPTY_POE2_REFERENCE_INDEX,
  type FactCardIndex,
  foldHan,
  ownValue,
  POE2_BASE_RENAME_PAIRS,
  type Poe2ReferenceIndex,
  parseFactCards,
  readOptionalString,
} from "@pob4agents/core";
import { locatePoe2Assets, type Poe2AssetLocations, resolveGameDir } from "@pob4agents/lua-bridge";
import {
  type CookbookRuntimeBundle,
  CookbookRuntimeBundleSchema,
  Poe2ReferenceBundleSchema,
  type Trade2Realm,
} from "@pob4agents/schema";
import { isRecord, normalizeLookupKey } from "../shared/guards.js";
import {
  parseGemsFromWegamePayload,
  parseModsViewSummary,
  parseRuneInstillJson,
  parseWegameCnStatPatchJson,
} from "./catalog_parsers.js";
import {
  buildGemQualityRulesFromLua,
  type GemQualityRuleRecord,
  type GemQualityRulesFilterOptions,
  type ParsedGemLuaEntry,
  type ParsedSkillQualityEntry,
  parseGemsLuaText,
  parseSkillQualityStatsLuaText,
} from "./gem_quality_parser.js";
import {
  type CompanionRecord,
  parseQuestRewardsLuaText,
  parseSpectresLuaText,
  parseUniquesLuaText,
  type QuestRewardRecord,
  type UniqueItemRecord,
} from "./lua_parsers.js";
import {
  buildTabletRelicZhToEnMap,
  RELIC_BASES,
  TABLET_BASES,
  TABLET_UNIQUES,
} from "./tablet_relic_dict.js";

export interface CatalogRuneEntry {
  readonly name: string;
  readonly zhCn: string;
  readonly zhTw: string;
  readonly kind: string;
  readonly isSocketBound: boolean;
  readonly reqLevel: number;
  readonly slots: Readonly<Record<string, readonly string[]>>;
}

export interface CatalogEmotionEntry {
  readonly short: string;
  readonly legacyName: string;
  readonly liveName: string;
  readonly metadataId: string;
  readonly tier: number;
  readonly zhCn: string;
  readonly zhTw: string;
}

export interface CatalogInstillEntry {
  readonly nodeId: number;
  readonly name: string;
  readonly zhCn: string;
  readonly recipe: readonly string[];
  readonly stats: readonly string[];
}

export interface CatalogSpiritSupportEntry {
  readonly name: string;
  readonly skillId: string;
  readonly spiritCost: number;
  readonly zhCn: string;
}

export interface RuneInstillData {
  readonly version: string;
  readonly runes: readonly CatalogRuneEntry[];
  readonly socketBoundNames: ReadonlySet<string>;
  readonly emotions: readonly CatalogEmotionEntry[];
  readonly instills: readonly CatalogInstillEntry[];
  readonly goldRespecPrices: readonly number[];
  readonly spiritSupports: readonly CatalogSpiritSupportEntry[];
}

export interface CatalogGemEntry {
  readonly name: string;
  readonly isSupport: boolean;
  readonly gemId: string;
  readonly skillId: string;
  readonly variantId: string;
  readonly isItemGranted: boolean;
  readonly zhCn: string;
  readonly zhTw: string;
}

export interface ModPoolSummaryEntry {
  readonly modId: string;
  readonly name: string;
  readonly affix: string;
  readonly group: string;
  readonly ilvl: number;
  readonly weight: number;
  readonly text: string;
  readonly itemClassSlug: string;
}

export interface CraftL10nCatalog {
  readonly version: string;
  readonly baseToSlug: Readonly<Record<string, string>>;
  readonly zhToBase: Readonly<Record<string, string>>;
  readonly zhStatTemplates: Readonly<Record<string, string>>;
}

export interface WegameCnStatPatchCatalog {
  readonly version: string;
  readonly maxPlaceholders: number;
  readonly templates: Readonly<Record<string, string>>;
  readonly zhToUnique: Readonly<Record<string, string>>;
  readonly staticEnToCn: Readonly<Record<string, string>>;
  readonly baseEnToCn: Readonly<Record<string, string>>;
  readonly cnLeagues: readonly string[];
}

export interface MissingTranslationEntry {
  readonly kind: "stat" | "base" | "unique" | "gem" | "rune";
  readonly idOrKey: string;
  readonly realm: Trade2Realm;
  readonly fallbackEn: string;
}

export interface GameDataStoreOptions {
  readonly assetsDir?: string | undefined;
  readonly dataDir?: string | undefined;
  readonly engineDir?: string | undefined;
  readonly l10nDir?: string | undefined;
  readonly spectresLuaPath?: string | undefined;
  readonly questRewardsLuaPath?: string | undefined;
  readonly gemsLuaPath?: string | undefined;
  readonly skillsDir?: string | undefined;
}

const SKIPPED_SKILLS_LUA_FILES: ReadonlySet<string> = new Set([
  "skillassets.lua",
  "minion.lua",
  "spectre.lua",
]);

function applyBaseRenameAliases(baseToSlug: Record<string, string>): void {
  for (const [legacy, current] of POE2_BASE_RENAME_PAIRS) {
    const legacySlug = ownValue(baseToSlug, legacy);
    const currentSlug = ownValue(baseToSlug, current);
    if (legacySlug !== undefined && currentSlug === undefined) {
      baseToSlug[current] = legacySlug;
    } else if (currentSlug !== undefined && legacySlug === undefined) {
      baseToSlug[legacy] = currentSlug;
    }
  }
}

function readJsonFileSync(filePath: string): unknown {
  const buf = fs.readFileSync(filePath);
  const text = filePath.endsWith(".gz")
    ? zlib.gunzipSync(buf).toString("utf8")
    : buf.toString("utf8");
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

/**
 * Unified L1 lazy/cached read-only PoE2 game-data store over SSOT `locatePoe2Assets()`.
 */
export class GameDataStore {
  readonly dataDir: string;
  readonly assets: Poe2AssetLocations | null;
  readonly engineDir: string | undefined;
  readonly l10nDir: string | undefined;
  private readonly spectresLuaPath: string | undefined;
  private readonly questRewardsLuaPath: string | undefined;
  private readonly gemsLuaPath: string | undefined;
  private readonly skillsDir: string | undefined;

  private factIndexCache: FactCardIndex | null = null;
  private cookbookCache: CookbookRuntimeBundle | null = null;
  private referenceIndexCache: Poe2ReferenceIndex | null = null;
  private craftL10nCache: CraftL10nCatalog | null = null;
  private enBasesCache: Readonly<Record<string, string>> | null = null;
  private runeInstillCache: RuneInstillData | null = null;
  private wegameCnStatPatchCache: WegameCnStatPatchCatalog | null = null;
  private gemsCache: readonly CatalogGemEntry[] | null = null;
  private modSummaryCache: readonly ModPoolSummaryEntry[] | null = null;
  private companionsCache: readonly CompanionRecord[] | null = null;
  private questRewardsCache: readonly QuestRewardRecord[] | null = null;
  private gemQualitySourceCache: {
    readonly gems: readonly ParsedGemLuaEntry[];
    readonly skills: readonly ParsedSkillQualityEntry[];
  } | null = null;
  private uniquesCache: readonly UniqueItemRecord[] | null = null;

  constructor(options: GameDataStoreOptions = {}) {
    if (options.dataDir !== undefined && options.dataDir.trim().length > 0) {
      this.dataDir = path.resolve(options.dataDir);
      this.assets = null;
    } else {
      const located = locatePoe2Assets({ assetsDir: options.assetsDir });
      this.assets = located;
      this.dataDir = located.dataDir;
    }
    this.engineDir = options.engineDir;
    this.l10nDir = options.l10nDir;
    this.spectresLuaPath = options.spectresLuaPath;
    this.questRewardsLuaPath = options.questRewardsLuaPath;
    this.gemsLuaPath = options.gemsLuaPath;
    this.skillsDir = options.skillsDir;
  }

  getFactCardIndex(): FactCardIndex {
    if (this.factIndexCache !== null) {
      return this.factIndexCache;
    }
    const raw = fs.readFileSync(path.join(this.dataDir, "mechanics_facts.json"), "utf8");
    const cards = parseFactCards(raw);
    this.factIndexCache = buildFactCardIndex(cards);
    return this.factIndexCache;
  }

  getCookbookBundle(): CookbookRuntimeBundle {
    if (this.cookbookCache !== null) {
      return this.cookbookCache;
    }
    const filePath = path.join(this.dataDir, "mechanics_cookbook.json.gz");
    if (!fs.existsSync(filePath)) {
      this.cookbookCache = EMPTY_COOKBOOK_RUNTIME_BUNDLE;
      return this.cookbookCache;
    }
    const raw = readJsonFileSync(filePath);
    this.cookbookCache = CookbookRuntimeBundleSchema.parse(raw);
    return this.cookbookCache;
  }

  getReferenceIndex(): Poe2ReferenceIndex {
    if (this.referenceIndexCache !== null) {
      return this.referenceIndexCache;
    }
    const filePath = path.join(this.dataDir, "poe2db_reference.json.gz");
    if (!fs.existsSync(filePath)) {
      this.referenceIndexCache = EMPTY_POE2_REFERENCE_INDEX;
      return this.referenceIndexCache;
    }
    const raw = readJsonFileSync(filePath);
    const bundle = Poe2ReferenceBundleSchema.parse(raw);
    this.referenceIndexCache = buildPoe2ReferenceIndex(bundle);
    return this.referenceIndexCache;
  }

  getEnBases(): Readonly<Record<string, string>> {
    if (this.enBasesCache !== null) {
      return this.enBasesCache;
    }
    const out: Record<string, string> = {};
    const filePath = path.join(this.dataDir, "poe2_en_bases.json.gz");
    if (fs.existsSync(filePath)) {
      const raw = readJsonFileSync(filePath);
      if (isRecord(raw)) {
        for (const [k, v] of Object.entries(raw)) {
          if (typeof v === "string") {
            out[k] = v;
          }
        }
      }
    }
    // Bidirectional 0.5.5 <-> 1.0 base rename aliases (e.g. Sword Spear <-> Bladed Spear).
    applyBaseRenameAliases(out);
    // #34-B6: Always include all 8 Tablet bases & 7 Relic bases.
    for (const t of TABLET_BASES) {
      out[t.canonicalEn] = t.slug;
    }
    for (const r of RELIC_BASES) {
      out[r.canonicalEn] = r.slug;
    }
    this.enBasesCache = out;
    return out;
  }

  getCraftL10n(): CraftL10nCatalog {
    if (this.craftL10nCache !== null) {
      return this.craftL10nCache;
    }
    const baseToSlug: Record<string, string> = { ...this.getEnBases() };
    const zhToBase: Record<string, string> = {};
    const zhStatTemplates: Record<string, string> = {};
    let version = "1.0.0";

    const filePath = path.join(this.dataDir, "poe2_craft_l10n.json.gz");
    if (fs.existsSync(filePath)) {
      const raw = readJsonFileSync(filePath);
      if (isRecord(raw)) {
        version = readOptionalString(raw, "version") ?? version;
        if (isRecord(raw.base_to_slug)) {
          for (const [k, v] of Object.entries(raw.base_to_slug)) {
            if (typeof v === "string") baseToSlug[k] = v;
          }
        }
        if (isRecord(raw.zh_to_base)) {
          for (const [k, v] of Object.entries(raw.zh_to_base)) {
            if (typeof v === "string") zhToBase[k] = v;
          }
        }
        if (isRecord(raw.zh_stat_templates)) {
          for (const [k, v] of Object.entries(raw.zh_stat_templates)) {
            if (typeof v === "string") zhStatTemplates[k] = v;
          }
        }
      }
    }
    // Also synthesize base rename aliases when base_to_slug comes solely from poe2_craft_l10n.json.gz.
    applyBaseRenameAliases(baseToSlug);
    // #34-B6 overlay: ensure all 8 Tablet bases & 7 Relic bases tri-realm names resolve.
    for (const [zh, en] of Object.entries(buildTabletRelicZhToEnMap())) {
      zhToBase[zh] = en;
      zhToBase[foldHan(zh)] = en;
    }
    this.craftL10nCache = { version, baseToSlug, zhToBase, zhStatTemplates };
    return this.craftL10nCache;
  }

  getRuneInstillData(): RuneInstillData {
    if (this.runeInstillCache !== null) {
      return this.runeInstillCache;
    }
    const filePath = path.join(this.dataDir, "rune_instill_catalog.json.gz");
    this.runeInstillCache = fs.existsSync(filePath)
      ? parseRuneInstillJson(readJsonFileSync(filePath))
      : parseRuneInstillJson({});
    return this.runeInstillCache;
  }

  getWegameCnStatPatch(): WegameCnStatPatchCatalog {
    if (this.wegameCnStatPatchCache !== null) {
      return this.wegameCnStatPatchCache;
    }
    const filePath = path.join(this.dataDir, "wegame_cn_stat_patch.json.gz");
    this.wegameCnStatPatchCache = fs.existsSync(filePath)
      ? parseWegameCnStatPatchJson(readJsonFileSync(filePath))
      : parseWegameCnStatPatchJson({});
    return this.wegameCnStatPatchCache;
  }

  getGems(): readonly CatalogGemEntry[] {
    if (this.gemsCache !== null) {
      return this.gemsCache;
    }
    const filePath = path.join(this.dataDir, "wegame_runes_gems.json.gz");
    this.gemsCache = fs.existsSync(filePath)
      ? parseGemsFromWegamePayload(readJsonFileSync(filePath))
      : [];
    return this.gemsCache;
  }

  getModSummaries(): readonly ModPoolSummaryEntry[] {
    if (this.modSummaryCache !== null) {
      return this.modSummaryCache;
    }
    const filePath = path.join(this.dataDir, "modsview_weights.json.gz");
    this.modSummaryCache = fs.existsSync(filePath)
      ? parseModsViewSummary(readJsonFileSync(filePath))
      : [];
    return this.modSummaryCache;
  }

  getCompanions(): readonly CompanionRecord[] {
    if (this.companionsCache !== null) {
      return this.companionsCache;
    }
    const candidates: string[] = [];
    if (this.spectresLuaPath !== undefined) {
      candidates.push(this.spectresLuaPath);
    }
    if (this.engineDir !== undefined) {
      candidates.push(path.join(resolveGameDir(this.engineDir), "Data", "Spectres.lua"));
    }
    for (const cand of candidates) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        const parsed = parseSpectresLuaText(fs.readFileSync(cand, "utf8"));
        if (parsed.length > 0) {
          this.companionsCache = parsed;
          return parsed;
        }
      }
    }
    this.companionsCache = [];
    return this.companionsCache;
  }

  getQuestRewards(): readonly QuestRewardRecord[] {
    if (this.questRewardsCache !== null) {
      return this.questRewardsCache;
    }
    const candidates: string[] = [];
    if (this.questRewardsLuaPath !== undefined) {
      candidates.push(this.questRewardsLuaPath);
    }
    if (this.engineDir !== undefined) {
      candidates.push(path.join(resolveGameDir(this.engineDir), "Data", "QuestRewards.lua"));
    }
    for (const cand of candidates) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        const parsed = parseQuestRewardsLuaText(fs.readFileSync(cand, "utf8"));
        if (parsed.length > 0) {
          this.questRewardsCache = parsed;
          return parsed;
        }
      }
    }
    this.questRewardsCache = [];
    return this.questRewardsCache;
  }

  private ensureGemQualitySource(): {
    readonly gems: readonly ParsedGemLuaEntry[];
    readonly skills: readonly ParsedSkillQualityEntry[];
  } {
    if (this.gemQualitySourceCache !== null) {
      return this.gemQualitySourceCache;
    }
    let gems: ParsedGemLuaEntry[] = [];
    const skills: ParsedSkillQualityEntry[] = [];

    const gemsCandidates: string[] = [];
    if (this.gemsLuaPath !== undefined) {
      gemsCandidates.push(this.gemsLuaPath);
    }
    if (this.engineDir !== undefined) {
      gemsCandidates.push(path.join(resolveGameDir(this.engineDir), "Data", "Gems.lua"));
    }
    for (const cand of gemsCandidates) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        gems = parseGemsLuaText(fs.readFileSync(cand, "utf8"));
        if (gems.length > 0) {
          break;
        }
      }
    }

    const skillsDirCandidates: string[] = [];
    if (this.skillsDir !== undefined) {
      skillsDirCandidates.push(this.skillsDir);
    }
    if (this.engineDir !== undefined) {
      skillsDirCandidates.push(path.join(resolveGameDir(this.engineDir), "Data", "Skills"));
    }
    const skillsById = new Map<string, ParsedSkillQualityEntry>();
    let hasQualityStats = false;
    for (const dir of skillsDirCandidates) {
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        continue;
      }
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".lua") && !SKIPPED_SKILLS_LUA_FILES.has(f.toLowerCase()))
        .sort();
      for (const f of files) {
        const parsed = parseSkillQualityStatsLuaText(fs.readFileSync(path.join(dir, f), "utf8"));
        for (const entry of parsed) {
          if (entry.qualityStats.length > 0 || entry.altQualityStats.length > 0) {
            hasQualityStats = true;
          }
          const existing = skillsById.get(entry.skillId);
          if (existing === undefined) {
            skillsById.set(entry.skillId, entry);
          } else {
            const needsQ = existing.qualityStats.length === 0 && entry.qualityStats.length > 0;
            const needsAlt =
              existing.altQualityStats.length === 0 && entry.altQualityStats.length > 0;
            if (needsQ || needsAlt) {
              skillsById.set(entry.skillId, {
                ...(needsQ ? entry : existing),
                qualityStats: needsQ ? entry.qualityStats : existing.qualityStats,
                altQualityStats: needsAlt ? entry.altQualityStats : existing.altQualityStats,
                ...(existing.baseTypeName !== undefined && entry.baseTypeName === undefined
                  ? { baseTypeName: existing.baseTypeName }
                  : {}),
                ...(existing.fromItem === true || entry.fromItem === true
                  ? { fromItem: true }
                  : {}),
              });
            }
          }
        }
      }
      if (hasQualityStats) {
        break;
      }
    }
    skills.push(...skillsById.values());

    this.gemQualitySourceCache = { gems, skills };
    return this.gemQualitySourceCache;
  }

  getGemLuaSource(): {
    readonly gems: readonly ParsedGemLuaEntry[];
    readonly skills: readonly ParsedSkillQualityEntry[];
  } {
    return this.ensureGemQualitySource();
  }

  /**
   * Dynamically parse PoB2 runtime `Data/Gems.lua` + `Data/Skills/*.lua` to extract
   * gem `qualityStats` and integer quality breakpoint rules (~159+ rules in 0.5.5, zero 1.0 hardcoding).
   */
  getGemQualityRules(options: GemQualityRulesFilterOptions = {}): readonly GemQualityRuleRecord[] {
    const src = this.ensureGemQualitySource();
    return buildGemQualityRulesFromLua(src.gems, src.skills, options);
  }

  getUniques(): readonly UniqueItemRecord[] {
    if (this.uniquesCache !== null) {
      return this.uniquesCache;
    }
    const out: UniqueItemRecord[] = TABLET_UNIQUES.map((u) => ({
      name: u.canonicalEn,
      baseType: u.canonicalBase,
      itemClass: "Tablet",
      mods: [u.riskNote],
    }));

    if (this.engineDir !== undefined) {
      const uniquesDir = path.join(resolveGameDir(this.engineDir), "Data", "Uniques");
      if (fs.existsSync(uniquesDir) && fs.statSync(uniquesDir).isDirectory()) {
        const files = fs
          .readdirSync(uniquesDir)
          .filter((f) => f.endsWith(".lua"))
          .sort();
        for (const f of files) {
          const itemClass = f.replace(/\.lua$/i, "");
          const parsed = parseUniquesLuaText(
            fs.readFileSync(path.join(uniquesDir, f), "utf8"),
            itemClass,
          );
          out.push(...parsed);
        }
      }
    }
    this.uniquesCache = out;
    return out;
  }

  resolveLocalizedStatWithFallback(
    statId: string,
    realm: Trade2Realm,
    localizedById: ReadonlyMap<string, string>,
    englishById: ReadonlyMap<string, string>,
    missingReport: MissingTranslationEntry[],
  ): string {
    const local = localizedById.get(statId);
    if (local !== undefined && local.trim().length > 0) {
      return local;
    }
    const en = englishById.get(statId) ?? statId;
    if (realm !== "intl") {
      missingReport.push({ kind: "stat", idOrKey: statId, realm, fallbackEn: en });
    }
    return en;
  }

  resolveBaseName(rawName: string): { readonly canonicalEn: string; readonly slug: string } | null {
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const l10n = this.getCraftL10n();
    const directSlug = ownValue(l10n.baseToSlug, trimmed);
    if (directSlug !== undefined) {
      return { canonicalEn: trimmed, slug: directSlug };
    }
    const zhEn = ownValue(l10n.zhToBase, trimmed) ?? ownValue(l10n.zhToBase, foldHan(trimmed));
    if (zhEn !== undefined) {
      return { canonicalEn: zhEn, slug: ownValue(l10n.baseToSlug, zhEn) ?? "" };
    }
    const norm = normalizeLookupKey(trimmed);
    for (const [enName, slug] of Object.entries(l10n.baseToSlug)) {
      if (normalizeLookupKey(enName) === norm) {
        return { canonicalEn: enName, slug };
      }
    }
    return null;
  }
}

const STORE_CACHE = new Map<string, GameDataStore>();

export function getGameDataStore(options: GameDataStoreOptions = {}): GameDataStore {
  const key = JSON.stringify([
    options.assetsDir ?? "",
    options.dataDir ?? "",
    options.engineDir ?? "",
    options.l10nDir ?? "",
    options.spectresLuaPath ?? "",
    options.questRewardsLuaPath ?? "",
    options.gemsLuaPath ?? "",
    options.skillsDir ?? "",
  ]);
  const existing = STORE_CACHE.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const created = new GameDataStore(options);
  STORE_CACHE.set(key, created);
  return created;
}

export function clearGameDataStoreCache(): void {
  STORE_CACHE.clear();
}
