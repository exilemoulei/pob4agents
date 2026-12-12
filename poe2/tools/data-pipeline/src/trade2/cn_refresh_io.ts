// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { parseJsonSafely } from "../guards.js";
import {
  parseWithSchema,
  Trade2ItemsDocSchema,
  Trade2LeaguesDocSchema,
  Trade2StatsDocSchema,
} from "../schemas.js";
import {
  isRecord,
  REALM_BASE_URLS,
  type Trade2ItemsDoc,
  type Trade2LeaguesDoc,
  type Trade2StatsDoc,
} from "../types.js";
import type { Trade2StaticDoc } from "./cn_items_alignment.js";
import { parseTrade2StaticDoc } from "./cn_overlay.js";
import {
  type FetchJsonOptions,
  type FetchJsonResult,
  fetchJson,
  makeDriftedItems,
  selectStatIdsFromIntl,
  trimItemsWithStats,
  trimLeagues,
  trimStats,
} from "./snapshot.js";

const RAW_ENDPOINTS = ["leagues", "static", "items", "stats"] as const;

export interface RawDualSourceTrade2Docs {
  readonly intlLeagues: Trade2LeaguesDoc;
  readonly cnLeagues: Trade2LeaguesDoc;
  readonly intlStatic: Trade2StaticDoc;
  readonly cnStatic: Trade2StaticDoc;
  readonly intlItems: Trade2ItemsDoc;
  readonly cnItems: Trade2ItemsDoc;
  readonly intlStats: Trade2StatsDoc;
  readonly cnStats: Trade2StatsDoc;
}

export interface FetchLiveCnDualSourceOptions {
  readonly timeoutMs?: number | undefined;
  readonly retries?: number | undefined;
  readonly backoffMs?: number | undefined;
  readonly saveRawDir?: string | undefined;
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  readonly fetcher?:
    | ((url: string, options?: number | FetchJsonOptions) => Promise<FetchJsonResult>)
    | undefined;
}

export interface ApplyCnTrade2RefreshOptions {
  readonly docs: RawDualSourceTrade2Docs;
  readonly assetsDataDir: string;
  readonly trade2MetaDir?: string | undefined;
  readonly zhDir?: string | undefined;
  readonly patch?: string | undefined;
  readonly write?: boolean | undefined;
  readonly bundleBudgetBytes?: number | undefined;
}

export interface CnTrade2RefreshReport {
  readonly patch: string;
  readonly wroteFiles: boolean;
  readonly leagues: {
    readonly intl: readonly string[];
    readonly cn: readonly string[];
  };
  readonly static: {
    readonly intlCount: number;
    readonly cnCount: number;
    readonly alignedCount: number;
    readonly prunedCatalogCount: number;
    readonly unmatchedIntlCount: number;
    readonly unmatchedCnCount: number;
    readonly cnCollisionCount: number;
    readonly dntSkippedCount: number;
  };
  readonly stats: {
    readonly intlUniqueIds: number;
    readonly cnUniqueIds: number;
    readonly idOverlapCount: number;
    readonly alignedTemplates: number;
    readonly mergedTemplatesTotal: number;
    readonly addedTemplatesVsBaseline: number;
    readonly preservedLegacyTemplates: number;
    readonly multilineCount: number;
    readonly rejectedMultiHashCount: number;
    readonly rejectedHashMismatchCount: number;
    readonly rejectedLiteralShadowCount: number;
    readonly rejectedAmbiguousCount: number;
    readonly rejectedPolarityConflictCount: number;
    readonly unmatchedIntlCount: number;
    readonly unmatchedCnCount: number;
  };
  readonly items: {
    readonly intlBaseCount: number;
    readonly cnBaseCount: number;
    readonly alignedBaseCount: number;
    readonly anchorBaseAligned: number;
    readonly derivedBaseAligned: number;
    readonly unmatchedIntlBaseCount: number;
    readonly unmatchedCnBaseCount: number;
    readonly ambiguousBaseCount: number;
    readonly intlUniqueCount: number;
    readonly cnUniqueCount: number;
    readonly alignedUniqueCount: number;
    readonly anchorUniqueAligned: number;
    readonly singletonUniqueAligned: number;
    readonly singletonAlignedPairs: ReadonlyArray<{
      readonly en: string;
      readonly cn: string;
      readonly base: string;
    }>;
    readonly eliminationUniqueAligned: number;
    readonly unmatchedIntlUniqueCount: number;
    readonly unmatchedCnUniqueCount: number;
    readonly ambiguousUniqueCount: number;
    readonly skippedPlaceholderCount: number;
    readonly addedBasesVsBaseline: number;
    readonly addedUniquesVsBaseline: number;
  };
  readonly instills: {
    readonly totalCatalogInstills: number;
    readonly alignedFromLiveCn: number;
    readonly cnCoveredBefore: number;
    readonly cnCoveredAfter: number;
    readonly addedVsBaseline: number;
    readonly duplicateZhCnCount: number;
  };
  readonly runes: {
    readonly totalRunes: number;
    readonly cnCoveredBefore: number;
    readonly cnCoveredAfter: number;
    readonly addedVsBaseline: number;
  };
  readonly totalAssetsDataBytes: number;
  readonly budgetBytes: number;
  readonly writtenFiles: readonly string[];
}

function normalizeLeaguesDoc(raw: unknown, label: string): Trade2LeaguesDoc {
  const validated = parseWithSchema(Trade2LeaguesDocSchema, raw, label);
  return {
    result: validated.result.map((item) => ({
      id: item.id,
      ...(item.realm !== undefined ? { realm: item.realm } : {}),
      ...(item.text !== undefined ? { text: item.text } : {}),
    })),
  };
}

function normalizeItemsDoc(raw: unknown, label: string): Trade2ItemsDoc {
  const validated = parseWithSchema(Trade2ItemsDocSchema, raw, label);
  return {
    result: validated.result.map((grp) => ({
      id: grp.id,
      label: grp.label,
      entries: grp.entries.map((entry) => ({
        type: entry.type,
        ...(entry.text !== undefined ? { text: entry.text } : {}),
        ...(entry.name !== undefined ? { name: entry.name } : {}),
        ...(entry.flags?.unique === true ? { flags: { unique: true } } : {}),
      })),
    })),
  };
}

export function parseRawDualSourceDocs(raws: {
  readonly intlLeagues: unknown;
  readonly cnLeagues: unknown;
  readonly intlStatic: unknown;
  readonly cnStatic: unknown;
  readonly intlItems: unknown;
  readonly cnItems: unknown;
  readonly intlStats: unknown;
  readonly cnStats: unknown;
}): RawDualSourceTrade2Docs {
  return {
    intlLeagues: normalizeLeaguesDoc(raws.intlLeagues, "intl_leagues.json"),
    cnLeagues: normalizeLeaguesDoc(raws.cnLeagues, "cn_leagues.json"),
    intlStatic: parseTrade2StaticDoc(raws.intlStatic),
    cnStatic: parseTrade2StaticDoc(raws.cnStatic),
    intlItems: normalizeItemsDoc(raws.intlItems, "intl_items.json"),
    cnItems: normalizeItemsDoc(raws.cnItems, "cn_items.json"),
    intlStats: parseWithSchema(Trade2StatsDocSchema, raws.intlStats, "intl_stats.json"),
    cnStats: parseWithSchema(Trade2StatsDocSchema, raws.cnStats, "cn_stats.json"),
  };
}

export function loadRawDualSourceTrade2Dir(rawDir: string): RawDualSourceTrade2Docs {
  const absDir = path.resolve(rawDir);
  const readOne = (name: string): unknown => {
    const filePath = path.join(absDir, name);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error(`Missing required Trade2 dual-source snapshot file: '${filePath}'`);
    }
    return parseJsonSafely(fs.readFileSync(filePath, "utf8"), filePath);
  };
  return parseRawDualSourceDocs({
    intlLeagues: readOne("intl_leagues.json"),
    cnLeagues: readOne("cn_leagues.json"),
    intlStatic: readOne("intl_static.json"),
    cnStatic: readOne("cn_static.json"),
    intlItems: readOne("intl_items.json"),
    cnItems: readOne("cn_items.json"),
    intlStats: readOne("intl_stats.json"),
    cnStats: readOne("cn_stats.json"),
  });
}

function isRetryableFetchStatus(status: number): boolean {
  return status === 0 || status === 429 || status >= 500;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function fetchEndpointWithRetry(
  url: string,
  fetcher: (url: string, options?: number | FetchJsonOptions) => Promise<FetchJsonResult>,
  timeoutMs: number,
  retries: number,
  backoffMs: number,
  sleepFn: (ms: number) => Promise<void>,
): Promise<unknown> {
  let lastReason = "unknown error";
  let attemptsMade = 0;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    attemptsMade = attempt + 1;
    const res = await fetcher(url, { timeoutMs });
    if (res.ok && res.data !== null) {
      return res.data;
    }
    lastReason = res.error ?? `HTTP ${res.status}`;
    if (!isRetryableFetchStatus(res.status)) {
      throw new Error(
        `Failed to fetch '${url}' with non-retryable HTTP ${res.status}: ${lastReason}`,
      );
    }
    if (attempt < retries && backoffMs > 0) {
      await sleepFn(backoffMs * (attempt + 1));
    }
  }
  throw new Error(`Failed to fetch '${url}' after ${attemptsMade} attempt(s): ${lastReason}`);
}

export async function fetchLiveCnDualSourceSnapshots(
  options: FetchLiveCnDualSourceOptions = {},
): Promise<RawDualSourceTrade2Docs> {
  const fetcher = options.fetcher ?? fetchJson;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const retries = options.retries ?? 2;
  const backoffMs = options.backoffMs ?? 250;
  const sleepFn = options.sleep ?? defaultSleep;
  const fetched = new Map<string, unknown>();

  for (const realm of ["intl", "cn"] as const) {
    const base = REALM_BASE_URLS[realm];
    for (const ep of RAW_ENDPOINTS) {
      const url = `${base}/api/trade2/data/${ep}`;
      const data = await fetchEndpointWithRetry(
        url,
        fetcher,
        timeoutMs,
        retries,
        backoffMs,
        sleepFn,
      );
      fetched.set(`${realm}_${ep}`, data);
    }
  }

  const parsed = parseRawDualSourceDocs({
    intlLeagues: fetched.get("intl_leagues"),
    cnLeagues: fetched.get("cn_leagues"),
    intlStatic: fetched.get("intl_static"),
    cnStatic: fetched.get("cn_static"),
    intlItems: fetched.get("intl_items"),
    cnItems: fetched.get("cn_items"),
    intlStats: fetched.get("intl_stats"),
    cnStats: fetched.get("cn_stats"),
  });

  if (options.saveRawDir !== undefined && options.saveRawDir.trim().length > 0) {
    const absSave = path.resolve(options.saveRawDir);
    fs.mkdirSync(absSave, { recursive: true });
    for (const [key, payload] of fetched) {
      writeJsonAtomic(path.join(absSave, `${key}.json`), payload);
    }
  }

  return parsed;
}

const WIN32_RETRYABLE_RENAME_CODES: ReadonlySet<string> = new Set(["EBUSY", "EPERM", "EACCES"]);

function sleepSyncMs(ms: number): void {
  const sab = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(sab), 0, 0, ms);
}

function getErrnoCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null || !("code" in err)) {
    return undefined;
  }
  const code = Reflect.get(err, "code");
  return typeof code === "string" ? code : undefined;
}

function renameWithWin32Backoff(tmpPath: string, targetPath: string): void {
  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      fs.renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = getErrnoCode(err);
      if (
        attempt < maxAttempts - 1 &&
        code !== undefined &&
        WIN32_RETRYABLE_RENAME_CODES.has(code)
      ) {
        sleepSyncMs(20 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}`;
  let renamed = false;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    renameWithWin32Backoff(tmp, filePath);
    renamed = true;
  } finally {
    if (!renamed) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // Ignore best-effort tmp cleanup errors.
      }
    }
  }
}

export function writeCnTrade2MetaFixtures(
  trade2MetaDir: string,
  docs: RawDualSourceTrade2Docs,
): string[] {
  const absMeta = path.resolve(trade2MetaDir);
  const driftDir = path.join(absMeta, "drifted_1_0");
  const { keepIds, driftRemoveIds } = selectStatIdsFromIntl(docs.intlStats);
  const cnLeaguesTrimmed = trimLeagues(docs.cnLeagues);
  const cnItemsTrimmed = trimItemsWithStats(docs.cnItems).doc;
  const cnStatsTrimmed = trimStats(docs.cnStats, keepIds);
  const cnItemsDrifted = makeDriftedItems(cnItemsTrimmed);
  const cnStatsDrifted = trimStats(docs.cnStats, keepIds, driftRemoveIds);

  const metaWrites: ReadonlyArray<readonly [string, unknown]> = [
    [path.join(absMeta, "cn_leagues.json"), cnLeaguesTrimmed],
    [path.join(absMeta, "cn_items.json"), cnItemsTrimmed],
    [path.join(absMeta, "cn_stats.json"), cnStatsTrimmed],
    [path.join(driftDir, "cn_leagues.json"), cnLeaguesTrimmed],
    [path.join(driftDir, "cn_items.json"), cnItemsDrifted],
    [path.join(driftDir, "cn_stats.json"), cnStatsDrifted],
  ];
  const written: string[] = [];
  for (const [fp, payload] of metaWrites) {
    if (isRecord(payload)) {
      writeJsonAtomic(fp, payload);
      written.push(fp);
    }
  }
  return written;
}
