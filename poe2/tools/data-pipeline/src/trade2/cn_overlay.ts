// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import type { PobToolsZhPack } from "../common/pobtools_zh.js";
import { type WegameCnStatPatchDoc, WegameCnStatPatchDocSchema } from "../common/schemas.js";
import { parseJsonSafely } from "../guards.js";
import {
  type Pob2UniqueItem,
  parseWithSchema,
  Trade2ItemsDocSchema,
  Trade2StatsDocSchema,
} from "../schemas.js";
import { isRecord, isUnknownArray, type Trade2StatsDoc } from "../types.js";
import {
  type AlignTrade2ItemsOptions,
  alignTrade2InstillsCnNames,
  alignTrade2ItemsCnNames,
  alignTrade2StaticCnNames,
  type InstillsCnAlignmentResult,
  type ItemsCnAlignmentResult,
  type KnownAnchorMap,
  type StaticCnAlignmentResult,
  type Trade2StaticDoc,
  type Trade2StaticEntry,
  type Trade2StaticGroup,
} from "./cn_items_alignment.js";
import {
  buildMinimalCnBaseOverlay,
  collectNonGemBaseSet,
  mergeUniqueEnToCnSafe,
  pruneStaticEnToCnCoveredByCatalog,
} from "./cn_patch_compact.js";
import { buildTrade2CnStatPatch, type Trade2CnStatPatchResult } from "./cn_stat_patch.js";

export interface Trade2CnOverlay {
  readonly staticCn?: StaticCnAlignmentResult | undefined;
  readonly itemsCn?: ItemsCnAlignmentResult | undefined;
  readonly nonGemIntlBases?: ReadonlySet<string> | undefined;
  readonly instillsCn?: InstillsCnAlignmentResult | undefined;
  readonly statPatch?: Trade2CnStatPatchResult | undefined;
  readonly cnLeagues?: readonly string[] | undefined;
}

export function parseTrade2StaticDoc(raw: unknown): Trade2StaticDoc {
  if (!isRecord(raw) || !isUnknownArray(raw.result)) {
    throw new Error("Invalid Trade2 static payload: missing result array");
  }
  const groups: Trade2StaticGroup[] = [];
  for (const g of raw.result) {
    if (!isRecord(g) || typeof g.id !== "string" || !isUnknownArray(g.entries)) {
      continue;
    }
    const entries: Trade2StaticEntry[] = [];
    for (const e of g.entries) {
      if (!isRecord(e) || typeof e.id !== "string" || typeof e.text !== "string") {
        continue;
      }
      entries.push({
        id: e.id,
        text: e.text,
        ...(typeof e.image === "string" ? { image: e.image } : {}),
      });
    }
    groups.push({
      id: g.id,
      ...(typeof g.label === "string" || g.label === null ? { label: g.label } : {}),
      entries,
    });
  }
  return { result: groups };
}

const REQUIRED_TRADE2_CN_SNAPSHOT_FILES = [
  "intl_static.json",
  "cn_static.json",
  "intl_items.json",
  "cn_items.json",
  "intl_stats.json",
  "cn_stats.json",
] as const;

function readRequiredJson(dir: string, fileName: string): unknown {
  const filePath = path.join(dir, fileName);
  return parseJsonSafely(fs.readFileSync(filePath, "utf8"), filePath);
}

/**
 * Loads raw full-realm official Trade2 JSON snapshots (`intl_*` & `cn_*` for `static`, `items`,
 * `stats`) from `trade2CnDir` and computes verified CN alignments. Fails loudly when the
 * explicitly supplied directory or any of the 6 required snapshot files is missing.
 */
export function loadTrade2CnOverlayDir(
  trade2CnDir: string,
  options: {
    readonly knownCnBases?: KnownAnchorMap | undefined;
    readonly knownCnUniques?: KnownAnchorMap | undefined;
    readonly instills?:
      | ReadonlyArray<{ readonly nodeId: number; readonly name: string }>
      | undefined;
  } = {},
): Trade2CnOverlay {
  const absDir = path.resolve(trade2CnDir);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    throw new Error(`--trade2-cn-dir directory does not exist: '${absDir}'`);
  }
  const missingFiles = REQUIRED_TRADE2_CN_SNAPSHOT_FILES.filter((fileName) => {
    const filePath = path.join(absDir, fileName);
    return !fs.existsSync(filePath) || !fs.statSync(filePath).isFile();
  });
  if (missingFiles.length > 0) {
    throw new Error(
      `--trade2-cn-dir '${absDir}' is missing required Trade2 snapshot file(s): ${missingFiles.join(", ")}`,
    );
  }

  const staticCn: StaticCnAlignmentResult = alignTrade2StaticCnNames(
    parseTrade2StaticDoc(readRequiredJson(absDir, "intl_static.json")),
    parseTrade2StaticDoc(readRequiredJson(absDir, "cn_static.json")),
  );

  const intlItems = parseWithSchema(
    Trade2ItemsDocSchema,
    readRequiredJson(absDir, "intl_items.json"),
    "intl_items.json",
  );
  const cnItems = parseWithSchema(
    Trade2ItemsDocSchema,
    readRequiredJson(absDir, "cn_items.json"),
    "cn_items.json",
  );
  const itemAlignOpts: AlignTrade2ItemsOptions = {
    knownCnBases: options.knownCnBases,
    knownCnUniques: options.knownCnUniques,
    staticEnToCn: staticCn.enToCn,
  };
  const itemsCn: ItemsCnAlignmentResult = alignTrade2ItemsCnNames(
    intlItems,
    cnItems,
    itemAlignOpts,
  );
  const nonGemIntlBases = collectNonGemBaseSet(intlItems);

  const intlStats: Trade2StatsDoc = parseWithSchema(
    Trade2StatsDocSchema,
    readRequiredJson(absDir, "intl_stats.json"),
    "intl_stats.json",
  );
  const cnStats: Trade2StatsDoc = parseWithSchema(
    Trade2StatsDocSchema,
    readRequiredJson(absDir, "cn_stats.json"),
    "cn_stats.json",
  );
  const instillsCn: InstillsCnAlignmentResult | undefined =
    options.instills !== undefined && options.instills.length > 0
      ? alignTrade2InstillsCnNames(cnStats, options.instills)
      : undefined;
  const statPatch: Trade2CnStatPatchResult = buildTrade2CnStatPatch(intlStats, cnStats);

  const cnLeaguesPath = path.join(absDir, "cn_leagues.json");
  let cnLeagues: string[] | undefined;
  if (fs.existsSync(cnLeaguesPath) && fs.statSync(cnLeaguesPath).isFile()) {
    const rawLeagues = parseJsonSafely(fs.readFileSync(cnLeaguesPath, "utf8"), cnLeaguesPath);
    if (isRecord(rawLeagues) && isUnknownArray(rawLeagues.result)) {
      const ids: string[] = [];
      for (const row of rawLeagues.result) {
        if (!isRecord(row) || typeof row.id !== "string") {
          continue;
        }
        const realm = typeof row.realm === "string" ? row.realm : undefined;
        if (realm === undefined || realm === "poe2") {
          const clean = row.id.trim();
          if (clean.length > 0 && !ids.includes(clean)) {
            ids.push(clean);
          }
        }
      }
      if (ids.length > 0) {
        cnLeagues = ids;
      }
    }
  }

  return {
    staticCn,
    itemsCn,
    nonGemIntlBases,
    ...(instillsCn !== undefined ? { instillsCn } : {}),
    statPatch,
    ...(cnLeagues !== undefined ? { cnLeagues } : {}),
  };
}

export interface BuildWegameCnStatPatchOptions {
  readonly craftZhToBase?: Readonly<Record<string, string>> | undefined;
  readonly coveredStaticEnToCn?: ReadonlyMap<string, string> | undefined;
  readonly tradChars?: ReadonlySet<string> | undefined;
}

/**
 * Compiles the lightweight `wegame_cn_stat_patch.json.gz` SSOT payload combining:
 * - Official Trade2 CN/INTL 0/1-hash stat templates (`max_placeholders === 1`, zero `>=2 #`),
 * - PoE2 unique item CN/TW -> EN mappings (from PobTools-zh + Trade2 CN alignment) so offline
 *   environments without local `Data/poe2` still resolve ~99%+ of PoE2 unique names.
 */
export function buildWegameCnStatPatchDoc(
  patch: string,
  overlay: Trade2CnOverlay,
  zh: PobToolsZhPack,
  pob2Uniques: readonly Pob2UniqueItem[],
  excludeCnStatKeys?: ReadonlySet<string>,
  compactOptions: BuildWegameCnStatPatchOptions = {},
): WegameCnStatPatchDoc | null {
  if (overlay.statPatch === undefined) {
    return null;
  }

  const templatesMap = new Map<string, string>();
  let statCount = 0;
  let multilineCount = 0;
  for (const [cn, en] of Object.entries(overlay.statPatch.templates)) {
    if (excludeCnStatKeys?.has(cn)) {
      continue;
    }
    templatesMap.set(cn, en);
    statCount += 1;
    if (cn.includes("\n")) {
      multilineCount += 1;
    }
  }

  const baseUniqueMap = new Map<string, string>();
  const uniqueNames = new Set(pob2Uniques.map((u) => u.name.trim()).filter((n) => n.length > 0));
  const twUniques = zh.twUniques ?? {};
  const cnUniques = zh.cnUniques ?? {};

  // Populate TW first, then CN, then collision-safe official Trade2 CN unique alignment (CN wins).
  for (const [en, tw] of Object.entries(twUniques)) {
    if ((uniqueNames.size === 0 || uniqueNames.has(en)) && tw.length > 0) {
      baseUniqueMap.set(tw, en);
    }
  }
  for (const [en, cn] of Object.entries(cnUniques)) {
    if ((uniqueNames.size === 0 || uniqueNames.has(en)) && cn.length > 0) {
      baseUniqueMap.set(cn, en);
    }
  }
  const mergedUniques =
    overlay.itemsCn !== undefined
      ? mergeUniqueEnToCnSafe(
          Object.fromEntries(baseUniqueMap),
          overlay.itemsCn.uniqueEnToCn,
          uniqueNames,
        ).zhToUnique
      : baseUniqueMap;

  const fullStaticEnToCn = overlay.staticCn?.enToCn ?? new Map<string, string>();
  const compactStaticMap =
    compactOptions.coveredStaticEnToCn !== undefined
      ? pruneStaticEnToCnCoveredByCatalog(fullStaticEnToCn, compactOptions.coveredStaticEnToCn)
          .pruned
      : fullStaticEnToCn;
  const staticEnToCn = compactStaticMap.size > 0 ? Object.fromEntries(compactStaticMap) : undefined;

  const minimalBaseOverlay =
    overlay.itemsCn !== undefined && overlay.itemsCn.baseEnToCn.size > 0
      ? buildMinimalCnBaseOverlay(
          overlay.itemsCn.baseEnToCn,
          overlay.nonGemIntlBases ?? new Set<string>(),
          fullStaticEnToCn,
          compactOptions.craftZhToBase ?? {},
          compactOptions.tradChars ?? new Set<string>(),
          mergedUniques,
        )
      : new Map<string, string>();
  const baseEnToCn =
    minimalBaseOverlay.size > 0
      ? Object.fromEntries(
          [...minimalBaseOverlay.keys()].sort().map((k) => [k, minimalBaseOverlay.get(k) ?? ""]),
        )
      : undefined;

  return parseWithSchema(
    WegameCnStatPatchDocSchema,
    {
      schema_version: 1,
      patch,
      source:
        "Official Trade2 CN/INTL /api/trade2/data/{leagues,stats,items,static} + PobTools-zh (0/1-# only)",
      max_placeholders: 1,
      stat_count: statCount,
      multiline_count: multilineCount,
      rejected_multi_hash_count: overlay.statPatch.rejectedMultiHashCount,
      templates: Object.fromEntries(templatesMap),
      zh_to_unique: Object.fromEntries(
        [...mergedUniques.keys()].sort().map((k) => [k, mergedUniques.get(k) ?? ""]),
      ),
      ...(staticEnToCn !== undefined ? { static_en_to_cn: staticEnToCn } : {}),
      ...(baseEnToCn !== undefined ? { base_en_to_cn: baseEnToCn } : {}),
      ...(overlay.cnLeagues !== undefined && overlay.cnLeagues.length > 0
        ? { cn_leagues: [...overlay.cnLeagues] }
        : {}),
    },
    "wegame_cn_stat_patch.json",
  );
}
