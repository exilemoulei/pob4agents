// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EMPTY_POBTOOLS_ZH_PACK, foldHanLite, type PobToolsZhPack } from "../common/pobtools_zh.js";
import {
  type CraftL10nDoc,
  CraftL10nDocSchema,
  type DataManifestDoc,
  DataManifestDocSchema,
  type EnBasesDoc,
  EnBasesDocSchema,
  type ModsviewWeightsDoc,
  type Pob2LiquidEmotion,
  type Pob2MiscData,
  type Pob2TreeSummary,
  type QuestSpectreCatalogDoc,
  QuestSpectreCatalogDocSchema,
  type RuneInstillCatalogDoc,
  RuneInstillCatalogDocSchema,
  type Trade2StatI18nDoc,
  type WegameCnStatPatchDoc,
  type WegameRunesGemsDoc,
  WegameRunesGemsDocSchema,
} from "../common/schemas.js";
import { buildZhToBaseOverlay, TRI_REALM_TABLET_RELIC_DICT } from "../common/tablet_relic_dict.js";
import { TOTAL_BUNDLE_BUDGET_BYTES } from "../guards.js";
import type { SpiritSupportRecord } from "../lua/parsers_extended.js";
import {
  type Pob2BaseItem,
  type Pob2Gem,
  type Pob2QuestReward,
  type Pob2Rune,
  type Pob2Spectre,
  type Pob2UniqueItem,
  parseWithSchema,
  type TriRealmTabletRelicDict,
} from "../schemas.js";
import { lookupStaticCnName } from "../trade2/cn_items_alignment.js";
import { buildWegameCnStatPatchDoc, type Trade2CnOverlay } from "../trade2/cn_overlay.js";
import {
  collectCatalogCoveredStaticCn,
  loadTraditionalHanCharSet,
} from "../trade2/cn_patch_compact.js";
import { syncAssetsManifestForDataDir } from "./assets_manifest.js";
import { canonicalizeJson, deterministicGzip, writeGzipAtomic } from "./gzip_io.js";

export { canonicalizeJson, deterministicGzip, writeGzipAtomic };

export const DEFAULT_SSOT_DATA_REL_DIR = path.join("assets", "data");

/** The deprecated Python oracle is frozen: nothing regenerates into it. */
const FROZEN_ORACLE_DIR = "/deprecated/oracle";

/** `<workspace>/assets/data`, the workspace being the nearest directory with `pnpm-workspace.yaml`. */
export function resolveDefaultSsotDataDir(workspaceRoot?: string): string {
  if (workspaceRoot !== undefined) {
    return path.join(path.resolve(workspaceRoot), DEFAULT_SSOT_DATA_REL_DIR);
  }
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (fs.existsSync(path.join(cursor, "pnpm-workspace.yaml"))) {
      return path.join(cursor, DEFAULT_SSOT_DATA_REL_DIR);
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      throw new Error("No pnpm-workspace.yaml above the data pipeline; pass --out-dir instead.");
    }
    cursor = parent;
  }
}

export function assertSafeOutDir(outDir: string): void {
  const normalized = path.resolve(outDir).replaceAll("\\", "/").toLowerCase();
  if (normalized.endsWith(FROZEN_ORACLE_DIR) || normalized.includes(`${FROZEN_ORACLE_DIR}/`)) {
    throw new Error(
      `Refusing to write data-pipeline outputs into the frozen deprecated oracle '${outDir}'. Target 'assets/data' or pass an explicit --out-dir instead.`,
    );
  }
}

export interface SsotCompileInput {
  readonly patch: string;
  readonly generatedAt: string;
  readonly bases: readonly Pob2BaseItem[];
  readonly uniques?: readonly Pob2UniqueItem[];
  readonly runes: readonly Pob2Rune[];
  readonly gems: readonly Pob2Gem[];
  readonly emotions: readonly Pob2LiquidEmotion[];
  readonly excludedJewelEmotions: readonly string[];
  readonly spiritSupports: readonly SpiritSupportRecord[];
  readonly misc: Pob2MiscData | null;
  readonly tree: Pob2TreeSummary | null;
  readonly questRewards: readonly Pob2QuestReward[];
  readonly spectres: readonly Pob2Spectre[];
  readonly zhPack?: PobToolsZhPack;
  readonly tabletRelicDict?: TriRealmTabletRelicDict;
  readonly modsviewDoc?: ModsviewWeightsDoc | null;
  readonly trade2StatI18n?: Trade2StatI18nDoc | null;
  readonly trade2CnOverlay?: Trade2CnOverlay | null;
}

export interface CompiledSsotArtifacts {
  readonly enBases: EnBasesDoc;
  readonly craftL10n: CraftL10nDoc;
  readonly runeInstillCatalog: RuneInstillCatalogDoc;
  readonly wegameRunesGems: WegameRunesGemsDoc;
  readonly wegameCnStatPatch: WegameCnStatPatchDoc | null;
  readonly modsviewWeights: ModsviewWeightsDoc | null;
  readonly trade2StatI18n: Trade2StatI18nDoc | null;
  readonly questSpectreCatalog: QuestSpectreCatalogDoc;
}

function replaceBraceSlotsLinear(text: string): string {
  if (!text.includes("{")) {
    return text;
  }
  let out = "";
  let last = 0;
  let nextClose = -1;
  let i = 0;
  while (i < text.length) {
    if (text.charCodeAt(i) === 123) {
      let j = i + 1;
      const numStart = j;
      while (j < text.length && text.charCodeAt(j) >= 48 && text.charCodeAt(j) <= 57) {
        j += 1;
      }
      if (j > numStart && j < text.length) {
        const sep = text.charCodeAt(j);
        let close = -1;
        if (sep === 125) {
          close = j;
        } else if (sep === 58) {
          if (nextClose !== -2 && nextClose <= j) {
            const found = text.indexOf("}", j + 1);
            nextClose = found === -1 ? -2 : found;
          }
          if (nextClose > j) {
            close = nextClose;
          }
        }
        if (close > i) {
          out += `${text.slice(last, i)}#`;
          i = close + 1;
          last = i;
          continue;
        }
      }
    }
    i += 1;
  }
  return last === 0 ? text : out + text.slice(last);
}

function normalizeCraftTemplateKey(text: string): string {
  return replaceBraceSlotsLinear(text)
    .replace(/\(\d+(?:\.\d+)?-\d+(?:\.\d+)?\)/g, "#")
    .replace(/\b\d+(?:\.\d+)?\b/g, "#")
    .replace(/[+-]#/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function collectModsviewTemplateKeys(
  modsview: ModsviewWeightsDoc | null | undefined,
): Set<string> | null {
  if (modsview === null || modsview === undefined) {
    return null;
  }
  const keys = new Set<string>();
  for (const cls of Object.values(modsview.classes)) {
    for (const pool of Object.values(cls.pools)) {
      for (const mod of pool) {
        const rawText = Reflect.get(mod, "stat_text");
        if (typeof rawText === "string" && rawText.trim().length > 0) {
          for (const line of rawText.split(/\r?\n/)) {
            const norm = normalizeCraftTemplateKey(line);
            if (norm.length > 0) {
              keys.add(norm);
            }
          }
        }
      }
    }
  }
  return keys.size > 0 ? keys : null;
}

function isCraftStatTemplate(en: string, modsviewKeys: ReadonlySet<string> | null): boolean {
  if (en.length === 0 || en.length > 160 || en.includes("\n")) {
    return false;
  }
  if (modsviewKeys !== null) {
    return modsviewKeys.has(normalizeCraftTemplateKey(en));
  }
  return en.includes("#") || /\{\d+/.test(en);
}

function buildEnBasesAndCraftL10n(
  input: SsotCompileInput,
  zh: PobToolsZhPack,
  dict: TriRealmTabletRelicDict,
): { readonly enBases: EnBasesDoc; readonly craftL10n: CraftL10nDoc } {
  const enBases: Record<string, string> = {};
  const zhToBase: Record<string, string> = { ...buildZhToBaseOverlay() };

  for (const tb of dict.tabletBases) {
    enBases[tb.canonicalEn] = tb.slug;
  }
  for (const rb of dict.relicBases) {
    enBases[rb.canonicalEn] = rb.slug;
  }
  const itemsCn = input.trade2CnOverlay?.itemsCn;
  for (const base of input.bases) {
    enBases[base.name] = base.baseSlug;
    const cnName = zh.cnItems[base.name]?.trim();
    const tradeCnName = itemsCn?.baseEnToCn.get(base.name)?.trim();
    const twName = zh.twItems[base.name]?.trim();
    if (twName !== undefined && twName.length > 0) {
      zhToBase[twName] = base.name;
    }
    if (cnName !== undefined && cnName.length > 0) {
      zhToBase[cnName] = base.name;
    }
    if (tradeCnName !== undefined && tradeCnName.length > 0) {
      zhToBase[tradeCnName] = base.name;
    }
  }

  const modsviewKeys = collectModsviewTemplateKeys(input.modsviewDoc);
  const zhStatTemplates: Record<string, string> = {};
  for (const [en, cnText] of Object.entries(zh.cnStats)) {
    if (isCraftStatTemplate(en, modsviewKeys)) {
      zhStatTemplates[cnText] = en;
    }
  }
  for (const [en, twText] of Object.entries(zh.twStats)) {
    if (isCraftStatTemplate(en, modsviewKeys)) {
      zhStatTemplates[twText] = en;
    }
  }

  const validatedEnBases = parseWithSchema(EnBasesDocSchema, enBases, "poe2_en_bases.json");
  const craftL10n = parseWithSchema(
    CraftL10nDocSchema,
    {
      version: input.patch,
      source: "PathOfBuilding-PoE2 Data/Bases/*.lua + PobTools-zh + TriRealmTabletRelicDict",
      base_to_slug: { ...validatedEnBases },
      zh_to_base: zhToBase,
      zh_stat_templates: zhStatTemplates,
    },
    "poe2_craft_l10n.json",
  );
  return { enBases: validatedEnBases, craftL10n };
}

function buildRuneInstillCatalog(
  input: SsotCompileInput,
  zh: PobToolsZhPack,
): RuneInstillCatalogDoc {
  const staticCn = input.trade2CnOverlay?.staticCn;
  const instillsCn = input.trade2CnOverlay?.instillsCn;
  const runeCatalogEntries = input.runes.map((rune) => {
    const slotsOut: Record<
      string,
      {
        kind: string;
        req_level: number;
        is_socket_bound: boolean;
        stats: string[];
        bonded: string[];
      }
    > = {};
    const allSlotKeys = [
      ...new Set([...Object.keys(rune.slots), ...Object.keys(rune.bondedSlots ?? {})]),
    ].sort();
    for (const skey of allSlotKeys) {
      slotsOut[skey] = {
        kind: rune.kind,
        req_level: rune.reqLevel,
        is_socket_bound: rune.isSocketBound,
        stats: [...(rune.slots[skey] ?? [])],
        bonded: [...(rune.bondedSlots?.[skey] ?? [])],
      };
    }
    const officialCn = staticCn !== undefined ? lookupStaticCnName(staticCn, rune.name) : undefined;
    return {
      name: rune.name,
      zh_cn: officialCn ?? zh.cnItems[rune.name] ?? "",
      zh_tw: zh.twItems[rune.name] ?? "",
      kind: rune.kind,
      is_socket_bound: rune.isSocketBound,
      req_level: rune.reqLevel,
      slots: slotsOut,
    };
  });

  const emotionEntries = input.emotions.map((em) => ({
    short: em.short,
    legacy_name: em.legacyName,
    live_name: em.liveName,
    metadata_id: em.id,
    tier_level: em.tierLevel,
    zh_cn:
      (staticCn !== undefined
        ? (lookupStaticCnName(staticCn, em.liveName) ?? lookupStaticCnName(staticCn, em.legacyName))
        : undefined) ??
      zh.cnItems[em.liveName] ??
      zh.cnItems[em.legacyName] ??
      "",
    zh_tw: zh.twItems[em.liveName] ?? zh.twItems[em.legacyName] ?? "",
  }));

  const instillEntries = (input.tree?.instills ?? []).map((ins) => {
    const recipe: [string, string, string] = [ins.recipe[0], ins.recipe[1], ins.recipe[2]];
    return {
      node_id: ins.nodeId,
      name: ins.name,
      zh_cn: instillsCn?.nodeIdToCn.get(ins.nodeId) ?? zh.cnPassives[ins.name] ?? "",
      recipe,
      stats: [...ins.stats],
    };
  });

  const spiritSupportEntries = input.spiritSupports.map((sp) => ({
    name: sp.name,
    skill_id: sp.skillId,
    spirit_cost: sp.spiritCost,
    zh_cn: zh.cnGems[sp.name] ?? "",
    downgrade_to: sp.downgradeTo,
  }));

  return parseWithSchema(
    RuneInstillCatalogDocSchema,
    {
      version: input.patch,
      source:
        "PathOfBuilding-PoE2 (MIT) ModRunes.lua, LiquidEmotions.lua, TreeData/tree.json, Misc.lua, Skills/*.lua",
      runes: runeCatalogEntries,
      emotions: emotionEntries,
      excluded_jewel_emotions: [...input.excludedJewelEmotions],
      instills: instillEntries,
      gold_respec_prices: [...(input.misc?.goldRespecPrices ?? [])],
      spirit_supports: spiritSupportEntries,
    },
    "rune_instill_catalog.json",
  );
}

function buildWegameAndQuestCatalogs(
  input: SsotCompileInput,
  zh: PobToolsZhPack,
  validatedEnBases: EnBasesDoc,
): {
  readonly wegameRunesGems: WegameRunesGemsDoc;
  readonly questSpectreCatalog: QuestSpectreCatalogDoc;
} {
  const sortedBases = Object.keys(validatedEnBases).sort();
  const staticCn = input.trade2CnOverlay?.staticCn;
  const wegameRunes: Array<[string, string, string]> = input.runes.map((r) => [
    r.name,
    (staticCn !== undefined ? lookupStaticCnName(staticCn, r.name) : undefined) ??
      zh.cnItems[r.name] ??
      "",
    foldHanLite(zh.twItems[r.name] ?? ""),
  ]);
  const wegameGems: Array<[string, number, string, string, string, number, string, string]> =
    input.gems.map((g) => [
      g.name,
      g.isSupport ? 1 : 0,
      g.gameId,
      g.grantedEffectId,
      g.variantId,
      g.isItemGranted === true ? 1 : 0,
      zh.cnGems[g.name] ?? "",
      foldHanLite(zh.twGems[g.name] ?? ""),
    ]);

  const wegameRunesGems = parseWithSchema(
    WegameRunesGemsDocSchema,
    {
      version: input.patch,
      source: "PathOfBuilding-PoE2 (MIT) Data/Bases/*.lua, ModRunes.lua, Gems.lua; PobTools-zh",
      bases: sortedBases,
      runes: wegameRunes,
      gems: wegameGems,
    },
    "wegame_runes_gems.json",
  );

  const questSpectreCatalog = parseWithSchema(
    QuestSpectreCatalogDocSchema,
    {
      schema_version: 1,
      patch: input.patch,
      tree_version: input.tree?.treeVersion ?? "1_0",
      generated_at: input.generatedAt,
      classes: input.tree?.classes ?? [],
      jewel_slots: input.tree?.jewelSlots ?? [],
      quest_rewards: input.questRewards.map((q) => ({
        id: q.id,
        act: q.act,
        ...(q.description !== undefined ? { description: q.description } : {}),
        area: q.area,
        ...(q.info !== undefined ? { info: q.info } : {}),
        reward_type: q.rewardType,
        ...(q.stat !== undefined ? { stat: q.stat } : {}),
        ...(q.questPoints !== undefined ? { quest_points: q.questPoints } : {}),
        ...(q.options !== undefined ? { options: [...q.options] } : {}),
        ...(q.areaLevel !== undefined ? { area_level: q.areaLevel } : {}),
        ...(q.useConfig !== undefined ? { use_config: q.useConfig } : {}),
        is_permanent: q.isPermanent,
      })),
      spectres: input.spectres.map((s) => ({
        id: s.id,
        name: s.name,
        spirit_cost: s.spiritCost,
        ...(s.companionCost !== undefined ? { companion_cost: s.companionCost } : {}),
        ...(s.monsterCategory !== undefined ? { monster_category: s.monsterCategory } : {}),
        areas: [...s.areas],
        skills: [...s.skills],
        tameable: s.tameable,
        bindable: s.bindable,
      })),
    },
    "quest_spectre_catalog.json",
  );

  return { wegameRunesGems, questSpectreCatalog };
}

export function compileSsotArtifacts(input: SsotCompileInput): CompiledSsotArtifacts {
  const zh = input.zhPack ?? EMPTY_POBTOOLS_ZH_PACK;
  const dict = input.tabletRelicDict ?? TRI_REALM_TABLET_RELIC_DICT;
  const { enBases, craftL10n } = buildEnBasesAndCraftL10n(input, zh, dict);
  const runeInstillCatalog = buildRuneInstillCatalog(input, zh);
  const { wegameRunesGems, questSpectreCatalog } = buildWegameAndQuestCatalogs(input, zh, enBases);

  const overlay = input.trade2CnOverlay ?? null;
  const wegameCnStatPatch =
    overlay !== null
      ? buildWegameCnStatPatchDoc(
          input.patch,
          overlay,
          zh,
          input.uniques ?? [],
          new Set(Object.keys(craftL10n.zh_stat_templates)),
          {
            craftZhToBase: craftL10n.zh_to_base,
            coveredStaticEnToCn: collectCatalogCoveredStaticCn(runeInstillCatalog),
            tradChars: loadTraditionalHanCharSet(resolveDefaultSsotDataDir()),
          },
        )
      : null;

  return {
    enBases,
    craftL10n,
    runeInstillCatalog,
    wegameRunesGems,
    wegameCnStatPatch,
    modsviewWeights: input.modsviewDoc ?? null,
    trade2StatI18n: input.trade2StatI18n ?? null,
    questSpectreCatalog,
  };
}

export interface CrossAssetInvariantReport {
  readonly ok: boolean;
  readonly violations: readonly string[];
}

export function verifyCrossAssetInvariants(
  artifacts: CompiledSsotArtifacts,
  requireFullGoldTable = false,
): CrossAssetInvariantReport {
  const violations: string[] = [];

  const enKeys = new Set(Object.keys(artifacts.enBases));
  const l10nKeys = new Set(Object.keys(artifacts.craftL10n.base_to_slug));
  const wegameKeys = new Set(artifacts.wegameRunesGems.bases);

  for (const k of enKeys) {
    if (!l10nKeys.has(k)) {
      violations.push(
        `Base '${k}' present in poe2_en_bases but missing from poe2_craft_l10n.base_to_slug`,
      );
    }
    if (!wegameKeys.has(k)) {
      violations.push(
        `Base '${k}' present in poe2_en_bases but missing from wegame_runes_gems.bases`,
      );
    }
  }
  for (const k of l10nKeys) {
    if (!enKeys.has(k)) {
      violations.push(
        `Base '${k}' present in poe2_craft_l10n.base_to_slug but missing from poe2_en_bases`,
      );
    }
  }
  for (const k of wegameKeys) {
    if (!enKeys.has(k)) {
      violations.push(
        `Base '${k}' present in wegame_runes_gems.bases but missing from poe2_en_bases`,
      );
    }
  }

  for (const runeTuple of artifacts.wegameRunesGems.runes) {
    if (runeTuple.length !== 3) {
      violations.push(`tupleArities["runes"] expected 3, got ${runeTuple.length}`);
      break;
    }
  }
  for (const gemTuple of artifacts.wegameRunesGems.gems) {
    if (gemTuple.length !== 8) {
      violations.push(`tupleArities["gems"] expected 8, got ${gemTuple.length}`);
      break;
    }
  }
  for (const ins of artifacts.runeInstillCatalog.instills) {
    if (ins.recipe.length !== 3) {
      violations.push(`tupleArities["instills.recipe"] expected 3, got ${ins.recipe.length}`);
      break;
    }
  }
  if (
    requireFullGoldTable &&
    artifacts.runeInstillCatalog.gold_respec_prices.length > 0 &&
    artifacts.runeInstillCatalog.gold_respec_prices.length !== 100
  ) {
    violations.push(
      `gold_respec_prices expected 100 levels, got ${artifacts.runeInstillCatalog.gold_respec_prices.length}`,
    );
  }

  return { ok: violations.length === 0, violations };
}

export interface EmitSsotResult {
  readonly manifest: DataManifestDoc;
  readonly writtenFiles: readonly string[];
}

export function emitSsotBundle(
  outDir: string,
  artifacts: CompiledSsotArtifacts,
  patch: string,
  treeVersion: string,
  generatedAt: string,
  budgetBytes = TOTAL_BUNDLE_BUDGET_BYTES,
): EmitSsotResult {
  assertSafeOutDir(outDir);
  const absOut = path.resolve(outDir);

  const candidates: Array<{ readonly fileName: string; readonly payload: unknown }> = [
    { fileName: "poe2_en_bases.json.gz", payload: artifacts.enBases },
    { fileName: "poe2_craft_l10n.json.gz", payload: artifacts.craftL10n },
    { fileName: "rune_instill_catalog.json.gz", payload: artifacts.runeInstillCatalog },
    { fileName: "wegame_runes_gems.json.gz", payload: artifacts.wegameRunesGems },
    { fileName: "quest_spectre_catalog.json.gz", payload: artifacts.questSpectreCatalog },
  ];
  if (artifacts.wegameCnStatPatch !== null) {
    candidates.push({
      fileName: "wegame_cn_stat_patch.json.gz",
      payload: artifacts.wegameCnStatPatch,
    });
  }
  if (artifacts.modsviewWeights !== null) {
    candidates.push({ fileName: "modsview_weights.json.gz", payload: artifacts.modsviewWeights });
  }
  if (artifacts.trade2StatI18n !== null) {
    candidates.push({ fileName: "trade2_stat_i18n.json.gz", payload: artifacts.trade2StatI18n });
  }

  // Stage in memory first to verify <= 2.00 MiB total bundle budget BEFORE touching disk (Fail-Closed!)
  const staged = candidates.map((c) => ({
    fileName: c.fileName,
    payload: c.payload,
    ...deterministicGzip(c.payload),
  }));

  const totalDiskBytes = staged.reduce((acc, item) => acc + item.gzBuffer.byteLength, 0);
  if (totalDiskBytes > budgetBytes) {
    throw new Error(
      `BLOCK_FATAL: Total SSOT bundle size ${totalDiskBytes} bytes exceeds hard budget ${budgetBytes} bytes (2.00 MiB).`,
    );
  }

  fs.mkdirSync(absOut, { recursive: true });
  const filesMap: Record<
    string,
    { sha256: string; disk_bytes: number; uncompressed_bytes: number }
  > = {};
  const writtenFiles: string[] = [];

  for (const item of staged) {
    const destPath = path.join(absOut, item.fileName);
    const meta = writeGzipAtomic(destPath, item.payload);
    filesMap[item.fileName] = {
      sha256: meta.sha256,
      disk_bytes: meta.diskBytes,
      uncompressed_bytes: meta.uncompressedBytes,
    };
    writtenFiles.push(destPath);
  }

  const manifest = parseWithSchema(
    DataManifestDocSchema,
    {
      schema_version: 1,
      patch,
      tree_version: treeVersion,
      generated_at: generatedAt,
      total_disk_bytes: totalDiskBytes,
      budget_bytes: budgetBytes,
      within_budget: totalDiskBytes <= budgetBytes,
      files: filesMap,
    },
    "data_manifest.json",
  );

  const manifestPath = path.join(absOut, "data_manifest.json");
  const tmpManifest = `${manifestPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpManifest, `${JSON.stringify(canonicalizeJson(manifest), null, 2)}\n`, "utf8");
  fs.renameSync(tmpManifest, manifestPath);
  writtenFiles.push(manifestPath);

  const syncedAssetsManifest = syncAssetsManifestForDataDir(absOut);
  if (syncedAssetsManifest !== null) {
    writtenFiles.push(syncedAssetsManifest.manifestPath);
  }

  return { manifest, writtenFiles };
}
