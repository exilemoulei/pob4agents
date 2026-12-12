// SPDX-License-Identifier: GPL-3.0-only
import path from "node:path";
import { AppError, EXIT_CODES, isLoopbackHost, isTruthyEnv, POB2_ENV_KEYS } from "@pob4agents/core";
import { resolveEngineRoot, resolveRuntimeDir } from "@pob4agents/updater";

export const MCP_HEALTH_SERVICE_NAME = "pob2-mcp" as const;
export const DEFAULT_MCP_SERVER_NAME = "p4a2" as const;
export const MCP_SERVER_VERSION = "0.2.2" as const;

const MAX_MCP_SERVER_NAME_LENGTH = 64;
const MAX_MCP_SERVER_TITLE_LENGTH = 128;

export type TrustProxyMode = "none" | "cloudflare";

export interface McpServerConfig {
  readonly serverName: string;
  readonly serverTitle: string;
  readonly host: string;
  readonly port: number;
  readonly publicUrl: string | undefined;
  readonly trustProxy: TrustProxyMode;
  readonly corsOrigin: string;
  readonly dataDir: string;
  readonly runtimeDir: string;
  readonly engineDir: string;
  readonly assetsDir: string | undefined;
  readonly metaDir: string | undefined;
  readonly bricksPath: string | undefined;
  readonly poolSize: number;
  readonly maxQueueDepth: number;
  readonly requestTimeoutMs: number;
  readonly cacheMaxEntries: number;
  readonly cacheMaxTotalBytes: number;
  readonly cacheTtlMs: number;
  readonly maxResponseBytes: number;
  readonly rateLimitMcpPerMin: number;
  readonly rateLimitUserPerMin: number;
  readonly rateLimitDcrPerHour: number;
  readonly rateLimitOAuthPerMin: number;
  readonly maxDcrClients: number;
  readonly allowDevUnauthenticated: boolean;
  readonly offline: boolean;
  readonly cookbookInternalUrl: string | undefined;
  readonly cookbookAgentToken: string | undefined;
  readonly cookbookTimeoutMs: number;
}

export interface McpServerConfigOverrides {
  readonly serverName?: string | undefined;
  readonly serverTitle?: string | undefined;
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly publicUrl?: string | undefined;
  readonly trustProxy?: TrustProxyMode | undefined;
  readonly corsOrigin?: string | undefined;
  readonly dataDir?: string | undefined;
  readonly runtimeDir?: string | undefined;
  readonly engineDir?: string | undefined;
  readonly assetsDir?: string | undefined;
  readonly metaDir?: string | undefined;
  readonly bricksPath?: string | undefined;
  readonly poolSize?: number | undefined;
  readonly maxQueueDepth?: number | undefined;
  readonly requestTimeoutMs?: number | undefined;
  readonly cacheMaxEntries?: number | undefined;
  readonly cacheMaxTotalBytes?: number | undefined;
  readonly cacheTtlMs?: number | undefined;
  readonly maxResponseBytes?: number | undefined;
  readonly rateLimitMcpPerMin?: number | undefined;
  readonly rateLimitUserPerMin?: number | undefined;
  readonly rateLimitDcrPerHour?: number | undefined;
  readonly rateLimitOAuthPerMin?: number | undefined;
  readonly maxDcrClients?: number | undefined;
  readonly allowDevUnauthenticated?: boolean | undefined;
  readonly offline?: boolean | undefined;
  readonly cookbookInternalUrl?: string | undefined;
  readonly cookbookAgentToken?: string | undefined;
  readonly cookbookTimeoutMs?: number | undefined;
}

export const DEFAULT_MCP_HOST = "127.0.0.1" as const;
export const DEFAULT_MCP_CORS_ORIGIN = "*" as const;
export const DEFAULT_MCP_PORT = 38420 as const;
export const DEFAULT_MCP_POOL_SIZE = 1 as const;
export const MAX_MCP_POOL_SIZE = 2 as const;
export const DEFAULT_MCP_MAX_QUEUE_DEPTH = 8 as const;
export const DEFAULT_MCP_REQUEST_TIMEOUT_MS = 60_000 as const;
export const DEFAULT_MCP_CACHE_MAX_ENTRIES = 200 as const;
export const DEFAULT_MCP_CACHE_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
export const DEFAULT_MCP_CACHE_TTL_MS = 30 * 60 * 1000;
export const DEFAULT_MCP_MAX_RESPONSE_BYTES = 24_000 as const;
export const DEFAULT_MCP_RATE_LIMIT_PER_MIN = 600 as const;
export const DEFAULT_MCP_RATE_LIMIT_USER_PER_MIN = 240 as const;
export const DEFAULT_MCP_RATE_LIMIT_DCR_PER_HOUR = 10 as const;
export const DEFAULT_MCP_RATE_LIMIT_OAUTH_PER_MIN = 30 as const;
export const DEFAULT_MCP_MAX_DCR_CLIENTS = 500 as const;
export const DEFAULT_MCP_COOKBOOK_TIMEOUT_MS = 5_000 as const;

export function parseEnvInt(
  raw: string | undefined,
  name: string,
  fallback: number,
  bounds: { readonly min: number; readonly max: number },
): number {
  if (raw === undefined || raw.trim().length === 0) {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      `Environment variable ${name} must be an integer.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < bounds.min || parsed > bounds.max) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      `Environment variable ${name} must be between ${bounds.min} and ${bounds.max}.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return parsed;
}

function parseTrustProxy(raw: string | undefined): TrustProxyMode {
  if (raw === undefined || raw.trim().length === 0) {
    return "none";
  }
  const low = raw.trim().toLowerCase();
  if (low === "none" || low === "cloudflare") {
    return low;
  }
  throw new AppError(
    "POE2-INVALID-ARGS",
    "InvalidArgs",
    "POB2_MCP_TRUST_PROXY must be 'none' or 'cloudflare'.",
    { exitCode: EXIT_CODES.INVALID_ARGS },
  );
}

function normalizePublicUrl(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim().length === 0) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "POB2_MCP_PUBLIC_URL must be a valid http(s) URL.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "POB2_MCP_PUBLIC_URL must use http or https.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return parsed.toString().replace(/\/+$/, "");
}

function parseTruthyFlag(raw: string | undefined): boolean {
  if (raw === undefined) {
    return false;
  }
  const low = raw.trim().toLowerCase();
  return low === "1" || low === "true" || low === "yes";
}

export function resolveBoundedInt(
  override: number | undefined,
  envRaw: string | undefined,
  envName: string,
  fallback: number,
  bounds: { readonly min: number; readonly max: number },
): number {
  if (override !== undefined) {
    if (!Number.isInteger(override) || override < bounds.min || override > bounds.max) {
      throw new AppError(
        "POE2-INVALID-ARGS",
        "InvalidArgs",
        `${envName} must be an integer between ${bounds.min} and ${bounds.max}.`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
      );
    }
    return override;
  }
  return parseEnvInt(envRaw, envName, fallback, bounds);
}

export function normalizeLoopbackCookbookInternalUrl(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim().length === 0) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "POB2_COOKBOOK_INTERNAL_URL must be a valid loopback http(s) URL.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    !isLoopbackHost(parsed.hostname)
  ) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "POB2_COOKBOOK_INTERNAL_URL must use http(s) on a loopback host (127.0.0.1, ::1, or localhost) without credentials.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return parsed.toString();
}

function normalizeCorsOrigin(raw: string | undefined): string {
  if (raw === undefined || raw.trim().length === 0) {
    return DEFAULT_MCP_CORS_ORIGIN;
  }
  const trimmed = raw.trim();
  if (trimmed === "*") {
    return "*";
  }
  if (/[\r\n\u2028\u2029\s,]/.test(trimmed)) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "POB2_MCP_CORS_ORIGIN must be '*' or a single http(s) origin.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "POB2_MCP_CORS_ORIGIN must be '*' or a valid http(s) origin.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.pathname !== "/" ||
    parsed.search.length > 0 ||
    parsed.hash.length > 0
  ) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "POB2_MCP_CORS_ORIGIN must be '*' or a bare http(s) origin without path, query, or credentials.",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return parsed.origin;
}

function hasControlOrLineBreak(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      return true;
    }
  }
  return false;
}

function normalizeMcpServerName(
  raw: string | undefined,
  envName: string = POB2_ENV_KEYS.MCP_SERVER_NAME,
): string {
  if (raw === undefined) {
    return DEFAULT_MCP_SERVER_NAME;
  }
  if (hasControlOrLineBreak(raw)) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      `${envName} must be a single-line non-whitespace identifier (max ${MAX_MCP_SERVER_NAME_LENGTH} characters).`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return DEFAULT_MCP_SERVER_NAME;
  }
  if (/\s/.test(trimmed) || trimmed.length > MAX_MCP_SERVER_NAME_LENGTH) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      `${envName} must be a single-line non-whitespace identifier (max ${MAX_MCP_SERVER_NAME_LENGTH} characters).`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return trimmed;
}

export function normalizeMcpServerTitle(
  raw: string | undefined,
  fallback: string,
  envName: string = POB2_ENV_KEYS.MCP_SERVER_TITLE,
  options: { readonly allowBlankFallback?: boolean | undefined } = {},
): string {
  if (raw === undefined) {
    return fallback;
  }
  if (hasControlOrLineBreak(raw)) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      `${envName} must be a single-line display name (max ${MAX_MCP_SERVER_TITLE_LENGTH} characters).`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    if (options.allowBlankFallback === false) {
      throw new AppError(
        "POE2-INVALID-ARGS",
        "InvalidArgs",
        `${envName} must be a non-empty single-line display name (max ${MAX_MCP_SERVER_TITLE_LENGTH} characters).`,
        { exitCode: EXIT_CODES.INVALID_ARGS },
      );
    }
    return fallback;
  }
  if (trimmed.length > MAX_MCP_SERVER_TITLE_LENGTH) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      `${envName} must be a single-line display name (max ${MAX_MCP_SERVER_TITLE_LENGTH} characters).`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return trimmed;
}

export function resolveMcpServerIdentity(
  overrides: {
    readonly serverName?: string | undefined;
    readonly serverTitle?: string | undefined;
  },
  env: Readonly<NodeJS.ProcessEnv>,
): { readonly serverName: string; readonly serverTitle: string } {
  const serverName = normalizeMcpServerName(
    overrides.serverName ?? env[POB2_ENV_KEYS.MCP_SERVER_NAME],
    POB2_ENV_KEYS.MCP_SERVER_NAME,
  );
  const serverTitle = normalizeMcpServerTitle(
    overrides.serverTitle ?? env[POB2_ENV_KEYS.MCP_SERVER_TITLE],
    serverName,
    POB2_ENV_KEYS.MCP_SERVER_TITLE,
  );
  return { serverName, serverTitle };
}

export function nonEmptyEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed !== undefined && trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Load and validate `McpServerConfig` from explicit overrides and environment variables.
 * Only `apps/mcp` reads `process.env`; all inner modules receive the resolved config object.
 */
export function loadMcpServerConfig(
  overrides: McpServerConfigOverrides = {},
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): McpServerConfig {
  const { serverName, serverTitle } = resolveMcpServerIdentity(overrides, env);
  const runtimeDir = path.resolve(
    nonEmptyEnv(overrides.runtimeDir) ?? resolveRuntimeDir(undefined, env),
  );
  const engineDir = path.resolve(
    nonEmptyEnv(overrides.engineDir) ?? resolveEngineRoot(runtimeDir, { env }),
  );
  const dataDir = path.resolve(
    nonEmptyEnv(overrides.dataDir) ??
      nonEmptyEnv(env.POB2_MCP_DATA_DIR) ??
      path.join(runtimeDir, "mcp"),
  );

  const host = nonEmptyEnv(overrides.host) ?? nonEmptyEnv(env.POB2_MCP_HOST) ?? DEFAULT_MCP_HOST;
  const allowDevUnauthenticated =
    overrides.allowDevUnauthenticated ??
    (parseTruthyFlag(env.POB2_MCP_ALLOW_DEV_UNAUTH) || parseTruthyFlag(env.POB2_MCP_DEV_NO_AUTH));
  if (allowDevUnauthenticated && !isLoopbackHost(host)) {
    throw new AppError(
      "POE2-INVALID-ARGS",
      "InvalidArgs",
      "allowDevUnauthenticated (POB2_MCP_ALLOW_DEV_UNAUTH) is only permitted on loopback hosts (127.0.0.1, localhost, ::1).",
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }

  const port = resolveBoundedInt(
    overrides.port,
    env.POB2_MCP_PORT,
    "POB2_MCP_PORT",
    DEFAULT_MCP_PORT,
    {
      min: 0,
      max: 65535,
    },
  );
  const poolSize = resolveBoundedInt(
    overrides.poolSize,
    env.POB2_MCP_POOL_SIZE,
    "POB2_MCP_POOL_SIZE",
    DEFAULT_MCP_POOL_SIZE,
    { min: 1, max: MAX_MCP_POOL_SIZE },
  );
  const maxQueueDepth = resolveBoundedInt(
    overrides.maxQueueDepth,
    env.POB2_MCP_MAX_QUEUE,
    "POB2_MCP_MAX_QUEUE",
    DEFAULT_MCP_MAX_QUEUE_DEPTH,
    { min: 0, max: 128 },
  );
  const requestTimeoutMs = resolveBoundedInt(
    overrides.requestTimeoutMs,
    env.POB2_MCP_REQUEST_TIMEOUT_MS,
    "POB2_MCP_REQUEST_TIMEOUT_MS",
    DEFAULT_MCP_REQUEST_TIMEOUT_MS,
    { min: 100, max: 120_000 },
  );
  const cacheMaxEntries = resolveBoundedInt(
    overrides.cacheMaxEntries,
    env.POB2_MCP_CACHE_MAX_ENTRIES,
    "POB2_MCP_CACHE_MAX_ENTRIES",
    DEFAULT_MCP_CACHE_MAX_ENTRIES,
    { min: 1, max: 10_000 },
  );
  const cacheMaxTotalBytes = resolveBoundedInt(
    overrides.cacheMaxTotalBytes,
    env.POB2_MCP_CACHE_MAX_BYTES,
    "POB2_MCP_CACHE_MAX_BYTES",
    DEFAULT_MCP_CACHE_MAX_TOTAL_BYTES,
    { min: 4096, max: 1024 * 1024 * 1024 },
  );
  const cacheTtlMs = resolveBoundedInt(
    overrides.cacheTtlMs,
    env.POB2_MCP_CACHE_TTL_MS,
    "POB2_MCP_CACHE_TTL_MS",
    DEFAULT_MCP_CACHE_TTL_MS,
    { min: 1_000, max: 24 * 60 * 60 * 1000 },
  );
  const maxResponseBytes = resolveBoundedInt(
    overrides.maxResponseBytes,
    env.POB2_MCP_MAX_RESPONSE_BYTES,
    "POB2_MCP_MAX_RESPONSE_BYTES",
    DEFAULT_MCP_MAX_RESPONSE_BYTES,
    { min: 512, max: 512_000 },
  );
  const rateLimitMcpPerMin = resolveBoundedInt(
    overrides.rateLimitMcpPerMin,
    env.POB2_MCP_RATE_LIMIT_MCP_PER_MIN,
    "POB2_MCP_RATE_LIMIT_MCP_PER_MIN",
    DEFAULT_MCP_RATE_LIMIT_PER_MIN,
    { min: 1, max: 10_000 },
  );
  const rateLimitUserPerMin = resolveBoundedInt(
    overrides.rateLimitUserPerMin,
    env.POB2_MCP_RATE_LIMIT_USER_PER_MIN,
    "POB2_MCP_RATE_LIMIT_USER_PER_MIN",
    DEFAULT_MCP_RATE_LIMIT_USER_PER_MIN,
    { min: 1, max: 10_000 },
  );
  const rateLimitDcrPerHour = resolveBoundedInt(
    overrides.rateLimitDcrPerHour,
    env.POB2_MCP_RATE_LIMIT_DCR_PER_HOUR,
    "POB2_MCP_RATE_LIMIT_DCR_PER_HOUR",
    DEFAULT_MCP_RATE_LIMIT_DCR_PER_HOUR,
    { min: 1, max: 1_000 },
  );
  const rateLimitOAuthPerMin = resolveBoundedInt(
    overrides.rateLimitOAuthPerMin,
    env.POB2_MCP_RATE_LIMIT_OAUTH_PER_MIN,
    "POB2_MCP_RATE_LIMIT_OAUTH_PER_MIN",
    DEFAULT_MCP_RATE_LIMIT_OAUTH_PER_MIN,
    { min: 1, max: 10_000 },
  );
  const maxDcrClients = resolveBoundedInt(
    overrides.maxDcrClients,
    env.POB2_MCP_MAX_DCR_CLIENTS,
    "POB2_MCP_MAX_DCR_CLIENTS",
    DEFAULT_MCP_MAX_DCR_CLIENTS,
    { min: 1, max: 50_000 },
  );
  const cookbookTimeoutMs = resolveBoundedInt(
    overrides.cookbookTimeoutMs,
    env.POB2_COOKBOOK_TIMEOUT_MS,
    "POB2_COOKBOOK_TIMEOUT_MS",
    DEFAULT_MCP_COOKBOOK_TIMEOUT_MS,
    { min: 50, max: 30_000 },
  );
  const cookbookInternalUrl = normalizeLoopbackCookbookInternalUrl(
    overrides.cookbookInternalUrl ?? env[POB2_ENV_KEYS.COOKBOOK_INTERNAL_URL],
  );
  const cookbookAgentToken =
    nonEmptyEnv(overrides.cookbookAgentToken) ??
    nonEmptyEnv(env[POB2_ENV_KEYS.COOKBOOK_AGENT_TOKEN]);

  return {
    serverName,
    serverTitle,
    host,
    port,
    publicUrl: normalizePublicUrl(overrides.publicUrl ?? env.POB2_MCP_PUBLIC_URL),
    trustProxy: overrides.trustProxy ?? parseTrustProxy(env.POB2_MCP_TRUST_PROXY),
    corsOrigin: normalizeCorsOrigin(overrides.corsOrigin ?? env.POB2_MCP_CORS_ORIGIN),
    dataDir,
    runtimeDir,
    engineDir,
    assetsDir: nonEmptyEnv(overrides.assetsDir) ?? nonEmptyEnv(env.POB2_ASSETS_DIR),
    metaDir: nonEmptyEnv(overrides.metaDir) ?? nonEmptyEnv(env.POB2_META_FIXTURE_DIR),
    bricksPath:
      nonEmptyEnv(overrides.bricksPath) ?? nonEmptyEnv(env[POB2_ENV_KEYS.WAYSTONE_BRICKS_PATH]),
    poolSize,
    maxQueueDepth,
    requestTimeoutMs,
    cacheMaxEntries,
    cacheMaxTotalBytes,
    cacheTtlMs,
    maxResponseBytes,
    rateLimitMcpPerMin,
    rateLimitUserPerMin,
    rateLimitDcrPerHour,
    rateLimitOAuthPerMin,
    maxDcrClients,
    allowDevUnauthenticated,
    offline: overrides.offline ?? isTruthyEnv(env.POB2_OFFLINE),
    cookbookInternalUrl,
    cookbookAgentToken,
    cookbookTimeoutMs,
  };
}
