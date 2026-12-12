// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { syncAssetsManifestForDataDir } from "./assets/assets_manifest.js";
import {
  compileModsviewWeights,
  loadMechanicsFacts,
  loadWeightsOverrides,
  readMaybeGzippedJson,
} from "./assets/curated.js";
import {
  assertSafeOutDir,
  type CompiledSsotArtifacts,
  type CrossAssetInvariantReport,
  compileSsotArtifacts,
  deterministicGzip,
  emitSsotBundle,
  verifyCrossAssetInvariants,
} from "./assets/emit_ssot.js";
import {
  OFFLINE_BETTER_DIRECTIONS_FALLBACK,
  parseEe2StatsNdjson,
} from "./assets/ingress_external.js";
import {
  EMPTY_POBTOOLS_ZH_PACK,
  loadPobToolsZhDir,
  type PobToolsZhPack,
} from "./common/pobtools_zh.js";
import type {
  DataManifestDoc,
  MechanicsFactsDoc,
  ModsviewWeightsDoc,
  Pob2LiquidEmotion,
  Pob2MiscData,
  Pob2SkillMetadata,
  Pob2TreeSummary,
  Trade2StatI18nDoc,
  WeightsOverridesDoc,
} from "./common/schemas.js";
import { buildTriRealmTabletRelicDict } from "./common/tablet_relic_dict.js";
import { TOTAL_BUNDLE_BUDGET_BYTES } from "./guards.js";
import {
  parseBasesLua,
  parseEssencesLua,
  parseGemsLua,
  parseModRunesLua,
  parseQuestRewardsLua,
  parseSpectresLua,
  parseUniquesLua,
} from "./lua/parsers.js";
import {
  enrichGemsWithSkills,
  parseGeneratedUniquesLua,
  parseLiquidEmotionsLua,
  parseMiscLua,
  parseSkillsLua,
  readLatestTreeSummary,
  type SpiritSupportRecord,
} from "./lua/parsers_extended.js";
import type {
  CrossRealmStatMap,
  Pob2BaseItem,
  Pob2Essence,
  Pob2Gem,
  Pob2QuestReward,
  Pob2Rune,
  Pob2Spectre,
  Pob2UniqueItem,
  SchemaFingerprintsFile,
  TriRealmTabletRelicDict,
} from "./schemas.js";
import { loadTrade2CnOverlayDir } from "./trade2/cn_overlay.js";
import {
  type AllNormativeIntentsResult,
  loadSnapshotBundles,
  resolveAllNormativeIntents,
} from "./trade2/fingerprint.js";
import {
  buildCrossRealmStatMap,
  compileTrade2StatI18nDoc,
  formatMissingTranslationReportMd,
} from "./trade2/localization.js";
import {
  buildSchemaFingerprintsFile,
  type FingerprintCheckResult,
  readSchemaFingerprintsFile,
  type TableDatasetInput,
  verifySchemaFingerprints,
  writeSchemaFingerprintsFile,
} from "./trade2/schema_fingerprints.js";

export type PipelineProfile = "full" | "trade-only" | "engine-only" | "weights-only";

export interface ExtractedPob2LuaData {
  readonly bases: readonly Pob2BaseItem[];
  readonly uniques: readonly Pob2UniqueItem[];
  readonly generatedUniques: readonly Pob2UniqueItem[];
  readonly gems: readonly Pob2Gem[];
  readonly spiritSupports: readonly SpiritSupportRecord[];
  readonly essences: readonly Pob2Essence[];
  readonly skippedDormantCurrencies: readonly string[];
  readonly emotions: readonly Pob2LiquidEmotion[];
  readonly excludedJewelEmotions: readonly string[];
  readonly runes: readonly Pob2Rune[];
  readonly misc: Pob2MiscData | null;
  readonly tree: Pob2TreeSummary | null;
  readonly questRewards: readonly Pob2QuestReward[];
  readonly spectres: readonly Pob2Spectre[];
}

function readLuaDirFiles(dirPath: string): Array<{ fileName: string; content: string }> {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".lua"))
    .sort((a, b) => a.name.localeCompare(b.name));
  return entries.map((entry) => ({
    fileName: entry.name,
    content: fs.readFileSync(path.join(dirPath, entry.name), "utf8"),
  }));
}

export function extractPob2LuaDataDir(
  luaDataDir: string,
  poe2RootDir?: string,
): ExtractedPob2LuaData {
  const absDataDir = path.resolve(luaDataDir);
  const resolvedRoot =
    poe2RootDir !== undefined
      ? path.resolve(poe2RootDir)
      : path.basename(absDataDir).toLowerCase() === "data"
        ? path.dirname(absDataDir)
        : absDataDir;

  const bases: Pob2BaseItem[] = [];
  for (const file of readLuaDirFiles(path.join(absDataDir, "Bases"))) {
    bases.push(...parseBasesLua(file.content));
  }

  const uniques: Pob2UniqueItem[] = [];
  for (const file of readLuaDirFiles(path.join(absDataDir, "Uniques"))) {
    const classHint = path.basename(file.fileName, path.extname(file.fileName));
    uniques.push(...parseUniquesLua(file.content, classHint));
  }

  const generatedUniquesPath = path.join(absDataDir, "Uniques", "Special", "Generated.lua");
  const generatedUniques = fs.existsSync(generatedUniquesPath)
    ? parseGeneratedUniquesLua(fs.readFileSync(generatedUniquesPath, "utf8"))
    : [];

  const skillsMap = new Map<string, Pob2SkillMetadata>();
  for (const file of readLuaDirFiles(path.join(absDataDir, "Skills"))) {
    const parsed = parseSkillsLua(file.content);
    for (const [k, v] of parsed) {
      skillsMap.set(k, v);
    }
  }

  const gemsPath = path.join(absDataDir, "Gems.lua");
  const rawGems = fs.existsSync(gemsPath) ? parseGemsLua(fs.readFileSync(gemsPath, "utf8")) : [];
  const { gems, spiritSupports } = enrichGemsWithSkills(rawGems, skillsMap);

  const essencePath = path.join(absDataDir, "Essence.lua");
  const legacyEssencesPath = path.join(absDataDir, "Essences.lua");
  const resolvedEssencePath = fs.existsSync(essencePath)
    ? essencePath
    : fs.existsSync(legacyEssencesPath)
      ? legacyEssencesPath
      : null;
  const essenceRes =
    resolvedEssencePath !== null
      ? parseEssencesLua(fs.readFileSync(resolvedEssencePath, "utf8"))
      : { essences: [], skippedDormant: [] };

  const emotionsPath = path.join(absDataDir, "LiquidEmotions.lua");
  const emotionsRes = fs.existsSync(emotionsPath)
    ? parseLiquidEmotionsLua(fs.readFileSync(emotionsPath, "utf8"))
    : { emotions: [], excludedJewelEmotions: [] };

  const runesPath = path.join(absDataDir, "ModRunes.lua");
  const runes = fs.existsSync(runesPath)
    ? parseModRunesLua(fs.readFileSync(runesPath, "utf8"))
    : [];

  const miscPath = path.join(absDataDir, "Misc.lua");
  const misc = fs.existsSync(miscPath) ? parseMiscLua(fs.readFileSync(miscPath, "utf8")) : null;

  const tree = readLatestTreeSummary(resolvedRoot);

  const questsPath = path.join(absDataDir, "QuestRewards.lua");
  const questRewards = fs.existsSync(questsPath)
    ? parseQuestRewardsLua(fs.readFileSync(questsPath, "utf8"))
    : [];

  const spectresPath = path.join(absDataDir, "Spectres.lua");
  const spectres = fs.existsSync(spectresPath)
    ? parseSpectresLua(fs.readFileSync(spectresPath, "utf8"))
    : [];

  return {
    bases,
    uniques: [...uniques, ...generatedUniques],
    generatedUniques,
    gems,
    spiritSupports,
    essences: essenceRes.essences,
    skippedDormantCurrencies: essenceRes.skippedDormant,
    emotions: emotionsRes.emotions,
    excludedJewelEmotions: emotionsRes.excludedJewelEmotions,
    runes,
    misc,
    tree,
    questRewards,
    spectres,
  };
}

function toRecordRows<T extends object>(rows: readonly T[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const record: Record<string, unknown> = {};
    for (const key of Object.keys(row)) {
      record[key] = Reflect.get(row, key);
    }
    return record;
  });
}

export function buildPipelineDatasets(
  statMap: CrossRealmStatMap,
  tabletRelicDict: TriRealmTabletRelicDict,
  luaData?: ExtractedPob2LuaData,
): TableDatasetInput[] {
  const datasets: TableDatasetInput[] = [
    {
      tableName: "tablet_bases",
      keyField: "canonicalEn",
      rows: toRecordRows(tabletRelicDict.tabletBases),
      minExpectedRows: 8,
    },
    {
      tableName: "tablet_uniques",
      keyField: "canonicalEn",
      rows: toRecordRows(tabletRelicDict.tabletUniques),
      minExpectedRows: 10,
    },
    {
      tableName: "relic_bases",
      keyField: "canonicalEn",
      rows: toRecordRows(tabletRelicDict.relicBases),
      minExpectedRows: 7,
    },
    {
      tableName: "cross_realm_stats",
      keyField: "statId",
      rows: toRecordRows(statMap.entries),
      minExpectedRows: Math.max(1, Math.floor(statMap.entries.length * 0.7)),
    },
  ];

  if (luaData !== undefined) {
    if (luaData.bases.length > 0) {
      datasets.push({
        tableName: "pob2_bases",
        keyField: "name",
        rows: toRecordRows(luaData.bases),
      });
    }
    if (luaData.uniques.length > 0) {
      datasets.push({
        tableName: "pob2_uniques",
        keyField: "name",
        rows: toRecordRows(luaData.uniques),
      });
    }
    if (luaData.gems.length > 0) {
      datasets.push({
        tableName: "pob2_gems",
        keyField: "id",
        rows: toRecordRows(luaData.gems),
      });
    }
    if (luaData.essences.length > 0) {
      datasets.push({
        tableName: "pob2_essences",
        keyField: "id",
        rows: toRecordRows(luaData.essences),
      });
    }
    if (luaData.runes.length > 0) {
      datasets.push({
        tableName: "pob2_runes",
        keyField: "id",
        rows: toRecordRows(luaData.runes),
      });
    }
    if (luaData.questRewards.length > 0) {
      datasets.push({
        tableName: "pob2_quest_rewards",
        keyField: "id",
        rows: toRecordRows(luaData.questRewards),
      });
    }
    if (luaData.spectres.length > 0) {
      datasets.push({
        tableName: "pob2_spectres",
        keyField: "id",
        rows: toRecordRows(luaData.spectres),
      });
    }
  }

  return datasets;
}

export interface RegenerateOptions {
  readonly metaDir: string;
  readonly luaDataDir?: string;
  readonly poe2RootDir?: string;
  readonly zhDir?: string;
  readonly trade2CnDir?: string;
  readonly modsviewPath?: string;
  readonly overridesPath?: string;
  readonly factsPath?: string;
  readonly ee2Dir?: string;
  readonly baselineFingerprintsPath?: string;
  readonly outDir?: string;
  readonly poe2Patch?: string;
  readonly generatedAt?: string;
  readonly profile?: PipelineProfile;
  readonly offline?: boolean;
  readonly acceptDrift?: boolean;
  readonly reason?: string;
  readonly writeGz?: boolean;
  readonly emitSsot?: boolean;
  readonly bundleBudgetBytes?: number;
}

export interface RegenerateResult {
  readonly ok: boolean;
  readonly gateSeverity: "OK" | "WARN_DRIFT" | "BLOCK_FATAL";
  readonly exitCode: 0 | 1 | 2;
  readonly fatalReasons: readonly string[];
  readonly driftWarnings: readonly string[];
  readonly profile: PipelineProfile;
  readonly fingerprints: SchemaFingerprintsFile;
  readonly fingerprintCheck: FingerprintCheckResult | null;
  readonly normativeIntents: AllNormativeIntentsResult;
  readonly statMap: CrossRealmStatMap;
  readonly trade2StatI18n: Trade2StatI18nDoc;
  readonly tabletRelicDict: TriRealmTabletRelicDict;
  readonly luaData: ExtractedPob2LuaData | null;
  readonly weightsOverrides: WeightsOverridesDoc | null;
  readonly mechanicsFacts: MechanicsFactsDoc | null;
  readonly modsviewWeights: ModsviewWeightsDoc | null;
  readonly ssotArtifacts: CompiledSsotArtifacts;
  readonly invariantReport: CrossAssetInvariantReport;
  readonly manifest: DataManifestDoc | null;
}

function loadOfflineEe2Data(ee2Dir: string | undefined): {
  readonly betterByStatId: Record<string, -1 | 0 | 1>;
  readonly twStatsByStatId: Record<string, string[]>;
} {
  const betterByStatId: Record<string, -1 | 0 | 1> = { ...OFFLINE_BETTER_DIRECTIONS_FALLBACK };
  const twStatsByStatId: Record<string, string[]> = {};
  if (ee2Dir === undefined || !fs.existsSync(ee2Dir)) {
    return { betterByStatId, twStatsByStatId };
  }
  const absDir = path.resolve(ee2Dir);
  const enPath = fs.existsSync(path.join(absDir, "en_stats.ndjson"))
    ? path.join(absDir, "en_stats.ndjson")
    : path.join(absDir, "en", "stats.ndjson");
  if (fs.existsSync(enPath)) {
    const parsed = parseEe2StatsNdjson(fs.readFileSync(enPath, "utf8"), enPath);
    Object.assign(betterByStatId, parsed.betterByStatId);
  }
  const twPath = fs.existsSync(path.join(absDir, "tw_stats.ndjson"))
    ? path.join(absDir, "tw_stats.ndjson")
    : path.join(absDir, "cmn-Hant", "stats.ndjson");
  if (fs.existsSync(twPath)) {
    const parsed = parseEe2StatsNdjson(fs.readFileSync(twPath, "utf8"), twPath);
    Object.assign(twStatsByStatId, parsed.textsByStatId);
  }
  return { betterByStatId, twStatsByStatId };
}

function writePipelineOutputs(params: {
  readonly options: RegenerateOptions;
  readonly poe2Patch: string;
  readonly generatedAt: string;
  readonly fingerprints: SchemaFingerprintsFile;
  readonly tabletRelicDict: TriRealmTabletRelicDict;
  readonly statMap: CrossRealmStatMap;
  readonly luaData: ExtractedPob2LuaData | null;
  readonly ssotArtifacts: CompiledSsotArtifacts;
}): DataManifestDoc | null {
  const { options, poe2Patch, generatedAt, fingerprints, tabletRelicDict, statMap, luaData } =
    params;
  if (options.outDir === undefined) {
    return null;
  }
  assertSafeOutDir(options.outDir);
  const absOut = path.resolve(options.outDir);
  fs.mkdirSync(absOut, { recursive: true });
  writeSchemaFingerprintsFile(path.join(absOut, "schema_fingerprints.json"), fingerprints);
  fs.writeFileSync(
    path.join(absOut, "tablet_relic_dict.json"),
    `${JSON.stringify(tabletRelicDict, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(absOut, "cross_realm_stats.json"),
    `${JSON.stringify(statMap, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(absOut, "missing_translations.md"),
    formatMissingTranslationReportMd(statMap),
    "utf8",
  );

  if (options.writeGz !== true && options.emitSsot !== true) {
    return null;
  }
  const emitted = emitSsotBundle(
    absOut,
    params.ssotArtifacts,
    poe2Patch,
    luaData?.tree?.treeVersion ?? "1_0",
    generatedAt,
    options.bundleBudgetBytes ?? TOTAL_BUNDLE_BUDGET_BYTES,
  );
  if (options.writeGz === true) {
    const bundlePayload = {
      poe2Patch,
      tabletRelicDict,
      crossRealmStats: statMap,
      ...(luaData !== null ? { luaData } : {}),
    };
    const { gzBuffer } = deterministicGzip(bundlePayload);
    fs.writeFileSync(path.join(absOut, "poe2_pipeline_bundle.json.gz"), gzBuffer);
    syncAssetsManifestForDataDir(absOut);
  }
  return emitted.manifest;
}

export function runRegeneratePipeline(options: RegenerateOptions): RegenerateResult {
  const profile: PipelineProfile = options.profile ?? "full";
  const poe2Patch = options.poe2Patch ?? "1.0.0";
  const generatedAt = options.generatedAt ?? "1970-01-01T00:00:00Z";
  const fatalReasons: string[] = [];
  const driftWarnings: string[] = [];

  if (options.acceptDrift === true && (options.reason ?? "").trim().length === 0) {
    fatalReasons.push(
      "--accept-drift requires a non-empty --reason explaining the version change.",
    );
  }

  const bundles = loadSnapshotBundles(path.resolve(options.metaDir));
  const normativeIntents = resolveAllNormativeIntents(bundles.intl.stats);
  if (profile === "full" || profile === "trade-only") {
    if (normativeIntents.tablet.brokenIntents.length > 0) {
      fatalReasons.push(
        `Broken tablet normativeIntents (${normativeIntents.tablet.brokenIntents.length}): ${normativeIntents.tablet.brokenIntents.join(", ")}`,
      );
    }
    if (normativeIntents.waystone.brokenIntents.length > 0) {
      fatalReasons.push(
        `Broken waystone normativeIntents (${normativeIntents.waystone.brokenIntents.length}): ${normativeIntents.waystone.brokenIntents.join(", ")}`,
      );
    }
    if (normativeIntents.craftCore.brokenIntents.length > 0) {
      fatalReasons.push(
        `Broken craftCore normativeIntents (${normativeIntents.craftCore.brokenIntents.length}): ${normativeIntents.craftCore.brokenIntents.join(", ")}`,
      );
    }
  }

  const zhPack: PobToolsZhPack =
    options.zhDir !== undefined ? loadPobToolsZhDir(options.zhDir) : EMPTY_POBTOOLS_ZH_PACK;
  const ee2Data = loadOfflineEe2Data(options.ee2Dir);
  const statMap = buildCrossRealmStatMap(bundles, poe2Patch, {
    pobtoolsZh: zhPack,
    betterByStatId: ee2Data.betterByStatId,
    ee2TwStatsByStatId: ee2Data.twStatsByStatId,
    p0StatIds: normativeIntents.allResolvedStatIds,
  });
  const tabletRelicDict = buildTriRealmTabletRelicDict();
  const trade2StatI18n = compileTrade2StatI18nDoc(bundles, statMap, tabletRelicDict, generatedAt);

  const loadEngine = profile === "full" || profile === "engine-only";
  const luaData =
    loadEngine && options.luaDataDir !== undefined
      ? extractPob2LuaDataDir(path.resolve(options.luaDataDir), options.poe2RootDir)
      : null;

  const weightsOverrides =
    options.overridesPath !== undefined
      ? loadWeightsOverrides(path.resolve(options.overridesPath))
      : null;
  const mechanicsFacts =
    options.factsPath !== undefined ? loadMechanicsFacts(path.resolve(options.factsPath)) : null;

  const loadWeights = profile === "full" || profile === "weights-only";
  let modsviewWeights: ModsviewWeightsDoc | null = null;
  if (loadWeights && options.modsviewPath !== undefined) {
    const rawModsview = readMaybeGzippedJson(path.resolve(options.modsviewPath));
    modsviewWeights = compileModsviewWeights(
      rawModsview,
      weightsOverrides ?? undefined,
      poe2Patch,
      generatedAt,
    ).doc;
  }

  const datasets = buildPipelineDatasets(statMap, tabletRelicDict, luaData ?? undefined);
  const fingerprints = buildSchemaFingerprintsFile(datasets, poe2Patch, generatedAt);

  let fingerprintCheck: FingerprintCheckResult | null = null;
  if (options.baselineFingerprintsPath !== undefined) {
    const baseline = readSchemaFingerprintsFile(path.resolve(options.baselineFingerprintsPath));
    fingerprintCheck = verifySchemaFingerprints(baseline, fingerprints);
    if (!fingerprintCheck.ok) {
      for (const v of fingerprintCheck.breakingViolations) {
        fatalReasons.push(`[${v.kind}] ${v.message}`);
      }
    }
    if (baseline.poe2Patch !== poe2Patch) {
      driftWarnings.push(`Patch shifted from ${baseline.poe2Patch} -> ${poe2Patch}`);
    }
  }

  const trade2CnOverlay =
    options.trade2CnDir !== undefined
      ? loadTrade2CnOverlayDir(options.trade2CnDir, {
          knownCnBases: zhPack.cnItems,
          knownCnUniques: zhPack.cnUniques,
          instills: luaData?.tree?.instills ?? [],
        })
      : null;

  const ssotArtifacts = compileSsotArtifacts({
    patch: poe2Patch,
    generatedAt,
    bases: luaData?.bases ?? [],
    uniques: luaData?.uniques ?? [],
    runes: luaData?.runes ?? [],
    gems: luaData?.gems ?? [],
    emotions: luaData?.emotions ?? [],
    excludedJewelEmotions: luaData?.excludedJewelEmotions ?? [],
    spiritSupports: luaData?.spiritSupports ?? [],
    misc: luaData?.misc ?? null,
    tree: luaData?.tree ?? null,
    questRewards: luaData?.questRewards ?? [],
    spectres: luaData?.spectres ?? [],
    zhPack,
    tabletRelicDict,
    modsviewDoc: modsviewWeights,
    trade2StatI18n,
    trade2CnOverlay,
  });

  const invariantReport = verifyCrossAssetInvariants(ssotArtifacts, false);
  if (!invariantReport.ok) {
    for (const msg of invariantReport.violations) {
      fatalReasons.push(`[INVARIANT] ${msg}`);
    }
  }

  const hasFatal = fatalReasons.length > 0;
  const hasUnacceptedDrift = driftWarnings.length > 0 && options.acceptDrift !== true;
  const gateSeverity: "OK" | "WARN_DRIFT" | "BLOCK_FATAL" = hasFatal
    ? "BLOCK_FATAL"
    : hasUnacceptedDrift
      ? "WARN_DRIFT"
      : "OK";
  const exitCode: 0 | 1 | 2 =
    gateSeverity === "BLOCK_FATAL" ? 2 : gateSeverity === "WARN_DRIFT" ? 1 : 0;

  const manifest =
    exitCode === 0
      ? writePipelineOutputs({
          options,
          poe2Patch,
          generatedAt,
          fingerprints,
          tabletRelicDict,
          statMap,
          luaData,
          ssotArtifacts,
        })
      : null;

  return {
    ok: exitCode === 0,
    gateSeverity,
    exitCode,
    fatalReasons,
    driftWarnings,
    profile,
    fingerprints,
    fingerprintCheck,
    normativeIntents,
    statMap,
    trade2StatI18n,
    tabletRelicDict,
    luaData,
    weightsOverrides,
    mechanicsFacts,
    modsviewWeights,
    ssotArtifacts,
    invariantReport,
    manifest,
  };
}
