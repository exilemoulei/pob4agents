// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { AppError, EXIT_CODES, readOptionalString, stripUtf8Bom } from "@pob4agents/core";
import { findUpDir, resolveRealExecPath } from "@pob4agents/lua-bridge";
import type { RawTrade2RealmDocs, Trade2Realm } from "@pob4agents/schema";
import { resolveCacheDir } from "@pob4agents/updater";
import { createNetHttpClient, isOfflineEnv, type NetHttpClient } from "../http/net_http.js";
import { isRecord } from "../shared/guards.js";
import { alignTrade2MetaItems, safeRecordFromMap } from "./item_localize.js";
import { TRADE2_REALM_HOSTS } from "./securable.js";

export const TRADE2_META_TTL_MS = 24 * 60 * 60 * 1000;
const EXCLUDED_DEFAULT_LEAGUE_RE =
  /(?:\b(?:standard|hardcore|hc|ssf|ruthless)\b|solo\s+self[- ]found|標準模式|标准模式|專家|专家|永久|孤狼|独狼|自力|無情|无情)/iu;

export type { RawTrade2RealmDocs };

export interface LoadedTrade2MetaBundle {
  readonly realm: Trade2Realm;
  readonly targetDocs: RawTrade2RealmDocs;
  readonly intlDocs: RawTrade2RealmDocs;
  readonly league: string;
  readonly source: "fixture" | "cache" | "live" | "stale_cache";
  readonly statTextById: ReadonlyMap<string, string>;
  readonly intlStatTextById: ReadonlyMap<string, string>;
  readonly uniqueEnToLocal: Readonly<Record<string, string>>;
  readonly baseEnToLocal: Readonly<Record<string, string>>;
}

export interface LoadTrade2MetaOptions {
  readonly fixtureDir?: string | undefined;
  readonly cacheDir?: string | undefined;
  readonly offline?: boolean | undefined;
  readonly refresh?: boolean | undefined;
  readonly client?: NetHttpClient | undefined;
  readonly env?: Readonly<NodeJS.ProcessEnv> | undefined;
  readonly nowMs?: number | undefined;
}

const TRADE2_META_MARKER = "intl_stats.json";
/** The checkout's Trade2 metadata snapshot, relative to the `poe2/` workspace root. */
export const REPO_TRADE2_META_REL = path.join("tools", "data-pipeline", "fixtures", "trade2_meta");

export interface Trade2MetaDirOptions {
  readonly fixtureDir?: string | undefined;
  readonly assetsDir?: string | undefined;
  readonly execPath?: string | undefined;
  readonly env?: Readonly<NodeJS.ProcessEnv> | undefined;
  readonly cwd?: string | undefined;
  /** Directories to walk up from for a checkout snapshot; default `[cwd]`. */
  readonly anchors?: readonly string[] | undefined;
}

/**
 * A packaged snapshot: `<assetsDir or POB2_ASSETS_DIR>/trade2_meta` first, as the explicit choice,
 * then `assets/ssot/trade2_meta` beside the executable or one level above it.
 */
export function findPackagedTrade2MetaDir(options: Trade2MetaDirOptions = {}): string | undefined {
  const env = options.env ?? process.env;
  const candidates: string[] = [];
  const assetsDir = options.assetsDir?.trim() || env.POB2_ASSETS_DIR?.trim();
  if (assetsDir !== undefined && assetsDir.length > 0) {
    candidates.push(path.join(path.resolve(assetsDir), "trade2_meta"));
  }
  const execDir = path.dirname(resolveRealExecPath(options.execPath));
  candidates.push(
    path.join(execDir, "assets", "ssot", "trade2_meta"),
    path.resolve(execDir, "..", "assets", "ssot", "trade2_meta"),
  );
  return candidates.find((dir) => fs.existsSync(path.join(dir, TRADE2_META_MARKER)));
}

/** The checkout snapshot, found by walking up from each anchor. */
export function findRepoTrade2MetaDir(anchors: readonly string[]): string | undefined {
  const root = findUpDir(path.join(REPO_TRADE2_META_REL, TRADE2_META_MARKER), [...anchors]);
  return root === undefined ? undefined : path.join(root, REPO_TRADE2_META_REL);
}

/**
 * The Trade2 metadata directory: an explicit `fixtureDir` or `POB2_META_FIXTURE_DIR` (null when
 * it does not exist), else a packaged snapshot, else the checkout's.
 */
export function resolveTrade2MetaFixtureDir(options: Trade2MetaDirOptions = {}): string | null {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const explicit = options.fixtureDir?.trim() || env.POB2_META_FIXTURE_DIR?.trim();
  if (explicit !== undefined && explicit.length > 0) {
    const resolved = path.resolve(cwd, explicit);
    return fs.existsSync(resolved) ? resolved : null;
  }
  return (
    findPackagedTrade2MetaDir(options) ?? findRepoTrade2MetaDir(options.anchors ?? [cwd]) ?? null
  );
}

export function pickCurrentSoftcoreLeague(leaguesDoc: unknown): string {
  if (!isRecord(leaguesDoc) || !Array.isArray(leaguesDoc.result)) {
    return "Standard";
  }
  const candidates: Array<{ readonly id: string; readonly text?: string | undefined }> = [];
  for (const row of leaguesDoc.result) {
    if (!isRecord(row)) {
      continue;
    }
    const id = readOptionalString(row, "id")?.trim();
    const text = readOptionalString(row, "text")?.trim();
    const realm = readOptionalString(row, "realm");
    if (id !== undefined && id.length > 0 && (realm === undefined || realm === "poe2")) {
      candidates.push({ id, ...(text !== undefined ? { text } : {}) });
    }
  }
  for (const entry of candidates) {
    const combined =
      entry.text !== undefined && entry.text.length > 0 ? `${entry.id} ${entry.text}` : entry.id;
    if (!EXCLUDED_DEFAULT_LEAGUE_RE.test(combined)) {
      return entry.id;
    }
  }
  return candidates[0]?.id ?? "Standard";
}

function indexStatsById(statsDoc: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!isRecord(statsDoc) || !Array.isArray(statsDoc.result)) {
    return out;
  }
  for (const grp of statsDoc.result) {
    if (!isRecord(grp) || !Array.isArray(grp.entries)) {
      continue;
    }
    for (const entry of grp.entries) {
      if (!isRecord(entry)) {
        continue;
      }
      const id = readOptionalString(entry, "id");
      const text = readOptionalString(entry, "text");
      if (id !== undefined && id.length > 0 && text !== undefined && !out.has(id)) {
        out.set(id, text);
      }
    }
  }
  return out;
}

/** A realm's `{realm}_{leagues,items,stats}.json` from a metadata directory; null if one is missing. */
export function readTrade2RealmDocs(
  fixtureDir: string,
  realm: Trade2Realm,
): RawTrade2RealmDocs | null {
  const leaguesPath = path.join(fixtureDir, `${realm}_leagues.json`);
  const itemsPath = path.join(fixtureDir, `${realm}_items.json`);
  const statsPath = path.join(fixtureDir, `${realm}_stats.json`);
  if (!fs.existsSync(leaguesPath) || !fs.existsSync(itemsPath) || !fs.existsSync(statsPath)) {
    return null;
  }
  return {
    leagues: JSON.parse(stripUtf8Bom(fs.readFileSync(leaguesPath, "utf8"))),
    items: JSON.parse(stripUtf8Bom(fs.readFileSync(itemsPath, "utf8"))),
    stats: JSON.parse(stripUtf8Bom(fs.readFileSync(statsPath, "utf8"))),
  };
}

async function fetchLiveJson(client: NetHttpClient, url: string): Promise<unknown> {
  const resp = await client.request({ method: "GET", url });
  if (resp.status >= 200 && resp.status < 300) {
    const payload: unknown = JSON.parse(resp.body.toString("utf8"));
    return payload;
  }
  throw new AppError(
    "POE2-IMPORT-ERROR",
    "ImportError",
    `HTTP ${resp.status} fetching ${client.redact(url)}`,
    { exitCode: EXIT_CODES.INVALID_ARGS, details: { status: resp.status } },
  );
}

function wrapMetaLoadError(realm: Trade2Realm, err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }
  return new AppError(
    "POE2-IMPORT-ERROR",
    "ImportError",
    `Failed to load Trade2 metadata for realm '${realm}': ${err instanceof Error ? err.message : String(err)}`,
    { exitCode: EXIT_CODES.INVALID_ARGS, cause: err },
  );
}

async function fetchOrLoadRealmDocs(
  realm: Trade2Realm,
  options: LoadTrade2MetaOptions,
): Promise<{
  readonly docs: RawTrade2RealmDocs;
  readonly source: "fixture" | "cache" | "live" | "stale_cache";
}> {
  const env = options.env ?? process.env;
  const offline = options.offline ?? options.client?.offline ?? isOfflineEnv(env);
  const explicitFixture =
    options.fixtureDir !== undefined || (env.POB2_META_FIXTURE_DIR ?? "").trim().length > 0;
  const fixtureDir = resolveTrade2MetaFixtureDir({ fixtureDir: options.fixtureDir, env });

  if ((explicitFixture || offline) && fixtureDir !== null) {
    const docs = readTrade2RealmDocs(fixtureDir, realm);
    if (docs !== null) {
      return { docs, source: "fixture" };
    }
  }

  const client =
    options.client ??
    createNetHttpClient({
      offline,
      cacheDir: options.cacheDir ?? resolveCacheDir(undefined, env),
      env,
    });
  const base = TRADE2_REALM_HOSTS[realm];

  const [leaguesRes, itemsRes, statsRes] = await Promise.allSettled([
    fetchLiveJson(client, `${base}/api/trade2/data/leagues`),
    client.getCachedJson({
      url: `${base}/api/trade2/data/items`,
      cacheKey: `trade2_meta_${realm}_items`,
      ttlMs: TRADE2_META_TTL_MS,
      forceRefresh: options.refresh,
      nowMs: options.nowMs,
    }),
    client.getCachedJson({
      url: `${base}/api/trade2/data/stats`,
      cacheKey: `trade2_meta_${realm}_stats`,
      ttlMs: TRADE2_META_TTL_MS,
      forceRefresh: options.refresh,
      nowMs: options.nowMs,
    }),
  ]);

  if (
    leaguesRes.status === "fulfilled" &&
    itemsRes.status === "fulfilled" &&
    statsRes.status === "fulfilled"
  ) {
    const anyStale = itemsRes.value.stale || statsRes.value.stale;
    const allCache = itemsRes.value.fromCache && statsRes.value.fromCache;
    return {
      docs: {
        leagues: leaguesRes.value,
        items: itemsRes.value.data,
        stats: statsRes.value.data,
      },
      source: anyStale ? "stale_cache" : allCache ? "cache" : "live",
    };
  }

  const firstErr: unknown =
    leaguesRes.status === "rejected"
      ? leaguesRes.reason
      : itemsRes.status === "rejected"
        ? itemsRes.reason
        : statsRes.status === "rejected"
          ? statsRes.reason
          : new Error("Unknown Trade2 metadata error");

  // Graceful fallback to repo bundled fixtures if available
  const fixtureDocs = fixtureDir !== null ? readTrade2RealmDocs(fixtureDir, realm) : null;
  if (fixtureDocs !== null) {
    return {
      docs: {
        leagues: leaguesRes.status === "fulfilled" ? leaguesRes.value : fixtureDocs.leagues,
        items: itemsRes.status === "fulfilled" ? itemsRes.value.data : fixtureDocs.items,
        stats: statsRes.status === "fulfilled" ? statsRes.value.data : fixtureDocs.stats,
      },
      source: "fixture",
    };
  }

  throw wrapMetaLoadError(realm, firstErr);
}

/**
 * 3-realm Trade2 metadata store (`leagues` always live without disk cache + 24h TTL atomic cache
 * for `items`/`stats` + bundled fixture fallback + English fallback).
 * Returns `RawTrade2RealmDocs` directly consumable by `@pob4agents/solvers`'s `resolveRealmMetaBundle`.
 */
export async function loadTrade2MetaBundle(
  realm: Trade2Realm,
  options: LoadTrade2MetaOptions = {},
): Promise<LoadedTrade2MetaBundle> {
  const intlLoaded = await fetchOrLoadRealmDocs("intl", options);
  const targetLoaded = realm === "intl" ? intlLoaded : await fetchOrLoadRealmDocs(realm, options);

  const intlStatTextById = indexStatsById(intlLoaded.docs.stats);
  const statTextById =
    realm === "intl" ? intlStatTextById : indexStatsById(targetLoaded.docs.stats);

  const aligned = alignTrade2MetaItems(
    intlLoaded.docs.items,
    realm === "intl" ? intlLoaded.docs.items : targetLoaded.docs.items,
  );
  const baseEnToLocal = safeRecordFromMap(aligned.baseEnToLocal);
  const uniqueEnToLocal = safeRecordFromMap(aligned.uniqueEnToLocal);

  return {
    realm,
    targetDocs: targetLoaded.docs,
    intlDocs: intlLoaded.docs,
    league: pickCurrentSoftcoreLeague(targetLoaded.docs.leagues),
    source: targetLoaded.source,
    statTextById,
    intlStatTextById,
    uniqueEnToLocal,
    baseEnToLocal,
  };
}
