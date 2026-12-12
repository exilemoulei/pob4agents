// SPDX-License-Identifier: GPL-3.0-only
import http from "node:http";
import https from "node:https";
import type net from "node:net";
import tls from "node:tls";
import zlib from "node:zlib";
import { MAX_PAYLOAD_BYTES, PayloadSizeError } from "../guards.js";
import { sanitizeDiagnosticText } from "./html_parser.js";

export const POE2DB_USER_AGENT = "pob4agents-data-pipeline/0.1";
const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const DEFAULT_BODY_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

export class InvalidArgsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidArgsError";
  }
}

export interface ParsedProxyConfig {
  readonly protocol: "http:" | "https:";
  readonly hostname: string;
  readonly port: number;
  readonly authHeader?: string | undefined;
}

export interface FetchHtmlOptions {
  readonly proxyUrl?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly connectTimeoutMs?: number | undefined;
  readonly bodyTimeoutMs?: number | undefined;
  readonly maxBytes?: number | undefined;
  readonly userAgent?: string | undefined;
}

export interface FetchHtmlResult {
  readonly status: number;
  readonly html: string;
  readonly bytes: number;
  readonly finalUrl: string;
}

const INVALID_PERCENT_RE = /%(?![0-9a-fA-F]{2})/;

export function sanitizeUrlForDiagnostic(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.username = "";
    parsed.password = "";
    return sanitizeDiagnosticText(parsed.toString(), 160);
  } catch {
    return sanitizeDiagnosticText(rawUrl.replace(/\/\/[^/@\s]+@/g, "//***@"), 160);
  }
}

function decodeCredentialComponent(raw: string, fieldName: string): string {
  if (INVALID_PERCENT_RE.test(raw)) {
    throw new InvalidArgsError(
      `Invalid percent-encoding in proxy ${fieldName}; percent-encode literal '%' as '%25'.`,
    );
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new InvalidArgsError(`Malformed percent-encoding in proxy ${fieldName}.`);
  }
}

/**
 * Parses and validates an HTTP/HTTPS proxy URL. Explicitly rejects unimplemented protocols
 * (e.g. `socks5://`) and validates percent-encoded credentials without leaking secrets.
 */
export function parseProxyUrl(rawProxy: string): ParsedProxyConfig {
  const trimmed = rawProxy.trim();
  if (trimmed.length === 0) {
    throw new InvalidArgsError("Proxy URL must not be empty.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidArgsError(`Invalid proxy URL: '${sanitizeUrlForDiagnostic(trimmed)}'`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new InvalidArgsError(
      `Unsupported proxy protocol '${sanitizeDiagnosticText(parsed.protocol, 24)}'; only http:// and https:// proxies are supported.`,
    );
  }
  if (parsed.hostname.length === 0) {
    throw new InvalidArgsError("Proxy URL is missing a hostname.");
  }
  const port =
    parsed.port.length > 0
      ? Number.parseInt(parsed.port, 10)
      : parsed.protocol === "https:"
        ? 443
        : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new InvalidArgsError(`Invalid proxy port in '${sanitizeUrlForDiagnostic(trimmed)}'`);
  }

  let authHeader: string | undefined;
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    const user = decodeCredentialComponent(parsed.username, "username");
    const pass = decodeCredentialComponent(parsed.password, "password");
    authHeader = `Basic ${Buffer.from(`${user}:${pass}`, "utf8").toString("base64")}`;
  }

  return {
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port,
    ...(authHeader !== undefined ? { authHeader } : {}),
  };
}

function isBypassedByNoProxy(targetHost: string, noProxyRaw: string | undefined): boolean {
  if (noProxyRaw === undefined || noProxyRaw.trim().length === 0) {
    return false;
  }
  const host = targetHost.toLowerCase();
  for (const part of noProxyRaw.split(",")) {
    const rule = part.trim().toLowerCase();
    if (rule.length === 0) {
      continue;
    }
    if (rule === "*") {
      return true;
    }
    const cleanRule = rule.startsWith(".") ? rule.slice(1) : rule;
    if (host === cleanRule || host.endsWith(`.${cleanRule}`)) {
      return true;
    }
  }
  return false;
}

export function resolveProxyForTarget(
  target: URL,
  explicitProxyUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ParsedProxyConfig | null {
  if (explicitProxyUrl !== undefined && explicitProxyUrl.trim().length > 0) {
    return parseProxyUrl(explicitProxyUrl);
  }
  const noProxy = env.NO_PROXY ?? env.no_proxy;
  if (isBypassedByNoProxy(target.hostname, noProxy)) {
    return null;
  }
  const envProxy =
    env.POB2_PROXY ??
    (target.protocol === "https:"
      ? (env.HTTPS_PROXY ?? env.https_proxy ?? env.HTTP_PROXY ?? env.http_proxy)
      : (env.HTTP_PROXY ?? env.http_proxy));
  if (envProxy === undefined || envProxy.trim().length === 0) {
    return null;
  }
  return parseProxyUrl(envProxy);
}

function openConnectTunnel(
  proxy: ParsedProxyConfig,
  targetHost: string,
  targetPort: number,
  connectTimeoutMs: number,
): Promise<net.Socket> {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    const headers: http.OutgoingHttpHeaders = {
      Host: `${targetHost}:${targetPort}`,
      "Proxy-Connection": "Keep-Alive",
    };
    if (proxy.authHeader !== undefined) {
      headers["Proxy-Authorization"] = proxy.authHeader;
    }

    const transport = proxy.protocol === "https:" ? https : http;
    const connectReq = transport.request({
      host: proxy.hostname,
      port: proxy.port,
      method: "CONNECT",
      path: `${targetHost}:${targetPort}`,
      headers,
    });

    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      connectReq.destroy();
      rejectPromise(
        new Error(
          `Proxy CONNECT timeout after ${connectTimeoutMs}ms to ${sanitizeDiagnosticText(proxy.hostname, 80)}:${proxy.port}`,
        ),
      );
    }, connectTimeoutMs);

    connectReq.once("connect", (res, socket) => {
      clearTimeout(timer);
      if (settled) {
        socket.destroy();
        return;
      }
      if (res.statusCode !== 200) {
        settled = true;
        socket.destroy();
        connectReq.destroy();
        rejectPromise(
          new Error(
            `Proxy CONNECT failed with HTTP ${String(res.statusCode ?? 0)} for ${sanitizeDiagnosticText(targetHost, 80)}:${targetPort}`,
          ),
        );
        return;
      }
      settled = true;
      resolvePromise(socket);
    });

    connectReq.once("error", (err) => {
      clearTimeout(timer);
      if (settled) {
        return;
      }
      settled = true;
      connectReq.destroy();
      rejectPromise(err);
    });

    connectReq.end();
  });
}

function isZlibOutputLimitError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const code = Reflect.get(err, "code");
  return (
    code === "ERR_BUFFER_TOO_LARGE" ||
    (err instanceof RangeError && /output length|maxOutputLength/i.test(err.message))
  );
}

function decodeCompressedBody(
  raw: Buffer,
  encodingHeader: string | undefined,
  maxBytes: number,
  urlForDiag: string,
): string {
  const enc = (encodingHeader ?? "").trim().toLowerCase();
  try {
    if (enc === "gzip") {
      return zlib.gunzipSync(raw, { maxOutputLength: maxBytes }).toString("utf8");
    }
    if (enc === "deflate") {
      return zlib.inflateSync(raw, { maxOutputLength: maxBytes }).toString("utf8");
    }
    if (enc === "br") {
      return zlib.brotliDecompressSync(raw, { maxOutputLength: maxBytes }).toString("utf8");
    }
  } catch (err) {
    if (isZlibOutputLimitError(err)) {
      throw new PayloadSizeError(urlForDiag, maxBytes + 1, maxBytes);
    }
    throw err;
  }
  if (raw.byteLength > maxBytes) {
    throw new PayloadSizeError(urlForDiag, raw.byteLength, maxBytes);
  }
  return raw.toString("utf8");
}

function sendSingleHtmlRequest(
  target: URL,
  proxy: ParsedProxyConfig | null,
  tunnelSocket: net.Socket | null,
  options: {
    readonly connectTimeoutMs: number;
    readonly bodyTimeoutMs: number;
    readonly maxBytes: number;
    readonly userAgent: string;
  },
): Promise<{
  readonly status: number;
  readonly location?: string | undefined;
  readonly html: string;
  readonly bytes: number;
}> {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    let bodyTimer: NodeJS.Timeout | null = null;
    let activeTlsSocket: tls.TLSSocket | null = null;
    const isHttps = target.protocol === "https:";
    const targetPort =
      target.port.length > 0 ? Number.parseInt(target.port, 10) : isHttps ? 443 : 80;
    const headers: http.OutgoingHttpHeaders = {
      "User-Agent": options.userAgent,
      Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "close",
      Host: target.host,
    };

    let req: http.ClientRequest;
    if (isHttps && tunnelSocket !== null) {
      const tlsSocket = tls.connect({
        socket: tunnelSocket,
        servername: target.hostname,
      });
      activeTlsSocket = tlsSocket;
      req = https.request({
        host: target.hostname,
        port: targetPort,
        method: "GET",
        path: `${target.pathname}${target.search}`,
        headers,
        agent: false,
        createConnection: () => tlsSocket,
      });
    } else if (!isHttps && proxy !== null) {
      if (proxy.authHeader !== undefined) {
        headers["Proxy-Authorization"] = proxy.authHeader;
      }
      const proxyTransport = proxy.protocol === "https:" ? https : http;
      req = proxyTransport.request({
        host: proxy.hostname,
        port: proxy.port,
        method: "GET",
        path: target.toString(),
        headers,
      });
    } else {
      const transport = isHttps ? https : http;
      req = transport.request({
        protocol: target.protocol,
        hostname: target.hostname,
        port: targetPort,
        method: "GET",
        path: `${target.pathname}${target.search}`,
        headers,
      });
    }

    const cleanupTimers = (): void => {
      clearTimeout(connectTimer);
      if (bodyTimer !== null) {
        clearTimeout(bodyTimer);
        bodyTimer = null;
      }
    };

    const destroyTunnelSockets = (): void => {
      if (activeTlsSocket !== null && !activeTlsSocket.destroyed) {
        activeTlsSocket.destroy();
      }
      if (tunnelSocket !== null && !tunnelSocket.destroyed) {
        tunnelSocket.destroy();
      }
    };

    const fail = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanupTimers();
      req.destroy();
      destroyTunnelSockets();
      rejectPromise(err);
    };

    // Mount connect timeout AFTER request(...) returns, clear in response headers callback.
    const connectTimer = setTimeout(() => {
      fail(
        new Error(
          `HTTP connect timeout after ${options.connectTimeoutMs}ms for ${sanitizeUrlForDiagnostic(target.toString())}`,
        ),
      );
    }, options.connectTimeoutMs);

    req.once("response", (res) => {
      clearTimeout(connectTimer);
      const status = res.statusCode ?? 0;
      const locHeader = res.headers.location;
      const location = Array.isArray(locHeader) ? locHeader[0] : locHeader;

      if (status >= 300 && status < 400 && location !== undefined) {
        res.destroy();
        if (!settled) {
          settled = true;
          cleanupTimers();
          req.destroy();
          destroyTunnelSockets();
          resolvePromise({ status, location, html: "", bytes: 0 });
        }
        return;
      }

      bodyTimer = setTimeout(() => {
        res.destroy();
        fail(
          new Error(
            `HTTP body timeout after ${options.bodyTimeoutMs}ms for ${sanitizeUrlForDiagnostic(target.toString())}`,
          ),
        );
      }, options.bodyTimeoutMs);

      const chunks: Buffer[] = [];
      let totalBytes = 0;

      res.on("data", (chunk: Buffer | string) => {
        const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
        totalBytes += buf.byteLength;
        if (totalBytes > options.maxBytes) {
          res.destroy();
          fail(
            new PayloadSizeError(
              sanitizeUrlForDiagnostic(target.toString()),
              totalBytes,
              options.maxBytes,
            ),
          );
          return;
        }
        chunks.push(buf);
      });

      res.once("end", () => {
        if (settled) {
          return;
        }
        cleanupTimers();
        destroyTunnelSockets();
        try {
          const raw = Buffer.concat(chunks, totalBytes);
          const encHeader = res.headers["content-encoding"];
          const enc = Array.isArray(encHeader) ? encHeader[0] : encHeader;
          const html = decodeCompressedBody(
            raw,
            enc,
            options.maxBytes,
            sanitizeUrlForDiagnostic(target.toString()),
          );
          settled = true;
          resolvePromise({ status, html, bytes: Buffer.byteLength(html, "utf8") });
        } catch (err) {
          fail(err instanceof Error ? err : new Error(String(err)));
        }
      });

      res.once("error", (err) => {
        fail(err instanceof Error ? err : new Error(String(err)));
      });
    });

    req.once("error", (err) => {
      fail(err instanceof Error ? err : new Error(String(err)));
    });

    req.end();
  });
}

/**
 * Fetches an HTML page over HTTP/HTTPS with full proxy support, explicit unsupported-protocol
 * rejection, CONNECT socket cleanup, separate connect/body timeouts, and bounded redirects.
 */
export async function fetchHtmlWithProxy(
  rawUrl: string,
  options: FetchHtmlOptions = {},
): Promise<FetchHtmlResult> {
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const bodyTimeoutMs = options.bodyTimeoutMs ?? DEFAULT_BODY_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_PAYLOAD_BYTES;
  const userAgent = options.userAgent ?? POE2DB_USER_AGENT;
  const env = options.env ?? process.env;

  let currentUrl: URL;
  try {
    currentUrl = new URL(rawUrl);
  } catch {
    throw new InvalidArgsError(`Invalid URL: '${sanitizeUrlForDiagnostic(rawUrl)}'`);
  }
  if (currentUrl.protocol !== "http:" && currentUrl.protocol !== "https:") {
    throw new InvalidArgsError(
      `Unsupported URL protocol '${sanitizeDiagnosticText(currentUrl.protocol, 24)}'.`,
    );
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const proxy = resolveProxyForTarget(currentUrl, options.proxyUrl, env);
    let tunnelSocket: net.Socket | null = null;
    if (currentUrl.protocol === "https:" && proxy !== null) {
      const targetPort = currentUrl.port.length > 0 ? Number.parseInt(currentUrl.port, 10) : 443;
      tunnelSocket = await openConnectTunnel(
        proxy,
        currentUrl.hostname,
        targetPort,
        connectTimeoutMs,
      );
    }

    const res = await sendSingleHtmlRequest(currentUrl, proxy, tunnelSocket, {
      connectTimeoutMs,
      bodyTimeoutMs,
      maxBytes,
      userAgent,
    });

    if (res.status >= 300 && res.status < 400 && res.location !== undefined) {
      if (hop === MAX_REDIRECTS) {
        throw new Error(
          `Too many redirects (${MAX_REDIRECTS}) while fetching ${sanitizeUrlForDiagnostic(rawUrl)}`,
        );
      }
      const nextUrl = new URL(res.location, currentUrl);
      if (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") {
        throw new Error(
          `Blocked redirect to unsupported protocol '${sanitizeDiagnosticText(nextUrl.protocol, 24)}'.`,
        );
      }
      currentUrl = nextUrl;
      continue;
    }

    return {
      status: res.status,
      html: res.html,
      bytes: res.bytes,
      finalUrl: currentUrl.toString(),
    };
  }

  throw new Error(`Unreachable redirect termination for ${sanitizeUrlForDiagnostic(rawUrl)}`);
}
