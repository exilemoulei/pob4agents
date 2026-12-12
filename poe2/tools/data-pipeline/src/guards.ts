// SPDX-License-Identifier: GPL-3.0-only

export const MAX_JSON_DEPTH = 32;
export const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024;
export const TOTAL_BUNDLE_BUDGET_BYTES = 2_097_152;

export const DNT_ITEM_RE = /\[DNT\]|Playtest|\(not visible to players\)/i;

export class DepthGuardError extends Error {
  readonly label: string;
  readonly maxDepth: number;

  constructor(label: string, maxDepth: number) {
    super(`DepthGuard FATAL for ${label}: JSON nesting exceeds max depth ${maxDepth}`);
    this.name = "DepthGuardError";
    this.label = label;
    this.maxDepth = maxDepth;
  }
}

export class PayloadSizeError extends Error {
  readonly label: string;
  readonly actualBytes: number;
  readonly maxBytes: number;

  constructor(label: string, actualBytes: number, maxBytes: number) {
    super(
      `PayloadSizeGuard FATAL for ${label}: ${actualBytes} bytes exceeds max ${maxBytes} bytes`,
    );
    this.name = "PayloadSizeError";
    this.label = label;
    this.actualBytes = actualBytes;
    this.maxBytes = maxBytes;
  }
}

/**
 * Iterative (stack-safe) JSON depth guard. Rejects any object/array nested deeper than `maxDepth`.
 */
function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function assertJsonDepth(
  value: unknown,
  label = "payload",
  maxDepth = MAX_JSON_DEPTH,
): void {
  const stack: Array<{ readonly val: unknown; readonly depth: number }> = [
    { val: value, depth: 0 },
  ];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      continue;
    }
    if (current.depth > maxDepth) {
      throw new DepthGuardError(label, maxDepth);
    }
    const val = current.val;
    if (isUnknownArray(val)) {
      if (current.depth + 1 > maxDepth && val.length > 0) {
        throw new DepthGuardError(label, maxDepth);
      }
      for (let i = 0; i < val.length; i += 1) {
        stack.push({ val: val[i], depth: current.depth + 1 });
      }
    } else if (isUnknownRecord(val)) {
      const values: readonly unknown[] = Object.values(val);
      if (current.depth + 1 > maxDepth && values.length > 0) {
        throw new DepthGuardError(label, maxDepth);
      }
      for (let i = 0; i < values.length; i += 1) {
        stack.push({ val: values[i], depth: current.depth + 1 });
      }
    }
  }
}

export function parseJsonSafely(
  text: string,
  label: string,
  maxBytes = MAX_PAYLOAD_BYTES,
  maxDepth = MAX_JSON_DEPTH,
): unknown {
  const actualBytes = Buffer.byteLength(text, "utf8");
  if (actualBytes > maxBytes) {
    throw new PayloadSizeError(label, actualBytes, maxBytes);
  }
  const parsed: unknown = JSON.parse(text);
  assertJsonDepth(parsed, label, maxDepth);
  return parsed;
}

export interface DntCandidate {
  readonly type?: string | undefined;
  readonly name?: string | undefined;
  readonly text?: string | undefined;
  readonly release_state?: string | undefined;
}

export function isDntItem(entry: DntCandidate): boolean {
  if (entry.release_state?.toLowerCase() === "unreleased") {
    return true;
  }
  const combined = `${entry.type ?? ""} ${entry.name ?? ""} ${entry.text ?? ""}`;
  return DNT_ITEM_RE.test(combined);
}
