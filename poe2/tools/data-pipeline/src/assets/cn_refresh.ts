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
  buildMinimalCnBaseOverlay,
  collectCatalogCoveredStaticCn,
  collectNonGemBaseSet,
  loadTraditionalHanCharSet,
  type MergedTemplatesOutcome,
  mergeTemplatesNonRegressively,
  mergeUniqueEnToCnSafe,
  pruneStaticEnToCnCoveredByCatalog,
} from "../trade2/cn_patch_compact.js";
import {
  type ApplyCnTrade2RefreshOptions,
  type CnTrade2RefreshReport,
  writeCnTrade2MetaFixtures,
} from "../trade2/cn_refresh_io.js";
import { buildTrade2CnStatPatch, type Trade2CnStatPatchResult } from "../trade2/cn_stat_patch.js";
import type { Trade2LeaguesDoc } from "../types.js";
import { syncAssetsManifestForDataDir } from "./assets_manifest.js";
import { assertSafeOutDir, deterministicGzip, writeGzipAtomic } from "./emit_ssot.js";

const CJK_CHAR_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

function readGzJsonFile(filePath: string): unknown {
  const text = gunzipSync(fs.readFileSync(filePath)).toString("utf8");
  return parseJsonSafely(text, filePath);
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
  curCatalog: RuneInstillCatalogDoc,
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
  for (const r of curCatalog.runes) {
    if (r.zh_cn.length > 0) pushAnchor(baseMap, r.name, r.zh_cn);
  }
  for (const em of curCatalog.emotions) {
    if (em.zh_cn.length > 0) {
      pushAnchor(baseMap, em.live_name, em.zh_cn);
      pushAnchor(baseMap, em.legacy_name, em.zh_cn);
    }
  }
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

interface StagedAssetWrite {
  readonly fileName: string;
  readonly destPath: string;
  readonly payload: unknown;
}

function stageAndPersistAssets(params: {
  readonly absDataDir: string;
  readonly stagedPayloads: readonly StagedAssetWrite[];
  readonly budgetBytes: number;
  readonly write: boolean;
  readonly trade2MetaDir: string | undefined;
  readonly docs: ApplyCnTrade2RefreshOptions["docs"];
}): { readonly totalAssetsDataBytes: number; readonly writtenFiles: readonly string[] } {
  const stagedSizes = new Map<string, number>();
  for (const item of params.stagedPayloads) {
    stagedSizes.set(item.fileName, deterministicGzip(item.payload).gzBuffer.byteLength);
  }
  const totalAssetsDataBytes = computeTotalDataDirBytes(params.absDataDir, stagedSizes);
  if (totalAssetsDataBytes > params.budgetBytes) {
    throw new Error(
      `BLOCK_FATAL: Refreshed assets/data total (${totalAssetsDataBytes} B) exceeds 2.00 MiB SEA budget (${params.budgetBytes} B).`,
    );
  }

  const writtenFiles: string[] = [];
  if (params.write) {
    for (const item of params.stagedPayloads) {
      writeGzipAtomic(item.destPath, item.payload);
      writtenFiles.push(item.destPath);
    }
    const manifestSync = syncAssetsManifestForDataDir(params.absDataDir);
    if (manifestSync !== null) writtenFiles.push(manifestSync.manifestPath);
    if (params.trade2MetaDir !== undefined && params.trade2MetaDir.trim().length > 0) {
      writtenFiles.push(...writeCnTrade2MetaFixtures(params.trade2MetaDir, params.docs));
    }
  }
  return { totalAssetsDataBytes, writtenFiles };
}

function buildRefreshReport(params: {
  readonly patch: string;
  readonly wroteFiles: boolean;
  readonly intlLeagueIds: readonly string[];
  readonly cnLeagueIds: readonly string[];
  readonly staticCn: StaticCnAlignmentResult;
  readonly prunedStaticCatalogCount: number;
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
      prunedCatalogCount: params.prunedStaticCatalogCount,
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
      singletonAlignedPairs: params.itemsCn.singletonAlignedPairs,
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
  const anchors = buildBaselineAnchors(curCraft, curPatch, curCatalog, curWegameRg, zhPack);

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
  const { zhToUnique: zhToUniqueMap, addedCount: addedUniquesVsBaseline } = mergeUniqueEnToCnSafe(
    curPatch.zh_to_unique,
    itemsCn.uniqueEnToCn,
  );

  const catUpdate = buildUpdatedCatalogAndRunes(
    patch,
    curCatalog,
    curWegameRg,
    staticCn,
    instillsCn,
  );
  const coveredCatalogCn = collectCatalogCoveredStaticCn(catUpdate.nextCatalog);
  const { pruned: compactStaticEnToCn, prunedCount: prunedStaticCatalogCount } =
    pruneStaticEnToCnCoveredByCatalog(staticCn.enToCn, coveredCatalogCn);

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
    zhToUniqueMap,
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
      static_en_to_cn: Object.fromEntries(compactStaticEnToCn),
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

  const { totalAssetsDataBytes, writtenFiles } = stageAndPersistAssets({
    absDataDir,
    stagedPayloads: [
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
    ],
    budgetBytes,
    write,
    trade2MetaDir: options.trade2MetaDir,
    docs: options.docs,
  });

  return buildRefreshReport({
    patch,
    wroteFiles: write,
    intlLeagueIds,
    cnLeagueIds,
    staticCn,
    prunedStaticCatalogCount,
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
