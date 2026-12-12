// SPDX-License-Identifier: GPL-3.0-only
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDntItem, MAX_JSON_DEPTH, MAX_PAYLOAD_BYTES, parseJsonSafely } from "../guards.js";
import {
  asOptionalString,
  isRecord,
  isUnknownArray,
  REALM_BASE_URLS,
  TRADE2_ENDPOINTS,
  TRADE2_REALMS,
  type Trade2Endpoint,
  type Trade2ItemEntry,
  type Trade2ItemGroup,
  type Trade2ItemsDoc,
  type Trade2LeagueEntry,
  type Trade2LeaguesDoc,
  type Trade2Realm,
  type Trade2StatEntry,
  type Trade2StatGroup,
  type Trade2StatsDoc,
} from "../types.js";

export const USER_AGENT = "pob4agents-data-pipeline/0.1";

export const TABLET_IMPLICIT_IDS: ReadonlySet<string> = new Set([
  "implicit.stat_4041853756", // Irradiated
  "implicit.stat_2219129443", // Breach
  "implicit.stat_3166002380", // Ritual
  "implicit.stat_3879011313", // Delirium
  "implicit.stat_1714888636", // Expedition
  "implicit.stat_2369421690", // Abyss
  "implicit.stat_3376302538", // Overseer
  "implicit.stat_3035440454", // Temple
]);

export const PSEUDO_KEEP_IDS: ReadonlySet<string> = new Set([
  "pseudo.pseudo_number_of_uses_remaining",
]);

const SPECIAL_JEWEL_KEEP_PREFIXES: readonly string[] = [
  "explicit.stat_3418580811|", // Timeless Jewel conquerors (Kalguur 3 + Abyssals 5)
  "explicit.stat_3642528642|", // Controlled Metamorphosis ring sizes (1..8)
  "explicit.stat_3891355829|", // Time-Lost radius upgrade tiers (1..3)
  "explicit.stat_2422708892|", // From Nothing keystones
];

const MEGALOMANIAC_KEEP_PREFIX = "explicit.stat_2954116742|";

const SPECIAL_JEWEL_KEEP_IDS: ReadonlySet<string> = new Set([
  "explicit.stat_1060572482", // #% increased Effect of Small Passive Skills in Radius
]);

export const RELEVANT_STAT_RE = new RegExp(
  [
    "\\bmap\\b",
    "tablet",
    "breach",
    "ritual",
    "abyss",
    "delirium",
    "delirious",
    "expedition",
    "overseer",
    "boss",
    "temple",
    "vaal",
    "experience",
    "pack size",
    "effectiveness",
    "random modifier",
    "uses remaining",
    "waystone",
    "monster",
    "resistance",
    "curse",
    "regenerat",
    "recovery",
    "reflect",
    "critical",
    "tribute",
    "favour",
    "omen",
    "wombgift",
    "hiveblood",
    "vruun",
    "runic",
    "verisium",
    "remnant",
    "logbook",
    "simulacrum",
    "splinter",
    "azmeri",
    "shrine",
    "strongbox",
    "essence",
    "rogue exile",
    "summoning circle",
    "unique monsters",
    "rare chest",
    "gold",
    "rarity of items",
    "quantity of items",
    "temporal chains",
    "elemental weakness",
    "enfeeble",
    "vulnerability",
    "burning ground",
    "ignited ground",
    "shocked ground",
    "chilled ground",
    "mana siphoning",
    "ailment threshold",
    "armour",
    "evasion",
    "penetrat",
    "extra chaos",
    "as extra",
    "irradiat",
    "beacon",
    "desecrat",
    "additional crystal",
  ].join("|"),
  "i",
);

export const DRIFT_REMOVE_STAT_RE = new RegExp(
  ["\\bbreach", "wombgift", "hiveblood", "vruun", "increased effectiveness"].join("|"),
  "i",
);

export const DRIFT_REMOVE_BASES: ReadonlySet<string> = new Set([
  "Breach Tablet",
  "裂痕碑牌",
  "裂隙石板",
]);

export const ITEM_KEEP_RE = /tablet|waystone|碑牌|石板|引路石|換界石|换界石/i;

export interface FetchJsonOptions {
  readonly timeoutMs?: number;
  readonly ifModifiedSince?: string;
  readonly maxBytes?: number;
  readonly maxDepth?: number;
}

export interface FetchJsonResult {
  readonly ok: boolean;
  readonly status: number;
  readonly bytes: number;
  readonly data: unknown;
  readonly error: string | null;
  readonly notModified?: boolean;
  readonly lastModified?: string | null;
}

export interface SanitizedCounts {
  readonly dntItemsDropped: number;
}

export interface RealmFetchSummary {
  readonly status: "LIVE_OK" | "MISSING_LIVE_DATA";
  readonly leagues?: number;
  readonly items?: number;
  readonly driftedItems?: number;
  readonly stats?: number;
  readonly driftedStats?: number;
  readonly dntItemsDropped?: number;
}

export interface SnapshotRunSummary {
  readonly selectedStatIds: number;
  readonly driftRemovedStatIds: number;
  readonly sanitizedCounts: SanitizedCounts;
  readonly realms: Readonly<Record<Trade2Realm, RealmFetchSummary>>;
}

function getRawResultArray(raw: unknown): readonly unknown[] {
  if (!isRecord(raw) || !isUnknownArray(raw.result)) {
    return [];
  }
  return raw.result;
}

export async function fetchJson(
  url: string,
  optionsOrTimeoutMs: number | FetchJsonOptions = 20_000,
): Promise<FetchJsonResult> {
  const opts: FetchJsonOptions =
    typeof optionsOrTimeoutMs === "number" ? { timeoutMs: optionsOrTimeoutMs } : optionsOrTimeoutMs;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const maxBytes = opts.maxBytes ?? MAX_PAYLOAD_BYTES;
  const maxDepth = opts.maxDepth ?? MAX_JSON_DEPTH;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    };
    if (opts.ifModifiedSince !== undefined && opts.ifModifiedSince.trim().length > 0) {
      headers["If-Modified-Since"] = opts.ifModifiedSince.trim();
    }

    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    const lastModified = res.headers.get("last-modified");
    if (res.status === 304) {
      return {
        ok: true,
        status: 304,
        bytes: 0,
        data: null,
        error: null,
        notModified: true,
        lastModified,
      };
    }
    const text = await res.text();
    const bytes = Buffer.byteLength(text, "utf8");
    let data: unknown = null;
    if (res.ok) {
      try {
        data = parseJsonSafely(text, url, maxBytes, maxDepth);
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        return {
          ok: false,
          status: res.status,
          bytes,
          data: null,
          error: `HTTP ${res.status} invalid JSON: ${msg}`,
          notModified: false,
          lastModified,
        };
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      bytes,
      data,
      error: res.ok ? null : `HTTP ${res.status}`,
      notModified: false,
      lastModified,
    };
  } catch (err) {
    return { ok: false, status: 0, bytes: 0, data: null, error: String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export function trimLeagues(raw: unknown): Trade2LeaguesDoc {
  const entries: Trade2LeagueEntry[] = [];
  for (const item of getRawResultArray(raw)) {
    if (!isRecord(item) || typeof item.id !== "string") {
      continue;
    }
    const realm = asOptionalString(item.realm);
    const text = asOptionalString(item.text);
    const entry: Trade2LeagueEntry = {
      id: item.id,
      ...(realm !== undefined ? { realm } : {}),
      ...(text !== undefined ? { text } : {}),
    };
    entries.push(entry);
  }
  const poe2 = entries.filter((e) => e.realm === undefined || e.realm === "poe2");
  return { result: poe2.length > 0 ? poe2 : entries.slice(0, 10) };
}

export interface TrimItemsResult {
  readonly doc: Trade2ItemsDoc;
  readonly sanitizedCounts: SanitizedCounts;
}

export function trimItemsWithStats(raw: unknown): TrimItemsResult {
  const outGroups: Trade2ItemGroup[] = [];
  let dntItemsDropped = 0;

  for (const group of getRawResultArray(raw)) {
    if (!isRecord(group) || typeof group.id !== "string" || typeof group.label !== "string") {
      continue;
    }
    const rawEntries = isUnknownArray(group.entries) ? group.entries : [];
    const matched: Trade2ItemEntry[] = [];
    for (const entry of rawEntries) {
      if (!isRecord(entry) || typeof entry.type !== "string") {
        continue;
      }
      const text = asOptionalString(entry.text);
      const name = asOptionalString(entry.name);
      if (isDntItem({ type: entry.type, text, name })) {
        dntItemsDropped += 1;
        continue;
      }
      const hay = `${entry.type} ${text ?? ""} ${name ?? ""}`;
      if (!ITEM_KEEP_RE.test(hay)) {
        continue;
      }
      const rawFlags = isRecord(entry.flags) ? entry.flags : null;
      const isUnique = rawFlags !== null && rawFlags.unique === true;
      matched.push({
        type: entry.type,
        ...(text !== undefined ? { text } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(isUnique ? { flags: { unique: true } } : {}),
      });
    }
    if (matched.length > 0) {
      outGroups.push({ id: group.id, label: group.label, entries: matched });
    }
  }
  return {
    doc: { result: outGroups },
    sanitizedCounts: { dntItemsDropped },
  };
}

export function trimItems(raw: unknown): Trade2ItemsDoc {
  return trimItemsWithStats(raw).doc;
}

export function selectStatIdsFromIntl(intlStatsRaw: unknown): {
  keepIds: Set<string>;
  driftRemoveIds: Set<string>;
} {
  const keepIds = new Set<string>([
    ...TABLET_IMPLICIT_IDS,
    ...PSEUDO_KEEP_IDS,
    ...SPECIAL_JEWEL_KEEP_IDS,
  ]);
  const driftRemoveIds = new Set<string>(["implicit.stat_2219129443"]);
  const decoyCandidates: string[] = [];
  let hasMegalomaniacSample = false;
  let firstMegalomaniacId: string | undefined;

  for (const group of getRawResultArray(intlStatsRaw)) {
    if (!isRecord(group) || typeof group.id !== "string" || !isUnknownArray(group.entries)) {
      continue;
    }
    for (const entry of group.entries) {
      if (!isRecord(entry)) {
        continue;
      }
      const id = typeof entry.id === "string" ? entry.id : "";
      const text = typeof entry.text === "string" ? entry.text : "";
      if (id.length === 0 || keepIds.has(id)) {
        continue;
      }
      if (group.id === "implicit" && /tablet|uses remaining|map|waystone/i.test(text)) {
        keepIds.add(id);
        continue;
      }
      if (group.id === "explicit") {
        if (firstMegalomaniacId === undefined && id.startsWith(MEGALOMANIAC_KEEP_PREFIX)) {
          firstMegalomaniacId = id;
        }
        if (SPECIAL_JEWEL_KEEP_PREFIXES.some((prefix) => id.startsWith(prefix))) {
          keepIds.add(id);
          continue;
        }
        if (RELEVANT_STAT_RE.test(text)) {
          keepIds.add(id);
          if (id.startsWith(MEGALOMANIAC_KEEP_PREFIX)) {
            hasMegalomaniacSample = true;
          }
          if (DRIFT_REMOVE_STAT_RE.test(text)) {
            driftRemoveIds.add(id);
          }
        } else {
          decoyCandidates.push(id);
        }
      }
    }
  }

  if (!hasMegalomaniacSample && firstMegalomaniacId !== undefined) {
    keepIds.add(firstMegalomaniacId);
  }

  const targetDecoys = 150;
  if (decoyCandidates.length > 0) {
    const step = Math.max(1, Math.floor(decoyCandidates.length / targetDecoys));
    let added = 0;
    for (let i = 0; i < decoyCandidates.length && added < targetDecoys; i += step) {
      const candidate = decoyCandidates[i];
      if (candidate !== undefined) {
        keepIds.add(candidate);
        added += 1;
      }
    }
  }

  return { keepIds, driftRemoveIds };
}

export function trimStats(
  raw: unknown,
  keepIds: ReadonlySet<string>,
  excludeIds: ReadonlySet<string> | null = null,
): Trade2StatsDoc {
  const outGroups: Trade2StatGroup[] = [];
  for (const group of getRawResultArray(raw)) {
    if (!isRecord(group) || typeof group.id !== "string" || typeof group.label !== "string") {
      continue;
    }
    if (group.id !== "pseudo" && group.id !== "implicit" && group.id !== "explicit") {
      continue;
    }
    const rawEntries = isUnknownArray(group.entries) ? group.entries : [];
    const kept: Trade2StatEntry[] = [];
    for (const entry of rawEntries) {
      if (
        !isRecord(entry) ||
        typeof entry.id !== "string" ||
        typeof entry.text !== "string" ||
        typeof entry.type !== "string"
      ) {
        continue;
      }
      if (!keepIds.has(entry.id)) {
        continue;
      }
      if (excludeIds?.has(entry.id)) {
        continue;
      }
      kept.push({ id: entry.id, text: entry.text, type: entry.type });
    }
    outGroups.push({ id: group.id, label: group.label, entries: kept });
  }
  return { result: outGroups };
}

export function makeDriftedItems(trimmedItems: Trade2ItemsDoc): Trade2ItemsDoc {
  return {
    result: trimmedItems.result.map((group) => ({
      id: group.id,
      label: group.label,
      entries: group.entries.filter((entry) => !DRIFT_REMOVE_BASES.has(entry.type)),
    })),
  };
}

export function countGroupedEntries(
  doc: Trade2ItemsDoc | Trade2StatsDoc | Trade2LeaguesDoc,
): number {
  let total = 0;
  for (const item of doc.result) {
    if ("entries" in item && Array.isArray(item.entries)) {
      total += item.entries.length;
    } else {
      total += 1;
    }
  }
  return total;
}

function writeJsonFile(filePath: string, payload: unknown): void {
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

export async function fetchTrade2Snapshot(
  metaDir: string,
  driftDir: string,
  fetcher: (url: string) => Promise<FetchJsonResult> = fetchJson,
): Promise<SnapshotRunSummary> {
  mkdirSync(metaDir, { recursive: true });
  mkdirSync(driftDir, { recursive: true });

  const fetched: Record<Trade2Realm, Record<Trade2Endpoint, unknown>> = {
    intl: { leagues: null, items: null, stats: null },
    tw: { leagues: null, items: null, stats: null },
    cn: { leagues: null, items: null, stats: null },
  };

  for (const realm of TRADE2_REALMS) {
    const baseUrl = REALM_BASE_URLS[realm];
    for (const endpoint of TRADE2_ENDPOINTS) {
      const res = await fetcher(`${baseUrl}/api/trade2/data/${endpoint}`);
      fetched[realm][endpoint] = res.ok ? res.data : null;
    }
  }

  if (fetched.intl.leagues === null || fetched.intl.items === null || fetched.intl.stats === null) {
    throw new Error("FATAL: intl endpoints failed to load.");
  }

  const { keepIds, driftRemoveIds } = selectStatIdsFromIntl(fetched.intl.stats);
  const realmSummaries: Record<Trade2Realm, RealmFetchSummary> = {
    intl: { status: "MISSING_LIVE_DATA" },
    tw: { status: "MISSING_LIVE_DATA" },
    cn: { status: "MISSING_LIVE_DATA" },
  };

  let totalDntDropped = 0;

  for (const realm of TRADE2_REALMS) {
    const rawLeagues = fetched[realm].leagues;
    const rawItems = fetched[realm].items;
    const rawStats = fetched[realm].stats;
    if (rawLeagues === null || rawItems === null || rawStats === null) {
      continue;
    }

    const leagues = trimLeagues(rawLeagues);
    const trimmedItemsRes = trimItemsWithStats(rawItems);
    const items = trimmedItemsRes.doc;
    totalDntDropped += trimmedItemsRes.sanitizedCounts.dntItemsDropped;
    const stats = trimStats(rawStats, keepIds);
    const driftedItems = makeDriftedItems(items);
    const driftedStats = trimStats(rawStats, keepIds, driftRemoveIds);

    writeJsonFile(resolve(metaDir, `${realm}_leagues.json`), leagues);
    writeJsonFile(resolve(metaDir, `${realm}_items.json`), items);
    writeJsonFile(resolve(metaDir, `${realm}_stats.json`), stats);

    writeJsonFile(resolve(driftDir, `${realm}_leagues.json`), leagues);
    writeJsonFile(resolve(driftDir, `${realm}_items.json`), driftedItems);
    writeJsonFile(resolve(driftDir, `${realm}_stats.json`), driftedStats);

    realmSummaries[realm] = {
      status: "LIVE_OK",
      leagues: leagues.result.length,
      items: countGroupedEntries(items),
      driftedItems: countGroupedEntries(driftedItems),
      stats: countGroupedEntries(stats),
      driftedStats: countGroupedEntries(driftedStats),
      dntItemsDropped: trimmedItemsRes.sanitizedCounts.dntItemsDropped,
    };
  }

  return {
    selectedStatIds: keepIds.size,
    driftRemovedStatIds: driftRemoveIds.size,
    sanitizedCounts: { dntItemsDropped: totalDntDropped },
    realms: realmSummaries,
  };
}
