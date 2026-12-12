// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  AppError,
  EXIT_CODES,
  POB2_ENV_KEYS,
  stripRichLinks,
  trimTrailingChars,
  validateUrl,
} from "@pob4agents/core";
import {
  detectLatestTreeVersion,
  loadPassiveNamesByStringIdFromTree,
  parsePassiveNamesByStringIdFromLua,
} from "@pob4agents/lua-bridge";
import { type GameDataStore, getGameDataStore } from "../../game_data/store.js";
import { assertNotOffline, createNetHttpClient, type NetHttpClient } from "../../http/net_http.js";
import { isRecord } from "../../shared/guards.js";
import { checkPublicHttpsUrl } from "../url_guard.js";
import {
  type SanitizedWeGameBundle,
  sanitizeWeGameResponses,
  WEGAME_METHODS,
  type WeGameMethod,
} from "./sanitize.js";
import { countChar } from "./template_conflicts.js";
import { stripEnRangeParens } from "./template_tokens.js";
import {
  countLineBreaks,
  isBrokenTruncatedStat,
  normalizeStatMultiline,
  normExactWeGameKey,
} from "./text_normalize.js";
import {
  cleanWeGameText,
  normWeGameKey,
  type WeGameStatTemplateLayer,
  WeGameTranslator,
} from "./translate.js";

const WEGAME_API_BASE = "https://www.wegame.com.cn/api/v1/wegame.pallas.poe2.Profile/" as const;
const WEGAME_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

const SHARE_FRAGMENT_RE = /^#?\/share\/([A-Za-z0-9_-]{16,256})\/?$/;

export type WeGameEndpointPoster = (
  method: WeGameMethod,
  payload: Readonly<Record<string, unknown>>,
) => Promise<unknown>;

export interface FetchWeGameShareOptions {
  readonly timeoutMs?: number | undefined;
  readonly client?: NetHttpClient | undefined;
  readonly poster?: WeGameEndpointPoster | undefined;
  readonly apiBaseUrl?: string | undefined;
  readonly allowLoopbackForTest?: boolean | undefined;
}

/**
 * Validate CN WeGame PoE2 share URL (`https://www.wegame.com.cn/helper/poe2/#/share/<16..256>`).
 * Runs PoE1/PoE2 URL gate first so PoE1 URLs throw `POE2-CROSS-GAME-BLOCK`.
 */
export function parseWeGameShareUrl(rawUrl: string): string {
  const raw = rawUrl.trim();
  validateUrl(raw, { expectedGame: "poe2", cliSubcommand: "import" });

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new AppError(
      "POE2-IMPORT-ERROR",
      "ImportError",
      "Invalid WeGame PoE2 share URL: expected `https://www.wegame.com.cn/helper/poe2/#/share/<share_code>`.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }

  if (
    parsed.hostname.toLowerCase() === "www.wegame.com.cn" &&
    parsed.pathname.toLowerCase().startsWith("/helper/poe/")
  ) {
    throw new AppError(
      "POE2-CROSS-GAME-BLOCK",
      "CrossGameBlock",
      "WeGame PoE1 share URL (`/helper/poe/`) is blocked in PoE2 CLI; expected PoE2 URL (`/helper/poe2/#/share/<share_code>`).",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }

  if (
    parsed.protocol.toLowerCase() !== "https:" ||
    parsed.hostname.toLowerCase() !== "www.wegame.com.cn" ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/helper/poe2/"
  ) {
    throw new AppError(
      "POE2-IMPORT-ERROR",
      "ImportError",
      "Invalid WeGame PoE2 share URL: expected `https://www.wegame.com.cn/helper/poe2/#/share/<share_code>` (no custom port or credentials).",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }

  const m = SHARE_FRAGMENT_RE.exec(parsed.hash);
  if (m?.[1] === undefined) {
    throw new AppError(
      "POE2-IMPORT-ERROR",
      "ImportError",
      "Invalid WeGame PoE2 share code: fragment must match `#/share/<16..256 chars [A-Za-z0-9_-]>`.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return m[1];
}

/**
 * Concurrently fetch all 5 WeGame endpoints (zero cookies, zero redirects, 4 MiB cap)
 * and return a PII-free sanitized v1 bundle (all-or-nothing).
 */
export async function fetchWeGameShare(
  url: string,
  options: FetchWeGameShareOptions = {},
): Promise<SanitizedWeGameBundle> {
  const shareCode = parseWeGameShareUrl(url);
  const body = { share_code: shareCode, area: 0, from_src: "poe2_helper" };
  const client = options.client ?? createNetHttpClient();
  const base = trimTrailingChars(options.apiBaseUrl ?? WEGAME_API_BASE, "/");
  const timeoutMs = options.timeoutMs ?? 15_000;

  const callEndpoint = async (method: WeGameMethod): Promise<readonly [WeGameMethod, unknown]> => {
    if (options.poster !== undefined) {
      return [method, await options.poster(method, { ...body })];
    }
    const endpointUrl = `${base}/${method}`;
    assertNotOffline(client, endpointUrl);
    await checkPublicHttpsUrl(endpointUrl, { allowLoopbackForTest: options.allowLoopbackForTest });
    const resp = await client.request({
      method: "POST",
      url: endpointUrl,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      timeoutMs,
      maxBytes: WEGAME_MAX_RESPONSE_BYTES,
    });
    if (resp.status !== 200) {
      throw new AppError(
        "POE2-IMPORT-ERROR",
        "ImportError",
        `WeGame ${method} returned HTTP ${resp.status} (redirects and non-200 responses are rejected).`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(resp.body.toString("utf8"));
    } catch (err) {
      throw new AppError(
        "POE2-IMPORT-ERROR",
        "ImportError",
        `WeGame ${method} returned invalid JSON.`,
        { exitCode: EXIT_CODES.INVALID_ARGS, cause: err },
      );
    }
    if (!isRecord(parsed)) {
      throw new AppError(
        "POE2-IMPORT-ERROR",
        "ImportError",
        `WeGame ${method} returned non-object JSON.`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
      );
    }
    return [method, parsed];
  };

  const pairs = await Promise.all(WEGAME_METHODS.map((m) => callEndpoint(m)));
  const responses: Record<string, unknown> = {};
  for (const [m, data] of pairs) {
    responses[m] = data;
  }
  return sanitizeWeGameResponses(responses);
}

interface DiscoveredL10nLocaleDirs {
  readonly cnDir: string | null;
  readonly twDir: string | null;
}

function discoverOptionalL10nLocaleDirs(
  engineDir: string | undefined,
  env: Readonly<NodeJS.ProcessEnv>,
): DiscoveredL10nLocaleDirs {
  const roots: string[] = [];
  for (const envKey of [POB2_ENV_KEYS.DATA_DIR, POB2_ENV_KEYS.L10N_DIR]) {
    const raw = (env[envKey] ?? "").trim();
    if (raw.length > 0) {
      roots.push(raw, path.join(raw, "Data", "poe2"));
    }
  }
  const effEngine = engineDir?.trim() || (env[POB2_ENV_KEYS.ENGINE_DIR] ?? "").trim();
  if (effEngine.length > 0) {
    // CLI callers pass the engine root (`<engine>/Data/poe2`); some pass its `PoE2/` game dir.
    roots.push(
      path.join(effEngine, "Data", "poe2"),
      path.join(path.dirname(effEngine), "Data", "poe2"),
    );
  }

  let cnDir: string | null = null;
  let twDir: string | null = null;
  for (const root of roots) {
    if (cnDir === null) {
      const candCn = path.join(root, "zh-rCN");
      if (fs.existsSync(candCn)) {
        cnDir = candCn;
      }
    }
    if (twDir === null) {
      const candTw = path.join(root, "zh-rTW");
      if (fs.existsSync(candTw)) {
        twDir = candTw;
      }
    }
    if (cnDir !== null && twDir !== null) {
      break;
    }
  }
  return { cnDir, twDir };
}

function readL10nEntries(filePath: string): ReadonlyArray<readonly [string, string]> {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!isRecord(parsed) || !isRecord(parsed.entries)) {
      return [];
    }
    const out: Array<readonly [string, string]> = [];
    for (const [k, v] of Object.entries(parsed.entries)) {
      if (typeof v === "string") {
        out.push([k, v]);
      }
    }
    return out;
  } catch {
    return [];
  }
}

const L10N_FILES = ["items.json", "uniques.json", "passives.json", "stats.json"] as const;
const MAX_TRANSLATOR_CACHE_PER_STORE = 8;
const TRANSLATOR_STORE_CACHE = new WeakMap<GameDataStore, Map<string, WeGameTranslator>>();

const PASSIVE_EN_DIRTY_RE = /^[+(-]|[\d%{}#\r\n]|\\n/;
const PASSIVE_ZH_DIRTY_RE = /[{}#\r\n]|\\n/;

function cleanPassiveNameEn(rawEn: string): string | null {
  const cleaned = stripRichLinks(rawEn).trim();
  if (cleaned.length === 0 || PASSIVE_EN_DIRTY_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function statFingerprint(filePath: string): string {
  try {
    const st = fs.statSync(filePath, { bigint: true });
    if (!st.isFile()) {
      return "-";
    }
    return `${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
  } catch {
    return "-";
  }
}

function buildL10nCacheKey(twDir: string | null, cnDir: string | null): string {
  const parts: string[] = [twDir ?? "", cnDir ?? ""];
  for (const dir of [twDir, cnDir]) {
    if (dir === null) {
      continue;
    }
    for (const file of L10N_FILES) {
      parts.push(statFingerprint(path.join(dir, file)));
    }
  }
  return parts.join("|");
}

interface L10nOverlayBuffers {
  readonly validSet: ReadonlySet<string>;
  readonly knownRuneNames: ReadonlySet<string>;
  readonly zhToBaseMap: Map<string, string>;
  readonly zhToUniqueMap: Map<string, string>;
  readonly zhToPassiveMap: Map<string, string>;
  readonly extraRunes: Array<{
    readonly name: string;
    readonly zhCn?: string | undefined;
    readonly zhTw?: string | undefined;
  }>;
  readonly targetTemplates: Array<readonly [string, string]>;
}

function mergeL10nDirIntoCatalog(locDir: string, isCn: boolean, out: L10nOverlayBuffers): void {
  for (const [en, zh] of readL10nEntries(path.join(locDir, "items.json"))) {
    // Skip dirty leading/trailing-space fragments in upstream l10n tables.
    if (en.length === 0 || en !== en.trim()) {
      continue;
    }
    const exactZh = normExactWeGameKey(zh);
    if (exactZh.length === 0) {
      continue;
    }
    if (
      (out.validSet.size === 0 || out.validSet.has(en)) &&
      (isCn || !out.zhToBaseMap.has(exactZh))
    ) {
      out.zhToBaseMap.set(exactZh, en);
    }
    if (out.knownRuneNames.has(en)) {
      out.extraRunes.push(isCn ? { name: en, zhCn: exactZh } : { name: en, zhTw: exactZh });
    }
  }
  for (const [en, zh] of readL10nEntries(path.join(locDir, "uniques.json"))) {
    // Skip dirty partial-name fragments (e.g. `" Curtain": " 夜幕"` in zh-rTW/uniques.json).
    if (en.length === 0 || en !== en.trim()) {
      continue;
    }
    const exactZh = normExactWeGameKey(zh);
    if (exactZh.length === 0) {
      continue;
    }
    if (isCn || !out.zhToUniqueMap.has(exactZh)) {
      out.zhToUniqueMap.set(exactZh, en);
    }
  }
  for (const [en, zh] of readL10nEntries(path.join(locDir, "passives.json"))) {
    if (PASSIVE_ZH_DIRTY_RE.test(zh)) {
      continue;
    }
    const cleanEn = cleanPassiveNameEn(en);
    if (cleanEn === null) {
      continue;
    }
    const compactZh = normWeGameKey(cleanWeGameText(zh)).replace(/\s+/g, "");
    if (compactZh.length > 0 && (isCn || !out.zhToPassiveMap.has(compactZh))) {
      out.zhToPassiveMap.set(compactZh, cleanEn);
    }
  }
  for (const [en, zh] of readL10nEntries(path.join(locDir, "stats.json"))) {
    const cleanZh = normalizeStatMultiline(cleanWeGameText(zh));
    let cleanEn = normalizeStatMultiline(stripEnRangeParens(en));
    if (isBrokenTruncatedStat(cleanZh, cleanEn)) {
      continue;
    }
    // Single-line ZH mapped to a display-wrapped 2-line EN sentence (common in zh-rTW stats.json):
    // collapse the mid-sentence wrap to a single space so PoB2 parses it as one mod line.
    if (!cleanZh.includes("\n") && cleanEn.includes("\n") && countLineBreaks(cleanEn) === 1) {
      cleanEn = cleanEn.replaceAll("\n", " ");
    }
    const hasBrace = cleanZh.includes("{") || cleanEn.includes("{");
    if (!hasBrace && (cleanZh.includes("#") || cleanEn.includes("#"))) {
      // Red line: never blindly register >=2 `#` positional templates (reversed CN slot risk).
      if (countChar(cleanZh, 35) > 1 || countChar(cleanEn, 35) > 1) {
        continue;
      }
    }
    out.targetTemplates.push([cleanZh, cleanEn]);
  }
}

function loadPassiveStringIdOverlay(
  effEngineDir: string,
  dataDir: string,
  env: Readonly<NodeJS.ProcessEnv>,
): Map<string, string> | null {
  let passiveByStringIdMap: Map<string, string> | null = null;
  let engineTreeVersion: string | null = null;
  if (effEngineDir.length > 0) {
    engineTreeVersion = detectLatestTreeVersion(effEngineDir, { env });
    passiveByStringIdMap = loadPassiveNamesByStringIdFromTree(effEngineDir, undefined, { env });
  }
  if (passiveByStringIdMap === null || engineTreeVersion !== "1_0") {
    const bundledTreeGz = path.join(dataDir, "tree_1_0.lua.gz");
    if (fs.existsSync(bundledTreeGz)) {
      try {
        const luaText = zlib.gunzipSync(fs.readFileSync(bundledTreeGz)).toString("utf8");
        const bundledMap = parsePassiveNamesByStringIdFromLua(luaText);
        if (passiveByStringIdMap === null) {
          passiveByStringIdMap = bundledMap;
        } else {
          for (const [key, name] of bundledMap) {
            if (!passiveByStringIdMap.has(key)) {
              passiveByStringIdMap.set(key, name);
            }
          }
        }
      } catch {
        // Keep engine-derived map (or null) when bundled gzip cannot be read.
      }
    }
  }
  return passiveByStringIdMap;
}

/**
 * Construct a `WeGameTranslator` enriched from the unified SSOT `GameDataStore`
 * (including `poe2_craft_l10n.json.gz` stat templates) plus optional local `Data/poe2` l10n overlays.
 */
export function createWeGameTranslatorFromStore(
  store?: GameDataStore | undefined,
  engineDir?: string | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): WeGameTranslator {
  const s =
    store ??
    (engineDir !== undefined && engineDir.trim().length > 0
      ? getGameDataStore({ engineDir })
      : getGameDataStore());

  const effEngineDir = (engineDir ?? s.engineDir ?? "").trim();
  const { twDir, cnDir } = discoverOptionalL10nLocaleDirs(
    effEngineDir.length > 0 ? effEngineDir : undefined,
    env,
  );
  const cacheKey = `${buildL10nCacheKey(twDir, cnDir)}|${effEngineDir}`;
  let storeCache = TRANSLATOR_STORE_CACHE.get(s);
  const cached = storeCache?.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const l10n = s.getCraftL10n();
  const runeInstillData = s.getRuneInstillData();
  const cnStatPatch = s.getWegameCnStatPatch();
  const runes = runeInstillData.runes;
  const instills = runeInstillData.instills;
  const rawGems = s.getGems();
  const baseTypeBySkillId = new Map<string, string>();
  const gameIdByGemId = new Map<string, string>();
  const gameIdBySkillId = new Map<string, string>();
  if (s.engineDir !== undefined && s.engineDir.trim().length > 0) {
    const luaSource = s.getGemLuaSource();
    for (const sk of luaSource.skills) {
      if (sk.fromItem === true && sk.baseTypeName !== undefined && sk.baseTypeName.length > 0) {
        baseTypeBySkillId.set(sk.skillId, sk.baseTypeName);
      }
    }
    for (const lg of luaSource.gems) {
      if (lg.gameId !== undefined && lg.gameId.length > 0) {
        gameIdByGemId.set(lg.gemId, lg.gameId);
        if (!gameIdBySkillId.has(lg.grantedEffectId)) {
          gameIdBySkillId.set(lg.grantedEffectId, lg.gameId);
        }
      }
    }
  }
  const gems =
    baseTypeBySkillId.size > 0 || gameIdByGemId.size > 0
      ? rawGems.map((g) => {
          const baseTypeName = baseTypeBySkillId.get(g.skillId);
          const gameId = gameIdByGemId.get(g.gemId) ?? gameIdBySkillId.get(g.skillId);
          if (baseTypeName === undefined && gameId === undefined) {
            return g;
          }
          return {
            ...g,
            ...(baseTypeName !== undefined ? { baseTypeName } : {}),
            ...(gameId !== undefined ? { gameId } : {}),
          };
        })
      : rawGems;

  const validBases = Object.keys(l10n.baseToSlug);
  const validSet = new Set(validBases);
  const zhToBaseMap = new Map<string, string>();
  for (const [zh, en] of Object.entries(l10n.zhToBase)) {
    const exactZh = normExactWeGameKey(zh);
    if (exactZh.length > 0) {
      zhToBaseMap.set(exactZh, en);
    }
  }
  for (const [en, cn] of Object.entries(cnStatPatch.baseEnToCn)) {
    const exactCn = normExactWeGameKey(cn);
    if (
      exactCn.length > 0 &&
      (validSet.size === 0 || validSet.has(en)) &&
      !zhToBaseMap.has(exactCn)
    ) {
      zhToBaseMap.set(exactCn, en);
    }
  }
  const zhToUniqueMap = new Map<string, string>();
  for (const [zh, en] of Object.entries(cnStatPatch.zhToUnique)) {
    const exactZh = normExactWeGameKey(zh);
    if (exactZh.length > 0) {
      zhToUniqueMap.set(exactZh, en);
    }
  }
  const zhToPassiveMap = new Map<string, string>();
  const zhToInstillMap = new Map<string, string>();
  const twTemplates: Array<readonly [string, string]> = [];
  const cnTemplates: Array<readonly [string, string]> = [];
  const extraRunes: Array<{
    readonly name: string;
    readonly zhCn?: string | undefined;
    readonly zhTw?: string | undefined;
  }> = [...runes];
  const knownRuneNames = new Set(runes.map((r) => r.name));
  for (const [en, cn] of Object.entries(cnStatPatch.staticEnToCn)) {
    const exactCn = normExactWeGameKey(cn);
    if (exactCn.length === 0) {
      continue;
    }
    if (knownRuneNames.has(en)) {
      extraRunes.push({ name: en, zhCn: exactCn });
    }
    if ((validSet.size === 0 || validSet.has(en)) && !zhToBaseMap.has(exactCn)) {
      zhToBaseMap.set(exactCn, en);
    }
  }

  const localeSources: ReadonlyArray<readonly [string | null, boolean]> = [
    [twDir, false],
    [cnDir, true],
  ];
  for (const [locDir, isCn] of localeSources) {
    if (locDir === null) {
      continue;
    }
    mergeL10nDirIntoCatalog(locDir, isCn, {
      validSet,
      knownRuneNames,
      zhToBaseMap,
      zhToUniqueMap,
      zhToPassiveMap,
      extraRunes,
      targetTemplates: isCn ? cnTemplates : twTemplates,
    });
  }

  // SSOT instills (anointable PoE2 Notables) live in their own map so spaced Tencent CN anoints
  // (`配置 <CN notable>`) and unspaced CN fallbacks never get shadowed by class/ascendancy names
  // in passives.json (e.g. `猎手` -> Hunter, not Huntress) while preserving TW stats.json Allocates.
  for (const ins of instills) {
    const compactZh = normWeGameKey(cleanWeGameText(ins.zhCn)).replace(/\s+/g, "");
    const cleanEn = ins.name.trim();
    if (compactZh.length > 0 && cleanEn.length > 0) {
      zhToInstillMap.set(compactZh, cleanEn);
    }
  }

  const zhStatTemplateLayers: WeGameStatTemplateLayer[] = [];
  if (twTemplates.length > 0) {
    zhStatTemplateLayers.push({ priority: 10, entries: twTemplates, preCleaned: true });
  }
  if (cnTemplates.length > 0) {
    zhStatTemplateLayers.push({ priority: 20, entries: cnTemplates, preCleaned: true });
  }
  const trade2CnPatchEntries: Array<readonly [string, string]> = [];
  for (const [zhTmpl, enTmpl] of Object.entries(cnStatPatch.templates)) {
    if (countChar(zhTmpl, 35) <= 1 && countChar(enTmpl, 35) <= 1) {
      trade2CnPatchEntries.push([zhTmpl, enTmpl]);
    }
  }
  if (trade2CnPatchEntries.length > 0) {
    zhStatTemplateLayers.push({ priority: 25, entries: trade2CnPatchEntries, preCleaned: true });
  }

  const passiveByStringIdMap = loadPassiveStringIdOverlay(effEngineDir, s.dataDir, env);

  const translator = new WeGameTranslator({
    validBases,
    zhToBase: Object.fromEntries(zhToBaseMap),
    zhToUnique: Object.fromEntries(zhToUniqueMap),
    zhToInstill: Object.fromEntries(zhToInstillMap),
    zhToPassive: Object.fromEntries(zhToPassiveMap),
    ...(passiveByStringIdMap !== null && passiveByStringIdMap.size > 0
      ? { passiveByStringId: Object.fromEntries(passiveByStringIdMap) }
      : {}),
    zhStatTemplates: l10n.zhStatTemplates,
    ...(zhStatTemplateLayers.length > 0 ? { zhStatTemplateLayers } : {}),
    runes: extraRunes,
    gems,
  });

  if (storeCache === undefined) {
    storeCache = new Map<string, WeGameTranslator>();
    TRANSLATOR_STORE_CACHE.set(s, storeCache);
  }
  if (storeCache.size >= MAX_TRANSLATOR_CACHE_PER_STORE) {
    const oldest = storeCache.keys().next().value;
    if (oldest !== undefined) {
      storeCache.delete(oldest);
    }
  }
  storeCache.set(cacheKey, translator);
  return translator;
}
