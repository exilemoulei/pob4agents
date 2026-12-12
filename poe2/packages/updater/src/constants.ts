// SPDX-License-Identifier: GPL-3.0-only
import os from "node:os";
import path from "node:path";
import {
  APP_DIR_NAME,
  EXIT_CODES,
  echoArg,
  echoText,
  redactUrlCredentials,
} from "@pob4agents/core";
import { isValidEngineDir, POSIX_LUAJIT_COMMIT, POSIX_LUAUTF8_TAG } from "@pob4agents/lua-bridge";
import { UpdateAppError } from "./errors.js";

export { POSIX_LUAJIT_COMMIT, POSIX_LUAUTF8_TAG };

export const PACKAGE_VERSION = "0.2.2" as const;
export const USER_AGENT = `pob4agents2/${PACKAGE_VERSION} (+https://github.com/Path-of-Agents/pob4agents)`;

export const POBTOOLS_LATEST_URL = "https://github.com/Hsiung-Shao/PobTools-zh/releases/latest";
export const POBTOOLS_DOWNLOAD_BASE =
  "https://github.com/Hsiung-Shao/PobTools-zh/releases/download";
export const POB2_RAW_BASE_URL =
  "https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2" as const;
export const POB2_DEFAULT_BRANCH = "master" as const;
export const POB2_MANIFEST_URL = `${POB2_RAW_BASE_URL}/${POB2_DEFAULT_BRANCH}/manifest.xml`;

export const POB2_CHANNEL_JSON_URL =
  "https://raw.githubusercontent.com/Path-of-Agents/pob4agents/main/bucket/pob2.json";
export const POB2_DOWNLOAD_BASE = "https://github.com/Path-of-Agents/pob4agents/releases/download";
export const POB2_GITCODE_CHANNEL_JSON_URL =
  "https://raw.gitcode.com/exilemoulei/pob4agents/raw/main/bucket/pob2.json";
export const POB2_GITCODE_RELEASES_URL = "https://gitcode.com/exilemoulei/pob4agents/releases";
export const POB2_GITCODE_DOWNLOAD_BASE = `${POB2_GITCODE_RELEASES_URL}/download`;
export const POB2_ENGINE_BUNDLE_NAME = "pob2-engine.zip" as const;
export const POB2_ZH_PACK_BUNDLE_NAME = "pob2-zh-pack.zip" as const;
export const POB2_BUNDLE_MAX_BYTES = 50 * 1024 * 1024;

export const RELEASE_SOURCES = ["github", "gitcode"] as const;
export type ReleaseSource = (typeof RELEASE_SOURCES)[number];

export const POSIX_LUAJIT_TARBALL_URL = `https://github.com/LuaJIT/LuaJIT/archive/${POSIX_LUAJIT_COMMIT}.tar.gz`;
export const POSIX_LUAUTF8_TARBALL_URL = `https://github.com/starwing/luautf8/archive/refs/tags/${POSIX_LUAUTF8_TAG}.tar.gz`;
export const POSIX_LUAJIT_TARBALL_SHA256 =
  "5c52d06876d86aa199f9b8cdc65f6f9ac086fdfa8a4489ebf8dc4516e194550b";
export const POSIX_LUAUTF8_TARBALL_SHA256 =
  "b76873b4afb09abd00508a66887ae1658492078869f9414c334dea35b5769656";

export const POBTOOLS_APP_ONLY_PREFIXES = [
  "Data/bridge",
  "Data/poe2/zh-rCN",
  "Data/poe2/zh-rTW",
] as const;

export const POBTOOLS_DATA_ONLY_PREFIXES = [
  "Data/bridge",
  "Data/poe2/zh-rCN",
  "Data/poe2/zh-rTW",
  "Data/translations_version.json",
] as const;

export const BOOTSTRAP_PRECHECK_TIMEOUT_MS = 5_000;
export const RAW_DIRECT_PROBE_TIMEOUT_MS = 4_500;
export const METADATA_FETCH_TIMEOUT_MS = 18_000;
export const LARGE_DOWNLOAD_IDLE_TIMEOUT_MS = 25_000;
export const DEFAULT_DOWNLOAD_CONCURRENCY = 12;
export const MIN_DOWNLOAD_CONCURRENCY = 1;
export const MAX_DOWNLOAD_CONCURRENCY = 16;
export const UPDATE_STATE_FILENAME = "update_state.json" as const;
export const POBTOOLS_META_FILENAME = ".pobtools_poe2_version.json" as const;
export const UPSTREAM_PIN_FILENAME = ".pob2_upstream_pin.json" as const;

export const STATE_UP_TO_DATE = "up_to_date" as const;
export const STATE_UPDATED = "updated" as const;
export const STATE_DEGRADED_NETWORK = "degraded_network_error" as const;
export const STATE_DEGRADED_ROLLBACK = "degraded_gate_rollback" as const;
export const STATE_BOOTSTRAP_MISSING = "bootstrap_missing" as const;

export const OK_STATES: ReadonlySet<string> = new Set([STATE_UP_TO_DATE, STATE_UPDATED]);

export const SEED_POE2_SUBDIRS = ["Classes", "Data", "Modules", "lua", "TreeData"] as const;
export const SEED_DATA_SUBDIRS = ["bridge", "poe2"] as const;

export const GITHUB_WEB_PREFIX = "https://github.com/" as const;
export const GITHUB_RAW_PREFIX = "https://raw.githubusercontent.com/" as const;
export const GITHUB_MIRROR_PREFIXES = [GITHUB_WEB_PREFIX, GITHUB_RAW_PREFIX] as const;

export interface RewriteGithubUrlOptions {
  readonly skipRawMirror?: boolean | undefined;
}

const FALSY_ENV_VALUES: ReadonlySet<string> = new Set(["0", "false", "no", "off"]);

export function isRawDirectDisabled(env: Readonly<NodeJS.ProcessEnv> = process.env): boolean {
  const raw = (env.POB2_RAW_DIRECT ?? "").trim().toLowerCase();
  return raw.length > 0 && FALSY_ENV_VALUES.has(raw);
}

export function isReleaseBundlesDisabled(env: Readonly<NodeJS.ProcessEnv> = process.env): boolean {
  const raw = (env.POB2_USE_RELEASE_BUNDLES ?? "").trim().toLowerCase();
  return raw.length > 0 && FALSY_ENV_VALUES.has(raw);
}

/**
 * Resolve initial download worker concurrency from an explicit override or
 * `POB2_DOWNLOAD_CONCURRENCY`. Clamps positive integers to `[1, 16]` and falls
 * back to `12` on empty or malformed input without throwing.
 */
export function resolveDownloadConcurrency(
  explicit?: number | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): number {
  if (explicit !== undefined) {
    if (!Number.isFinite(explicit)) {
      return DEFAULT_DOWNLOAD_CONCURRENCY;
    }
    const floored = Math.floor(explicit);
    if (floored < MIN_DOWNLOAD_CONCURRENCY) {
      return DEFAULT_DOWNLOAD_CONCURRENCY;
    }
    return Math.min(MAX_DOWNLOAD_CONCURRENCY, floored);
  }
  const raw = (env.POB2_DOWNLOAD_CONCURRENCY ?? "").trim();
  if (raw.length === 0 || !/^\d+$/.test(raw)) {
    return DEFAULT_DOWNLOAD_CONCURRENCY;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed < MIN_DOWNLOAD_CONCURRENCY) {
    return DEFAULT_DOWNLOAD_CONCURRENCY;
  }
  return Math.min(MAX_DOWNLOAD_CONCURRENCY, parsed);
}

// Generic variables other tools share; only POB2_PROXY is pob2's own.
const SHARED_PROXY_ENV_VARS = [
  "HTTPS_PROXY",
  "https_proxy",
  "HTTP_PROXY",
  "http_proxy",
  "ALL_PROXY",
  "all_proxy",
] as const;

const HOST_PORT_RE = /^(\[[0-9a-fA-F:]+\]|[^:\s]+)(?::([^/]*))?$/;

interface HttpUrlParts {
  readonly scheme: "http" | "https";
  readonly authority: string;
  readonly rest: string;
}

function splitHttpSchemeAuthorityRest(cleaned: string): HttpUrlParts | null {
  const sepIdx = cleaned.indexOf("://");
  if (sepIdx < 0) {
    return null;
  }
  const schemeLower = cleaned.slice(0, sepIdx).toLowerCase();
  if (schemeLower !== "http" && schemeLower !== "https") {
    return null;
  }
  const authorityStart = sepIdx + 3;
  let authorityEnd = cleaned.length;
  for (let i = authorityStart; i < cleaned.length; i += 1) {
    const code = cleaned.charCodeAt(i);
    if (code === 47 || code === 63 || code === 35) {
      authorityEnd = i;
      break;
    }
  }
  if (authorityEnd === authorityStart) {
    return null;
  }
  return {
    scheme: schemeLower,
    authority: cleaned.slice(authorityStart, authorityEnd),
    rest: cleaned.slice(authorityEnd),
  };
}

function hasControlOrWhitespace(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return true;
    }
  }
  return /\s/.test(text);
}

const SOCKS_PROXY_RE = /^socks[45]?h?:\/\//i;

/**
 * The effective proxy: `proxy` (`--proxy`), then `POB2_PROXY`, then the first
 * shared variable that is not a socks URL. pob2 cannot speak SOCKS, and a
 * shell-wide socks `ALL_PROXY` is meant for other tools, so it is skipped;
 * an explicit socks proxy is returned and fails validation.
 */
export function resolveProxy(
  proxy?: string | null | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): string | null {
  if (proxy !== undefined && proxy !== null && proxy.trim().length > 0) {
    return proxy.trim();
  }
  const own = (env.POB2_PROXY ?? "").trim();
  if (own.length > 0) {
    return own;
  }
  for (const key of SHARED_PROXY_ENV_VARS) {
    const val = (env[key] ?? "").trim();
    if (val.length > 0 && !SOCKS_PROXY_RE.test(val)) {
      return val;
    }
  }
  return null;
}

export function validateProxyUrl(proxy: string): string {
  const cleaned = proxy.trim();
  const safe = echoText(redactUrlCredentials(cleaned));
  if (cleaned.length === 0 || hasControlOrWhitespace(cleaned)) {
    throw new UpdateAppError(
      "POE2-INVALID-ARGS",
      `Invalid proxy URL '${safe}': must not be empty or contain whitespace/control characters.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
      "POE2-INVALID-ARGS",
    );
  }
  if (SOCKS_PROXY_RE.test(cleaned)) {
    throw new UpdateAppError(
      "POE2-INVALID-ARGS",
      `Unsupported proxy URL '${safe}': pob2 supports http:// and https:// proxies only. Set POB2_PROXY or --proxy to an HTTP proxy, or unset it to go direct.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
      "POE2-INVALID-ARGS",
    );
  }
  const urlParts = splitHttpSchemeAuthorityRest(cleaned);
  if (urlParts === null) {
    throw new UpdateAppError(
      "POE2-INVALID-ARGS",
      `Invalid proxy URL '${safe}': expected an http:// or https:// scheme with host.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
      "POE2-INVALID-ARGS",
    );
  }
  const { authority } = urlParts;
  const atIdx = authority.lastIndexOf("@");
  if (atIdx >= 0) {
    try {
      // Node decodes the credentials when it builds the proxy agent; fail here instead.
      decodeURIComponent(authority.slice(0, atIdx));
    } catch {
      throw new UpdateAppError(
        "POE2-INVALID-ARGS",
        `Invalid proxy URL '${safe}': the user name or password is not valid percent-encoding (write '%' as '%25').`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
        "POE2-INVALID-ARGS",
      );
    }
  }
  const hostPort = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;
  const hpMatch = HOST_PORT_RE.exec(hostPort);
  if (hpMatch === null || !hpMatch[1]) {
    throw new UpdateAppError(
      "POE2-INVALID-ARGS",
      `Invalid proxy URL '${safe}': missing host.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
      "POE2-INVALID-ARGS",
    );
  }
  const portStr = hpMatch[2];
  if (portStr !== undefined) {
    if (!/^\d+$/.test(portStr)) {
      throw new UpdateAppError(
        "POE2-INVALID-ARGS",
        `Invalid proxy URL '${safe}': invalid port.`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
        "POE2-INVALID-ARGS",
      );
    }
    const portNum = Number.parseInt(portStr, 10);
    if (portNum < 1 || portNum > 65535) {
      throw new UpdateAppError(
        "POE2-INVALID-ARGS",
        `Invalid proxy URL '${safe}': port out of range (1..65535).`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
        "POE2-INVALID-ARGS",
      );
    }
  }
  return cleaned;
}

const ENGINE_REF_RE = /^[A-Za-z0-9._/-]+$/;
const MAX_ENGINE_REF_LENGTH = 128;

/**
 * Resolve & strictly validate an optional PoB2 upstream git branch/ref override.
 * Defaults to `POB2_DEFAULT_BRANCH` (`master`) when omitted. Rejects path traversal,
 * leading `-`/`/`, trailing `/`, `//`, dot segments, whitespace, and URL-injection chars.
 */
export function resolveEngineRef(engineRef?: string | null | undefined): string {
  if (engineRef === undefined || engineRef === null) {
    return POB2_DEFAULT_BRANCH;
  }
  if (
    engineRef.length === 0 ||
    engineRef.length > MAX_ENGINE_REF_LENGTH ||
    !ENGINE_REF_RE.test(engineRef) ||
    engineRef.startsWith("-") ||
    engineRef.startsWith("/") ||
    engineRef.endsWith("/") ||
    engineRef.includes("//") ||
    engineRef.includes("..") ||
    engineRef === "." ||
    engineRef.startsWith(".") ||
    engineRef.endsWith(".") ||
    engineRef.includes("/.") ||
    engineRef.includes("./") ||
    engineRef.split("/").some((segment) => segment.toLowerCase().endsWith(".lock"))
  ) {
    throw new UpdateAppError(
      "POE2-INVALID-ARGS",
      `Invalid engine ref '${echoArg(engineRef)}': expected a git branch or ref matching [A-Za-z0-9._/-] without '..', leading '-'/'/', trailing '/', '//', dot/'.lock' segments, or whitespace.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
      "POE2-INVALID-ARGS",
    );
  }
  return engineRef;
}

export function buildPob2ManifestUrl(engineRef?: string | null | undefined): string {
  const ref = resolveEngineRef(engineRef);
  return `${POB2_RAW_BASE_URL}/${ref}/manifest.xml`;
}

const RELEASE_SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;

export function resolveReleaseTagOverride(
  tag?: string | null | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): string | null {
  const raw = tag !== undefined && tag !== null ? tag : (env.POB2_RELEASE_TAG ?? "");
  const cleaned = raw.trim();
  if (cleaned.length === 0) {
    return null;
  }
  const stripped = cleaned.startsWith("poe2-v")
    ? cleaned.slice("poe2-v".length)
    : cleaned.replace(/^v/i, "");
  if (!RELEASE_SEMVER_RE.test(stripped)) {
    throw new UpdateAppError(
      "POE2-INVALID-ARGS",
      `Invalid PoE2 release tag '${echoArg(cleaned)}': expected poe2-vX.Y.Z.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
      "POE2-INVALID-ARGS",
    );
  }
  return `poe2-v${stripped}`;
}

export function resolveReleaseSource(
  source?: string | null | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): ReleaseSource {
  const raw = source !== undefined && source !== null ? source : (env.POB2_SOURCE ?? "");
  const cleaned = raw.trim().toLowerCase();
  if (cleaned.length === 0) {
    return "github";
  }
  if (cleaned === "github" || cleaned === "gitcode") {
    return cleaned;
  }
  throw new UpdateAppError(
    "POE2-UPDATE-ERROR",
    `Invalid release source '${echoArg(raw.trim())}': expected one of ${RELEASE_SOURCES.join(", ")}.`,
    { exitCode: EXIT_CODES.INVALID_ARGS },
  );
}

/**
 * Resolve & validate `POB2_GITHUB_MIRROR` safely without bare `new URL()` crashes on malformed
 * ports (`:notaport`, `:99999`), redacting any embedded credentials in error messages.
 */
export function resolveMirror(
  mirror?: string | null | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): string | null {
  const raw =
    mirror !== undefined && mirror !== null
      ? mirror
      : env.POB2_GITHUB_MIRROR?.trim() || env.POB2_MIRROR?.trim() || "";
  const cleaned = raw.trim();
  if (cleaned.length === 0) {
    return null;
  }
  const safe = echoText(redactUrlCredentials(cleaned));
  if (hasControlOrWhitespace(cleaned)) {
    throw new UpdateAppError(
      "POE2-UPDATE-ERROR",
      `Invalid GitHub mirror prefix '${safe}': must not contain whitespace or control characters.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  const urlParts = splitHttpSchemeAuthorityRest(cleaned);
  if (urlParts === null) {
    throw new UpdateAppError(
      "POE2-UPDATE-ERROR",
      `Invalid GitHub mirror prefix '${safe}': expected http(s)://host[/path].`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  const { authority, rest } = urlParts;
  if (rest.includes("?") || rest.includes("#")) {
    throw new UpdateAppError(
      "POE2-UPDATE-ERROR",
      `Invalid GitHub mirror prefix '${safe}': query strings and fragments are not allowed.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  const atIdx = authority.lastIndexOf("@");
  const hostPort = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;
  const hpMatch = HOST_PORT_RE.exec(hostPort);
  if (hpMatch === null || !hpMatch[1]) {
    throw new UpdateAppError(
      "POE2-UPDATE-ERROR",
      `Invalid GitHub mirror prefix '${safe}': expected http(s)://host[/path].`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  const portStr = hpMatch[2];
  if (portStr !== undefined) {
    if (!/^\d+$/.test(portStr)) {
      throw new UpdateAppError(
        "POE2-UPDATE-ERROR",
        `Invalid GitHub mirror prefix '${safe}': invalid port.`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
      );
    }
    const portNum = Number.parseInt(portStr, 10);
    if (portNum < 1 || portNum > 65535) {
      throw new UpdateAppError(
        "POE2-UPDATE-ERROR",
        `Invalid GitHub mirror prefix '${safe}': invalid port.`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
      );
    }
  }
  return trimTrailingSlashes(cleaned);
}

export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}

export function trimBoundarySlashes(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) === 47) {
    start += 1;
  }
  while (end > start && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return start === 0 && end === value.length ? value : value.slice(start, end);
}

export function rewriteGithubUrl(
  url: string,
  mirror?: string | null | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
  options: RewriteGithubUrlOptions = {},
): string {
  const effMirror = resolveMirror(mirror, env);
  if (effMirror === null) {
    return url;
  }
  if (options.skipRawMirror === true && url.startsWith(GITHUB_RAW_PREFIX)) {
    return url;
  }
  const isGithub = GITHUB_MIRROR_PREFIXES.some((prefix) => url.startsWith(prefix));
  if (!isGithub) {
    return url;
  }
  return `${effMirror}/${url}`;
}

export function resolveRuntimeDir(
  runtimeDir?: string | null | undefined,
  options: {
    readonly env?: Readonly<NodeJS.ProcessEnv> | undefined;
    readonly platform?: NodeJS.Platform | undefined;
    readonly homeDir?: string | undefined;
  } = {},
): string {
  if (runtimeDir !== undefined && runtimeDir !== null && runtimeDir.trim().length > 0) {
    return path.resolve(runtimeDir.trim());
  }
  const env = options.env ?? process.env;
  const envRt = (env.POB2_RUNTIME_DIR ?? "").trim();
  if (envRt.length > 0) {
    return path.resolve(envRt);
  }
  const envHome = (env.POB2_HOME ?? "").trim();
  if (envHome.length > 0) {
    return path.join(path.resolve(envHome), ".runtime");
  }
  const plat = options.platform ?? process.platform;
  const home = options.homeDir ?? os.homedir();
  if (plat === "win32") {
    const localAppData = (env.LOCALAPPDATA ?? "").trim();
    if (localAppData.length > 0) {
      return path.join(localAppData, APP_DIR_NAME);
    }
    return path.join(home, `.${APP_DIR_NAME}`);
  }
  const xdgData = (env.XDG_DATA_HOME ?? "").trim();
  if (xdgData.length > 0) {
    return path.join(xdgData, APP_DIR_NAME);
  }
  return path.join(home, ".local", "share", APP_DIR_NAME);
}

export function resolveCacheDir(
  runtimeDir?: string | null | undefined,
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): string {
  const envCache = (env.POB2_CACHE_DIR ?? "").trim();
  if (envCache.length > 0) {
    return path.resolve(envCache);
  }
  return path.join(resolveRuntimeDir(runtimeDir, { env }), "cache");
}

export function resolveEngineRoot(
  runtimeDir?: string | null | undefined,
  options: {
    readonly legacyDir?: string | null | undefined;
    readonly env?: Readonly<NodeJS.ProcessEnv> | undefined;
    readonly platform?: NodeJS.Platform | undefined;
  } = {},
): string {
  const env = options.env ?? process.env;
  const envOverride = (env.POB2_ENGINE_DIR ?? "").trim() || (env.POB2_ROOT ?? "").trim();
  if (envOverride.length > 0) {
    return path.resolve(envOverride);
  }
  const managed = path.join(
    resolveRuntimeDir(runtimeDir, { env, platform: options.platform }),
    "engine",
  );
  if (isValidEngineDir(managed, { env, platform: options.platform })) {
    return managed;
  }
  const legacyRaw = options.legacyDir?.trim() || (env.POB2_LEGACY_DIR ?? "").trim();
  if (legacyRaw.length > 0) {
    const legacy = path.resolve(legacyRaw);
    if (isValidEngineDir(legacy, { env, platform: options.platform })) {
      return legacy;
    }
  }
  return managed;
}
