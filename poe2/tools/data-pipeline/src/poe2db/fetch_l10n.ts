#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { syncAssetsManifestForDataDir } from "../assets/assets_manifest.js";
import { assertSafeOutDir, resolveDefaultSsotDataDir } from "../assets/emit_ssot.js";
import { deterministicGzip, writeGzipAtomic } from "../assets/gzip_io.js";
import { WegameRunesGemsDocSchema } from "../common/schemas.js";
import { parseJsonSafely, TOTAL_BUNDLE_BUDGET_BYTES } from "../guards.js";
import {
  assertMinimumEntries,
  extractPoe2dbEntityMap,
  extractPoe2dbSingleItemTitleZh,
  mergeEntityMaps,
  normalizePoe2dbSlugKey,
  type Poe2dbEntityKind,
  sanitizeDiagnosticText,
} from "./html_parser.js";
import {
  type FetchHtmlOptions,
  type FetchHtmlResult,
  fetchHtmlWithProxy,
  InvalidArgsError,
} from "./http_client.js";
import {
  applyPoe2dbOverlayToReferenceBundle,
  applyPoe2dbOverlayToWegameRunesGems,
  Poe2ReferenceBundleDocSchema,
  type ReferenceOverlayStats,
  resolvePoe2dbSinglePageSlug,
  stripUniqueSlugPrefix,
  type WegameOverlayStats,
} from "./l10n_overlay.js";

export const POE2DB_BASE_URL = "https://poe2db.tw";
const MAX_SINGLE_PAGE_FALLBACKS = 20;

interface PageSpec {
  readonly locale: "cn" | "tw";
  readonly slug: string;
  readonly kind: Poe2dbEntityKind;
  readonly minEntries: number;
}

const INDEX_PAGES: readonly PageSpec[] = [
  { locale: "cn", slug: "Skill_Gems", kind: "gem", minEntries: 200 },
  { locale: "cn", slug: "Support_Gems", kind: "gem", minEntries: 300 },
  { locale: "cn", slug: "Spirit_Gems", kind: "gem", minEntries: 30 },
  { locale: "cn", slug: "Gem", kind: "gem", minEntries: 500 },
  { locale: "cn", slug: "Augment", kind: "augment", minEntries: 100 },
  { locale: "cn", slug: "Rune", kind: "augment", minEntries: 50 },
  { locale: "cn", slug: "Soul_Core", kind: "augment", minEntries: 20 },
  { locale: "cn", slug: "Idol", kind: "augment", minEntries: 10 },
  { locale: "cn", slug: "Ascendancy_class", kind: "passive", minEntries: 200 },
  { locale: "cn", slug: "Keystone", kind: "passive", minEntries: 30 },
  { locale: "cn", slug: "Unique_item", kind: "unique", minEntries: 400 },
  { locale: "tw", slug: "Skill_Gems", kind: "gem", minEntries: 200 },
  { locale: "tw", slug: "Support_Gems", kind: "gem", minEntries: 300 },
  { locale: "tw", slug: "Spirit_Gems", kind: "gem", minEntries: 30 },
  { locale: "tw", slug: "Gem", kind: "gem", minEntries: 500 },
  { locale: "tw", slug: "Augment", kind: "augment", minEntries: 100 },
  { locale: "tw", slug: "Rune", kind: "augment", minEntries: 50 },
  { locale: "tw", slug: "Soul_Core", kind: "augment", minEntries: 20 },
  { locale: "tw", slug: "Idol", kind: "augment", minEntries: 10 },
] as const;

export type HtmlFetcher = (url: string, options?: FetchHtmlOptions) => Promise<FetchHtmlResult>;

export interface SyncPoe2dbL10nOptions {
  readonly dataDir: string;
  readonly baseUrl?: string | undefined;
  readonly proxyUrl?: string | undefined;
  readonly dryRun?: boolean | undefined;
  readonly budgetBytes?: number | undefined;
  readonly fetchHtml?: HtmlFetcher | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

export interface SyncPoe2dbL10nResult {
  readonly dryRun: boolean;
  readonly dataDir: string;
  readonly wegame: WegameOverlayStats;
  readonly reference: ReferenceOverlayStats;
  readonly singlePageFallbacksFetched: number;
  readonly totalDataDirBytes: number;
  readonly budgetBytes: number;
  readonly writtenFiles: readonly string[];
}

function readGzipJsonFile(filePath: string): unknown {
  const gzBuf = fs.readFileSync(filePath);
  const text = gunzipSync(gzBuf).toString("utf8");
  return parseJsonSafely(text, path.basename(filePath));
}

function computeTotalDataDirBytesWithOverrides(
  dataDir: string,
  overrides: ReadonlyMap<string, number>,
): number {
  let total = 0;
  for (const entry of fs.readdirSync(dataDir, { withFileTypes: true })) {
    if (!entry.isFile()) {
      continue;
    }
    const overrideSize = overrides.get(entry.name);
    if (overrideSize !== undefined) {
      total += overrideSize;
    } else {
      total += fs.statSync(path.join(dataDir, entry.name)).size;
    }
  }
  for (const [name, size] of overrides) {
    if (!fs.existsSync(path.join(dataDir, name))) {
      total += size;
    }
  }
  return total;
}

async function fetchRequiredPage(
  fetchHtml: HtmlFetcher,
  baseUrl: string,
  spec: PageSpec,
  fetchOpts: FetchHtmlOptions,
): Promise<ReadonlyMap<string, string>> {
  const url = `${baseUrl}/${spec.locale}/${spec.slug}`;
  const res = await fetchHtml(url, fetchOpts);
  if (res.status !== 200) {
    throw new Error(
      `PoE2DB fetch failed for '${spec.locale}/${spec.slug}': unexpected HTTP ${res.status}.`,
    );
  }
  const map = extractPoe2dbEntityMap(res.html, spec.kind);
  assertMinimumEntries(map, spec.minEntries, `${spec.locale}/${spec.slug}`);
  return map;
}

/**
 * Fetches PoE2 1.0 CN/TW entity names from `poe2db.tw` and fills ONLY missing localizations
 * in `wegame_runes_gems.json.gz` and `poe2db_reference.json.gz` (never touching Trade2 CN
 * stat/craft/instill artifacts).
 */
export async function syncPoe2dbL10n(
  options: SyncPoe2dbL10nOptions,
): Promise<SyncPoe2dbL10nResult> {
  assertSafeOutDir(options.dataDir);
  const absDataDir = path.resolve(options.dataDir);
  const baseUrl = (options.baseUrl ?? POE2DB_BASE_URL).replace(/\/+$/, "");
  const dryRun = options.dryRun === true;
  const budgetBytes = options.budgetBytes ?? TOTAL_BUNDLE_BUDGET_BYTES;
  const fetchHtml = options.fetchHtml ?? fetchHtmlWithProxy;
  const fetchOpts: FetchHtmlOptions = {
    ...(options.proxyUrl !== undefined ? { proxyUrl: options.proxyUrl } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
  };

  const wegamePath = path.join(absDataDir, "wegame_runes_gems.json.gz");
  const refPath = path.join(absDataDir, "poe2db_reference.json.gz");
  const existingWegame = WegameRunesGemsDocSchema.parse(readGzipJsonFile(wegamePath));
  const existingRef = Poe2ReferenceBundleDocSchema.parse(readGzipJsonFile(refPath));

  const pageMaps = new Map<string, ReadonlyMap<string, string>>();
  const fetchedResults = await Promise.all(
    INDEX_PAGES.map(async (spec) => {
      const map = await fetchRequiredPage(fetchHtml, baseUrl, spec, fetchOpts);
      return [`${spec.locale}/${spec.slug}`, map] as const;
    }),
  );
  for (const [key, map] of fetchedResults) {
    pageMaps.set(key, map);
  }

  const getMap = (key: string): ReadonlyMap<string, string> => pageMaps.get(key) ?? new Map();

  const gemsCn = mergeEntityMaps(
    getMap("cn/Skill_Gems"),
    getMap("cn/Support_Gems"),
    getMap("cn/Spirit_Gems"),
    getMap("cn/Gem"),
  );
  const gemsTw = mergeEntityMaps(
    getMap("tw/Skill_Gems"),
    getMap("tw/Support_Gems"),
    getMap("tw/Spirit_Gems"),
    getMap("tw/Gem"),
  );
  const runesCn = mergeEntityMaps(
    getMap("cn/Augment"),
    getMap("cn/Rune"),
    getMap("cn/Soul_Core"),
    getMap("cn/Idol"),
  );
  const runesTw = mergeEntityMaps(
    getMap("tw/Augment"),
    getMap("tw/Rune"),
    getMap("tw/Soul_Core"),
    getMap("tw/Idol"),
  );
  const ascendancyCn = getMap("cn/Ascendancy_class");
  const keystoneCn = getMap("cn/Keystone");
  const uniqueCn = getMap("cn/Unique_item");

  const wegameOverlayRes = applyPoe2dbOverlayToWegameRunesGems(existingWegame, {
    gemsCn,
    gemsTw,
    runesCn,
    runesTw,
  });

  const baseFallbackCn = mergeEntityMaps(gemsCn, runesCn, keystoneCn);
  const singlePageFallbackMap = new Map<string, string>();
  let singlePageFallbacksFetched = 0;

  for (const entry of existingRef.entries) {
    if (entry.kind !== "unique") {
      continue;
    }
    if (entry.nameZh !== undefined && entry.nameZh.trim().length > 0) {
      continue;
    }
    const nameKey = normalizePoe2dbSlugKey(entry.name);
    const slugKey = normalizePoe2dbSlugKey(stripUniqueSlugPrefix(entry.slug));
    if (
      uniqueCn.has(nameKey) ||
      uniqueCn.has(slugKey) ||
      baseFallbackCn.has(nameKey) ||
      baseFallbackCn.has(slugKey)
    ) {
      continue;
    }
    if (singlePageFallbacksFetched >= MAX_SINGLE_PAGE_FALLBACKS) {
      break;
    }
    singlePageFallbacksFetched += 1;
    const pageSlug = resolvePoe2dbSinglePageSlug(entry);
    const res = await fetchHtml(`${baseUrl}/cn/${encodeURIComponent(pageSlug)}`, fetchOpts);
    if (res.status === 200) {
      let isCnPath = false;
      try {
        isCnPath = new URL(res.finalUrl).pathname.toLowerCase().startsWith("/cn/");
      } catch {
        isCnPath = false;
      }
      if (isCnPath) {
        const titleZh = extractPoe2dbSingleItemTitleZh(res.html);
        if (titleZh !== null) {
          singlePageFallbackMap.set(slugKey, titleZh);
        }
      }
    }
  }

  const refOverlayRes = applyPoe2dbOverlayToReferenceBundle(existingRef, {
    ascendancyCn,
    keystoneCn,
    uniqueCn,
    fallbackCn: mergeEntityMaps(baseFallbackCn, singlePageFallbackMap),
  });

  // Fail-closed 1.50 MiB total assets/data budget verification BEFORE touching disk.
  const stagedWegame = deterministicGzip(wegameOverlayRes.doc);
  const stagedRef = deterministicGzip(refOverlayRes.bundle);
  const overrides = new Map<string, number>([
    ["wegame_runes_gems.json.gz", stagedWegame.gzBuffer.byteLength],
    ["poe2db_reference.json.gz", stagedRef.gzBuffer.byteLength],
  ]);
  const totalDataDirBytes = computeTotalDataDirBytesWithOverrides(absDataDir, overrides);
  if (totalDataDirBytes > budgetBytes) {
    throw new Error(
      `BLOCK_FATAL: assets/data total size ${totalDataDirBytes} bytes exceeds hard budget ${budgetBytes} bytes (1.50 MiB).`,
    );
  }

  const writtenFiles: string[] = [];
  if (!dryRun) {
    writeGzipAtomic(wegamePath, wegameOverlayRes.doc);
    writtenFiles.push(wegamePath);
    writeGzipAtomic(refPath, refOverlayRes.bundle);
    writtenFiles.push(refPath);

    const syncedManifest = syncAssetsManifestForDataDir(absDataDir);
    if (syncedManifest !== null) {
      writtenFiles.push(syncedManifest.manifestPath);
    }
  }

  return {
    dryRun,
    dataDir: absDataDir,
    wegame: wegameOverlayRes.stats,
    reference: refOverlayRes.stats,
    singlePageFallbacksFetched,
    totalDataDirBytes,
    budgetBytes,
    writtenFiles,
  };
}

export interface ParsedSyncPoe2dbCliArgs {
  readonly help: boolean;
  readonly json: boolean;
  readonly dryRun: boolean;
  readonly dataDir: string;
  readonly proxyUrl?: string | undefined;
}

export function parseSyncPoe2dbCliArgs(argv: readonly string[]): ParsedSyncPoe2dbCliArgs {
  let help = false;
  let json = false;
  let dryRun = false;
  let dataDir: string | undefined;
  let proxyUrl: string | undefined;
  const seenFlags = new Set<string>();

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined || arg === "--") {
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--json") {
      if (seenFlags.has("--json")) {
        throw new InvalidArgsError("Duplicate flag: --json");
      }
      seenFlags.add("--json");
      json = true;
    } else if (arg === "--dry-run") {
      if (seenFlags.has("--dry-run")) {
        throw new InvalidArgsError("Duplicate flag: --dry-run");
      }
      seenFlags.add("--dry-run");
      dryRun = true;
    } else if (arg === "--data-dir") {
      if (seenFlags.has("--data-dir")) {
        throw new InvalidArgsError("Duplicate flag: --data-dir");
      }
      seenFlags.add("--data-dir");
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("-")) {
        throw new InvalidArgsError("--data-dir requires a directory path value.");
      }
      dataDir = val;
      i += 1;
    } else if (arg === "--proxy") {
      if (seenFlags.has("--proxy")) {
        throw new InvalidArgsError("Duplicate flag: --proxy");
      }
      seenFlags.add("--proxy");
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("-")) {
        throw new InvalidArgsError("--proxy requires a proxy URL value.");
      }
      proxyUrl = val;
      i += 1;
    } else if (arg.startsWith("-")) {
      throw new InvalidArgsError(`Unknown flag: ${sanitizeDiagnosticText(arg, 64)}`);
    } else {
      throw new InvalidArgsError(
        `Unexpected positional argument: ${sanitizeDiagnosticText(arg, 64)}`,
      );
    }
  }

  return {
    help,
    json,
    dryRun,
    dataDir: dataDir ?? resolveDefaultSsotDataDir(),
    ...(proxyUrl !== undefined ? { proxyUrl } : {}),
  };
}

export async function runSyncPoe2dbCli(
  argv: readonly string[],
  fetchHtml: HtmlFetcher = fetchHtmlWithProxy,
): Promise<number> {
  let parsed: ParsedSyncPoe2dbCliArgs;
  try {
    parsed = parseSyncPoe2dbCliArgs(argv);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`sync-poe2db-l10n argument error: ${sanitizeDiagnosticText(msg, 240)}`);
    return 1;
  }

  if (parsed.help) {
    console.log(
      [
        "Usage: sync-poe2db-l10n [--data-dir <dir>] [--proxy <url>] [--dry-run] [--json]",
        "  Fills ONLY missing zh_cn/zh_tw in wegame_runes_gems.json.gz and missing nameZh",
        "  in poe2db_reference.json.gz from poe2db.tw, then syncs assets/manifest.json.",
      ].join("\n"),
    );
    return 0;
  }

  try {
    const res = await syncPoe2dbL10n({
      dataDir: parsed.dataDir,
      dryRun: parsed.dryRun,
      fetchHtml,
      ...(parsed.proxyUrl !== undefined ? { proxyUrl: parsed.proxyUrl } : {}),
    });
    if (parsed.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(
        `POE2DB L10N SYNC (${res.dryRun ? "dry-run" : "written"}): ` +
          `gemsCN ${res.wegame.gemsBeforeEmptyCn}->${res.wegame.gemsAfterEmptyCn} (+${res.wegame.gemsFilledCn}), ` +
          `gemsTW ${res.wegame.gemsBeforeEmptyTw}->${res.wegame.gemsAfterEmptyTw} (+${res.wegame.gemsFilledTw}), ` +
          `runesCN ${res.wegame.runesBeforeEmptyCn}->${res.wegame.runesAfterEmptyCn} (+${res.wegame.runesFilledCn}), ` +
          `refMissing ${res.reference.beforeMissingZh}->${res.reference.afterMissingZh} (+${res.reference.filledZh}), ` +
          `dataBytes=${res.totalDataDirBytes}/${res.budgetBytes}`,
      );
    }
    return 0;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`sync-poe2db-l10n error: ${sanitizeDiagnosticText(msg, 240)}`);
    return err instanceof InvalidArgsError ? 1 : 2;
  }
}

const isMainEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  runSyncPoe2dbCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`sync-poe2db-l10n fatal: ${sanitizeDiagnosticText(msg, 240)}`);
      process.exitCode = 2;
    });
}
