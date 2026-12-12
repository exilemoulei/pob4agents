// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import {
  EMPTY_POBTOOLS_ZH_PACK,
  loadPobToolsZhDir,
  type PobToolsZhPack,
} from "../common/pobtools_zh.js";
import {
  type CraftL10nDoc,
  CraftL10nDocSchema,
  type RuneInstillCatalogDoc,
  RuneInstillCatalogDocSchema,
  type WegameCnStatPatchDoc,
  WegameCnStatPatchDocSchema,
  type WegameRunesGemsDoc,
  WegameRunesGemsDocSchema,
} from "../common/schemas.js";
import { parseJsonSafely, TOTAL_BUNDLE_BUDGET_BYTES } from "../guards.js";
import { parseWithSchema } from "../schemas.js";
import {
  alignTrade2InstillsCnNames,
  alignTrade2ItemsCnNames,
  alignTrade2StaticCnNames,
  type InstillsCnAlignmentResult,
  type ItemsCnAlignmentResult,
  lookupStaticCnName,
  type StaticCnAlignmentResult,
} from "../trade2/cn_items_alignment.js";
import {
  type ApplyCnTrade2RefreshOptions,
  type CnTrade2RefreshReport,
  writeCnTrade2MetaFixtures,
} from "../trade2/cn_refresh_io.js";
import {
  buildTrade2CnStatPatch,
  countHashChars,
  type Trade2CnStatPatchResult,
} from "../trade2/cn_stat_patch.js";
import type { Trade2ItemsDoc, Trade2LeaguesDoc } from "../types.js";
import { syncAssetsManifestForDataDir } from "./assets_manifest.js";
import { assertSafeOutDir, deterministicGzip, writeGzipAtomic } from "./emit_ssot.js";

const CJK_CHAR_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

function readGzJsonFile(filePath: string): unknown {
  const text = gunzipSync(fs.readFileSync(filePath)).toString("utf8");
  return parseJsonSafely(text, filePath);
}

function buildCompactNumericSkeleton(text: string): {
  readonly skeleton: string;
  readonly hasDigits: boolean;
} {
  let out = "";
  let hasDigits = false;
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === " " || ch === "\t" || ch === "\u00a0" || ch === "\u3000" || ch === "+") {
      i += 1;
      continue;
    }
    const code = text.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      hasDigits = true;
      i += 1;
      while (i < text.length) {
        const c2 = text.charCodeAt(i);
        if ((c2 >= 48 && c2 <= 57) || c2 === 46) i += 1;
        else break;
      }
      out += "#";
      continue;
    }
    out += ch.toLowerCase();
    i += 1;
  }
  return { skeleton: out, hasDigits };
}

function pushAnchor(map: Map<string, Set<string>>, en: string, zh: string): void {
  const cleanEn = en.trim();
  const cleanZh = zh.trim();
  if (cleanEn.length === 0 || cleanZh.length === 0 || !CJK_CHAR_RE.test(cleanZh)) {
    return;
  }
  const set = map.get(cleanEn) ?? new Set<string>();
  set.add(cleanZh);
  map.set(cleanEn, set);
}

function anchorMapToRecord(
  map: ReadonlyMap<string, ReadonlySet<string>>,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const key of [...map.keys()].sort()) {
    const vals = map.get(key);
    if (vals !== undefined && vals.size > 0) {
      out[key] = [...vals].sort();
    }
  }
  return out;
}

function extractPoe2LeagueIds(doc: Trade2LeaguesDoc): string[] {
  const ids: string[] = [];
  for (const row of doc.result) {
    if (row.realm === undefined || row.realm === "poe2") {
      const clean = row.id.trim();
      if (clean.length > 0 && !ids.includes(clean)) {
        ids.push(clean);
      }
    }
  }
  return ids;
}

function collectNonGemBaseSet(itemsDoc: Trade2ItemsDoc): Set<string> {
  const out = new Set<string>();
  for (const grp of itemsDoc.result) {
    if (grp.id === "gem") continue;
    for (const entry of grp.entries) {
      if (entry.flags?.unique !== true && entry.type.trim().length > 0) {
        out.add(entry.type.trim());
      }
    }
  }
  return out;
}

function loadTraditionalHanCharSet(absDataDir: string): ReadonlySet<string> {
  const hanPath = path.join(absDataDir, "han_fold.json");
  if (!fs.existsSync(hanPath) || !fs.statSync(hanPath).isFile()) {
    return new Set();
  }
  const raw = parseJsonSafely(fs.readFileSync(hanPath, "utf8"), hanPath);
  if (typeof raw !== "object" || raw === null || !("entries" in raw)) {
    return new Set();
  }
  const entries = Reflect.get(raw, "entries");
  if (typeof entries !== "object" || entries === null || Array.isArray(entries)) {
    return new Set();
  }
  return new Set(Object.keys(entries));
}

function hasTraditionalHanChar(text: string, tradChars: ReadonlySet<string>): boolean {
  for (const ch of text) {
    if (tradChars.has(ch)) return true;
  }
  return false;
}

function buildMinimalCnBaseOverlay(
  alignedBases: ReadonlyMap<string, string>,
  nonGemIntlBases: ReadonlySet<string>,
  staticEnToCn: ReadonlyMap<string, string>,
  craftZhToBase: Readonly<Record<string, string>>,
  tradChars: ReadonlySet<string>,
): Map<string, string> {
  const candsByEn = new Map<string, string[]>();
  for (const [zh, en] of Object.entries(craftZhToBase)) {
    const list = candsByEn.get(en);
    if (list === undefined) candsByEn.set(en, [zh]);
    else if (!list.includes(zh)) list.push(zh);
  }
  const out = new Map<string, string>();
  for (const [en, cn] of alignedBases) {
    if (!nonGemIntlBases.has(en) || staticEnToCn.has(en)) continue;
    const list = candsByEn.get(en) ?? [];
    let resolvedOffline: string | undefined;
    if (list.length === 1 && list[0] !== undefined && !hasTraditionalHanChar(list[0], tradChars)) {
      resolvedOffline = list[0];
    } else if (list.length === 2 && list[0] !== undefined && list[1] !== undefined) {
      const aTrad = hasTraditionalHanChar(list[0], tradChars);
      const bTrad = hasTraditionalHanChar(list[1], tradChars);
      if (aTrad && !bTrad) resolvedOffline = list[1];
      else if (bTrad && !aTrad) resolvedOffline = list[0];
    }
    if (resolvedOffline !== cn) {
      out.set(en, cn);
    }
  }
  return out;
}

function computeTotalDataDirBytes(
  absDataDir: string,
  stagedSizes: ReadonlyMap<string, number>,
): number {
  let total = 0;
  const seen = new Set<string>();
  for (const entry of fs.readdirSync(absDataDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    seen.add(entry.name);
    total += stagedSizes.get(entry.name) ?? fs.statSync(path.join(absDataDir, entry.name)).size;
  }
  for (const [name, bytes] of stagedSizes) {
    if (!seen.has(name)) total += bytes;
  }
  return total;
}

function buildBaselineAnchors(
  curCraft: CraftL10nDoc,
  curPatch: WegameCnStatPatchDoc,
  curWegameRg: WegameRunesGemsDoc,
  zhPack: PobToolsZhPack,
): {
  readonly knownCnBases: Record<string, string[]>;
  readonly knownCnUniques: Record<string, string[]>;
} {
  const baseMap = new Map<string, Set<string>>();
  for (const [zh, en] of Object.entries(curCraft.zh_to_base)) pushAnchor(baseMap, en, zh);
  for (const [en, cn] of Object.entries(curPatch.base_en_to_cn ?? {})) pushAnchor(baseMap, en, cn);
  for (const [en, cn] of Object.entries(curPatch.static_en_to_cn ?? {})) {
    pushAnchor(baseMap, en, cn);
  }
  for (const [en, cn] of Object.entries(zhPack.cnItems)) pushAnchor(baseMap, en, cn);
  for (const [en, cn] of Object.entries(zhPack.cnGems)) pushAnchor(baseMap, en, cn);
  for (const row of curWegameRg.gems) {
    if (row[6].length > 0) pushAnchor(baseMap, row[0], row[6]);
  }
  for (const row of curWegameRg.runes) {
    if (row[1].length > 0) pushAnchor(baseMap, row[0], row[1]);
  }

  const uniqueMap = new Map<string, Set<string>>();
  for (const [zh, en] of Object.entries(curPatch.zh_to_unique)) pushAnchor(uniqueMap, en, zh);
  for (const [en, cn] of Object.entries(zhPack.cnUniques ?? {})) pushAnchor(uniqueMap, en, cn);

  return {
    knownCnBases: anchorMapToRecord(baseMap),
    knownCnUniques: anchorMapToRecord(uniqueMap),
  };
}

interface MergedTemplatesOutcome {
  readonly sortedEntries: ReadonlyArray<readonly [string, string]>;
  readonly multilineCount: number;
  readonly addedTemplatesVsBaseline: number;
  readonly preservedLegacyTemplates: number;
}

function mergeTemplatesNonRegressively(
  liveTemplates: Readonly<Record<string, string>>,
  baselineTemplates: Readonly<Record<string, string>>,
  excludeCraftKeys: ReadonlySet<string>,
): MergedTemplatesOutcome {
  const liveMap = new Map<string, string>(Object.entries(liveTemplates));
  const paramSkeletons = new Set<string>();
  for (const cnKey of liveMap.keys()) {
    if (countHashChars(cnKey) === 1) {
      paramSkeletons.add(buildCompactNumericSkeleton(cnKey).skeleton);
    }
  }

  const merged = new Map<string, string>(liveMap);
  let preservedLegacyTemplates = 0;
  for (const [cnKey, enVal] of Object.entries(baselineTemplates)) {
    if (merged.has(cnKey) || excludeCraftKeys.has(cnKey)) continue;
    const cnH = countHashChars(cnKey);
    const enH = countHashChars(enVal);
    if (cnH > 1 || enH > 1 || cnH !== enH) continue;
    if (cnH === 0) {
      const sk = buildCompactNumericSkeleton(cnKey);
      if (sk.hasDigits && paramSkeletons.has(sk.skeleton)) continue;
    } else {
      paramSkeletons.add(buildCompactNumericSkeleton(cnKey).skeleton);
    }
    merged.set(cnKey, enVal);
    preservedLegacyTemplates += 1;
  }

  const addedTemplatesVsBaseline = [...liveMap.keys()].filter(
    (k) => !Object.hasOwn(baselineTemplates, k),
  ).length;
  const sortedEntries: Array<readonly [string, string]> = [];
  let multilineCount = 0;
  for (const key of [...merged.keys()].sort()) {
    const val = merged.get(key);
    if (val === undefined) continue;
    sortedEntries.push([key, val]);
    if (key.includes("\n")) multilineCount += 1;
  }
  return { sortedEntries, multilineCount, addedTemplatesVsBaseline, preservedLegacyTemplates };
}

interface CatalogUpdateOutcome {
  readonly nextCatalog: RuneInstillCatalogDoc;
  readonly nextWegameRg: WegameRunesGemsDoc;
  readonly runesBefore: number;
  readonly runesAfter: number;
  readonly instillsBefore: number;
  readonly instillsAfter: number;
}

function buildUpdatedCatalogAndRunes(
  patch: string,
  curCatalog: RuneInstillCatalogDoc,
  curWegameRg: WegameRunesGemsDoc,
  staticCn: StaticCnAlignmentResult,
  instillsCn: InstillsCnAlignmentResult,
): CatalogUpdateOutcome {
  let runesBefore = 0;
  let runesAfter = 0;
  const nextCatalogRunes = curCatalog.runes.map((r) => {
    if (r.zh_cn.trim().length > 0) runesBefore += 1;
    const resolved = lookupStaticCnName(staticCn, r.name) ?? r.zh_cn;
    if (resolved.trim().length > 0) runesAfter += 1;
    return { ...r, zh_cn: resolved };
  });
  const nextCatalogEmotions = curCatalog.emotions.map((em) => ({
    ...em,
    zh_cn:
      lookupStaticCnName(staticCn, em.live_name) ??
      lookupStaticCnName(staticCn, em.legacy_name) ??
      em.zh_cn,
  }));
  let instillsBefore = 0;
  let instillsAfter = 0;
  const nextCatalogInstills = curCatalog.instills.map((ins) => {
    if (ins.zh_cn.trim().length > 0) instillsBefore += 1;
    const resolved = instillsCn.nodeIdToCn.get(ins.node_id) ?? ins.zh_cn;
    if (resolved.trim().length > 0) instillsAfter += 1;
    return { ...ins, zh_cn: resolved };
  });
  const nextCatalog = parseWithSchema(
    RuneInstillCatalogDocSchema,
    {
      ...curCatalog,
      version: patch,
      runes: nextCatalogRunes,
      emotions: nextCatalogEmotions,
      instills: nextCatalogInstills,
    },
    "rune_instill_catalog.json",
  );
  const nextWegameRunes: Array<[string, string, string]> = curWegameRg.runes.map(([en, cn, tw]) => [
    en,
    lookupStaticCnName(staticCn, en) ?? cn,
    tw,
  ]);
  const nextWegameRg = parseWithSchema(
    WegameRunesGemsDocSchema,
    { ...curWegameRg, version: patch, runes: nextWegameRunes },
    "wegame_runes_gems.json",
  );
  return { nextCatalog, nextWegameRg, runesBefore, runesAfter, instillsBefore, instillsAfter };
}

function buildRefreshReport(params: {
  readonly patch: string;
  readonly wroteFiles: boolean;
  readonly intlLeagueIds: readonly string[];
  readonly cnLeagueIds: readonly string[];
  readonly staticCn: StaticCnAlignmentResult;
  readonly statPatch: Trade2CnStatPatchResult;
  readonly mergedStats: MergedTemplatesOutcome;
  readonly itemsCn: ItemsCnAlignmentResult;
  readonly addedBasesVsBaseline: number;
  readonly addedUniquesVsBaseline: number;
  readonly totalCatalogInstills: number;
  readonly totalRunes: number;
  readonly instillsCn: InstillsCnAlignmentResult;
  readonly catUpdate: CatalogUpdateOutcome;
  readonly totalAssetsDataBytes: number;
  readonly budgetBytes: number;
  readonly writtenFiles: readonly string[];
}): CnTrade2RefreshReport {
  return {
    patch: params.patch,
    wroteFiles: params.wroteFiles,
    leagues: { intl: params.intlLeagueIds, cn: params.cnLeagueIds },
    static: {
      intlCount: params.staticCn.intlCount,
      cnCount: params.staticCn.cnCount,
      alignedCount: params.staticCn.alignedCount,
      unmatchedIntlCount: params.staticCn.unmatchedIntlCount,
      unmatchedCnCount: params.staticCn.unmatchedCnCount,
      cnCollisionCount: params.staticCn.cnCollisionCount,
      dntSkippedCount: params.staticCn.dntSkippedCount,
    },
    stats: {
      intlUniqueIds: params.statPatch.intlUniqueIds,
      cnUniqueIds: params.statPatch.cnUniqueIds,
      idOverlapCount: params.statPatch.idOverlapCount,
      alignedTemplates: params.statPatch.statCount,
      mergedTemplatesTotal: params.mergedStats.sortedEntries.length,
      addedTemplatesVsBaseline: params.mergedStats.addedTemplatesVsBaseline,
      preservedLegacyTemplates: params.mergedStats.preservedLegacyTemplates,
      multilineCount: params.mergedStats.multilineCount,
      rejectedMultiHashCount: params.statPatch.rejectedMultiHashCount,
      rejectedHashMismatchCount: params.statPatch.rejectedHashMismatchCount,
      rejectedLiteralShadowCount: params.statPatch.rejectedLiteralShadowCount,
      rejectedAmbiguousCount: params.statPatch.rejectedAmbiguousCount,
      rejectedPolarityConflictCount: params.statPatch.rejectedPolarityConflictCount,
      unmatchedIntlCount: params.statPatch.unmatchedIntlCount,
      unmatchedCnCount: params.statPatch.unmatchedCnCount,
    },
    items: {
      intlBaseCount: params.itemsCn.intlBaseCount,
      cnBaseCount: params.itemsCn.cnBaseCount,
      alignedBaseCount: params.itemsCn.alignedBaseCount,
      anchorBaseAligned: params.itemsCn.anchorBaseAligned,
      derivedBaseAligned: params.itemsCn.derivedBaseAligned,
      unmatchedIntlBaseCount: params.itemsCn.unmatchedIntlBaseCount,
      unmatchedCnBaseCount: params.itemsCn.unmatchedCnBaseCount,
      ambiguousBaseCount: params.itemsCn.ambiguousBaseCount,
      intlUniqueCount: params.itemsCn.intlUniqueCount,
      cnUniqueCount: params.itemsCn.cnUniqueCount,
      alignedUniqueCount: params.itemsCn.alignedUniqueCount,
      anchorUniqueAligned: params.itemsCn.anchorUniqueAligned,
      singletonUniqueAligned: params.itemsCn.singletonUniqueAligned,
      eliminationUniqueAligned: params.itemsCn.eliminationUniqueAligned,
      unmatchedIntlUniqueCount: params.itemsCn.unmatchedIntlUniqueCount,
      unmatchedCnUniqueCount: params.itemsCn.unmatchedCnUniqueCount,
      ambiguousUniqueCount: params.itemsCn.ambiguousUniqueCount,
      skippedPlaceholderCount: params.itemsCn.skippedPlaceholderCount,
      addedBasesVsBaseline: params.addedBasesVsBaseline,
      addedUniquesVsBaseline: params.addedUniquesVsBaseline,
    },
    instills: {
      totalCatalogInstills: params.totalCatalogInstills,
      alignedFromLiveCn: params.instillsCn.alignedCount,
      cnCoveredBefore: params.catUpdate.instillsBefore,
      cnCoveredAfter: params.catUpdate.instillsAfter,
      addedVsBaseline: Math.max(
        0,
        params.catUpdate.instillsAfter - params.catUpdate.instillsBefore,
      ),
      duplicateZhCnCount: params.instillsCn.duplicateZhCn.length,
    },
    runes: {
      totalRunes: params.totalRunes,
      cnCoveredBefore: params.catUpdate.runesBefore,
      cnCoveredAfter: params.catUpdate.runesAfter,
      addedVsBaseline: Math.max(0, params.catUpdate.runesAfter - params.catUpdate.runesBefore),
    },
    totalAssetsDataBytes: params.totalAssetsDataBytes,
    budgetBytes: params.budgetBytes,
    writtenFiles: params.writtenFiles,
  };
}

/**
 * Deterministically aligns dual-source `intl` + `cn` Trade2 metadata against existing SSOT assets
 * and non-regressively updates `assets/data/*.json.gz`, `assets/manifest.json`, and CN fixtures.
 */
export function applyCnTrade2L10nRefresh(
  options: ApplyCnTrade2RefreshOptions,
): CnTrade2RefreshReport {
  const absDataDir = path.resolve(options.assetsDataDir);
  assertSafeOutDir(absDataDir);
  const patch = options.patch ?? "1.0.0";
  const write = options.write === true;
  const budgetBytes = options.bundleBudgetBytes ?? TOTAL_BUNDLE_BUDGET_BYTES;

  const craftPath = path.join(absDataDir, "poe2_craft_l10n.json.gz");
  const catalogPath = path.join(absDataDir, "rune_instill_catalog.json.gz");
  const wegameRgPath = path.join(absDataDir, "wegame_runes_gems.json.gz");
  const statPatchPath = path.join(absDataDir, "wegame_cn_stat_patch.json.gz");

  const curCraft = parseWithSchema(CraftL10nDocSchema, readGzJsonFile(craftPath), craftPath);
  const curCatalog = parseWithSchema(
    RuneInstillCatalogDocSchema,
    readGzJsonFile(catalogPath),
    catalogPath,
  );
  const curWegameRg = parseWithSchema(
    WegameRunesGemsDocSchema,
    readGzJsonFile(wegameRgPath),
    wegameRgPath,
  );
  const curPatch = parseWithSchema(
    WegameCnStatPatchDocSchema,
    readGzJsonFile(statPatchPath),
    statPatchPath,
  );
  const zhPack =
    options.zhDir !== undefined ? loadPobToolsZhDir(options.zhDir) : EMPTY_POBTOOLS_ZH_PACK;
  const anchors = buildBaselineAnchors(curCraft, curPatch, curWegameRg, zhPack);

  const staticCn = alignTrade2StaticCnNames(options.docs.intlStatic, options.docs.cnStatic);
  const itemsCn = alignTrade2ItemsCnNames(options.docs.intlItems, options.docs.cnItems, {
    knownCnBases: anchors.knownCnBases,
    knownCnUniques: anchors.knownCnUniques,
    staticEnToCn: staticCn.enToCn,
  });
  const excludeCraftKeys = new Set(Object.keys(curCraft.zh_stat_templates));
  const statPatch = buildTrade2CnStatPatch(options.docs.intlStats, options.docs.cnStats, {
    excludeCnKeys: excludeCraftKeys,
  });
  const instillsCn = alignTrade2InstillsCnNames(
    options.docs.cnStats,
    curCatalog.instills.map((ins) => ({ nodeId: ins.node_id, name: ins.name })),
  );
  const mergedStats = mergeTemplatesNonRegressively(
    statPatch.templates,
    curPatch.templates,
    excludeCraftKeys,
  );

  const cnToUniqueEns = new Map<string, Set<string>>();
  for (const [en, cn] of itemsCn.uniqueEnToCn) {
    const ens = cnToUniqueEns.get(cn) ?? new Set<string>();
    ens.add(en);
    cnToUniqueEns.set(cn, ens);
  }
  const zhToUniqueMap = new Map<string, string>(Object.entries(curPatch.zh_to_unique));
  let addedUniquesVsBaseline = 0;
  for (const [cn, ens] of cnToUniqueEns) {
    if (ens.size !== 1) continue;
    const onlyEn = [...ens][0];
    if (onlyEn === undefined) continue;
    if (!zhToUniqueMap.has(cn)) addedUniquesVsBaseline += 1;
    zhToUniqueMap.set(cn, onlyEn);
  }
  const nonGemIntlBases = collectNonGemBaseSet(options.docs.intlItems);
  const nextZhToBase = new Map<string, string>(Object.entries(curCraft.zh_to_base));
  let addedBasesVsBaseline = 0;
  const registerBaseZh = (en: string, cn: string): void => {
    if (!Object.hasOwn(curCraft.base_to_slug, en)) return;
    if (!nextZhToBase.has(cn)) {
      nextZhToBase.set(cn, en);
      addedBasesVsBaseline += 1;
    }
  };
  for (const [en, cn] of itemsCn.baseEnToCn) registerBaseZh(en, cn);
  for (const [en, cn] of staticCn.enToCn) registerBaseZh(en, cn);
  const nextZhToBaseRecord = Object.fromEntries(
    [...nextZhToBase.keys()].sort().map((k) => [k, nextZhToBase.get(k) ?? ""]),
  );
  const baseEnToCnMap = buildMinimalCnBaseOverlay(
    itemsCn.baseEnToCn,
    nonGemIntlBases,
    staticCn.enToCn,
    nextZhToBaseRecord,
    loadTraditionalHanCharSet(absDataDir),
  );
  const intlLeagueIds = extractPoe2LeagueIds(options.docs.intlLeagues);
  const cnLeagueIds = extractPoe2LeagueIds(options.docs.cnLeagues);

  const nextStatPatch = parseWithSchema(
    WegameCnStatPatchDocSchema,
    {
      schema_version: 1,
      patch,
      source:
        "Official Trade2 CN/INTL /api/trade2/data/{leagues,stats,items,static} + PobTools-zh (0/1-# only)",
      max_placeholders: 1,
      stat_count: mergedStats.sortedEntries.length,
      multiline_count: mergedStats.multilineCount,
      rejected_multi_hash_count: statPatch.rejectedMultiHashCount,
      templates: Object.fromEntries(mergedStats.sortedEntries),
      zh_to_unique: Object.fromEntries(
        [...zhToUniqueMap.keys()].sort().map((k) => [k, zhToUniqueMap.get(k) ?? ""]),
      ),
      static_en_to_cn: Object.fromEntries(staticCn.enToCn),
      ...(baseEnToCnMap.size > 0
        ? {
            base_en_to_cn: Object.fromEntries(
              [...baseEnToCnMap.keys()].sort().map((k) => [k, baseEnToCnMap.get(k) ?? ""]),
            ),
          }
        : {}),
      ...(cnLeagueIds.length > 0 ? { cn_leagues: cnLeagueIds } : {}),
    },
    "wegame_cn_stat_patch.json",
  );
  const nextCraft = parseWithSchema(
    CraftL10nDocSchema,
    { ...curCraft, version: patch, zh_to_base: nextZhToBaseRecord },
    "poe2_craft_l10n.json",
  );
  const catUpdate = buildUpdatedCatalogAndRunes(
    patch,
    curCatalog,
    curWegameRg,
    staticCn,
    instillsCn,
  );
  const stagedPayloads = [
    { fileName: "wegame_cn_stat_patch.json.gz", destPath: statPatchPath, payload: nextStatPatch },
    { fileName: "poe2_craft_l10n.json.gz", destPath: craftPath, payload: nextCraft },
    {
      fileName: "rune_instill_catalog.json.gz",
      destPath: catalogPath,
      payload: catUpdate.nextCatalog,
    },
    {
      fileName: "wegame_runes_gems.json.gz",
      destPath: wegameRgPath,
      payload: catUpdate.nextWegameRg,
    },
  ] as const;
  const stagedSizes = new Map<string, number>();
  for (const item of stagedPayloads) {
    stagedSizes.set(item.fileName, deterministicGzip(item.payload).gzBuffer.byteLength);
  }
  const totalAssetsDataBytes = computeTotalDataDirBytes(absDataDir, stagedSizes);
  if (totalAssetsDataBytes > budgetBytes) {
    throw new Error(
      `BLOCK_FATAL: Refreshed assets/data total (${totalAssetsDataBytes} B) exceeds 1.50 MiB SEA budget (${budgetBytes} B).`,
    );
  }

  const writtenFiles: string[] = [];
  if (write) {
    for (const item of stagedPayloads) {
      writeGzipAtomic(item.destPath, item.payload);
      writtenFiles.push(item.destPath);
    }
    const manifestSync = syncAssetsManifestForDataDir(absDataDir);
    if (manifestSync !== null) writtenFiles.push(manifestSync.manifestPath);
    if (options.trade2MetaDir !== undefined && options.trade2MetaDir.trim().length > 0) {
      writtenFiles.push(...writeCnTrade2MetaFixtures(options.trade2MetaDir, options.docs));
    }
  }

  return buildRefreshReport({
    patch,
    wroteFiles: write,
    intlLeagueIds,
    cnLeagueIds,
    staticCn,
    statPatch,
    mergedStats,
    itemsCn,
    addedBasesVsBaseline,
    addedUniquesVsBaseline,
    totalCatalogInstills: curCatalog.instills.length,
    totalRunes: curCatalog.runes.length,
    instillsCn,
    catUpdate,
    totalAssetsDataBytes,
    budgetBytes,
    writtenFiles,
  });
}
