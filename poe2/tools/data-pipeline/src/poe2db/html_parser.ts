// SPDX-License-Identifier: GPL-3.0-only
import { DNT_ITEM_RE } from "../guards.js";

export type Poe2dbEntityKind = "gem" | "augment" | "passive" | "unique";

const CJK_CHAR_RE = /[\u3400-\u9fff]/;
const DNT_PREFIX_RE = /(?:^|[^A-Za-z0-9])DNT_/i;
const MAX_ZH_NAME_LENGTH = 120;

function hasControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x2028 || code === 0x2029) {
      return true;
    }
  }
  return false;
}

const ENTITY_CLASS_PATTERNS: Readonly<Record<Poe2dbEntityKind, RegExp>> = {
  gem: /\b(?:gemitem|gem_red|gem_green|gem_blue|gem_white)\b/i,
  augment: /\b(?:SoulCore|whiteitem|item_currency)\b/i,
  passive: /\bPassiveSkills\b/i,
  unique: /\bUniqueItem\b/i,
};

const NAMED_HTML_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
]);

/**
 * Sanitizes untrusted text/URLs before embedding in error messages:
 * breaks line separators and bounds length.
 */
export function sanitizeDiagnosticText(raw: string, maxChars = 160): string {
  const flat = raw.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
  return flat.length <= maxChars ? flat : `${flat.slice(0, maxChars - 3)}...`;
}

/**
 * Safely decodes HTML entities including decimal (`&#39;`) and hex (`&#x27;`) codepoints.
 * Out-of-range or surrogate numeric entities (e.g. `&#99999999;`) are left untouched instead
 * of throwing a `RangeError` in `String.fromCodePoint`.
 */
export function decodeHtmlEntities(raw: string): string {
  if (!raw.includes("&")) {
    return raw;
  }
  return raw.replace(
    /&(?:#([0-9]{1,8})|#[xX]([0-9a-fA-F]{1,8})|([A-Za-z]{2,8}));/g,
    (full, dec, hex, named) => {
      if (typeof dec === "string") {
        const code = Number.parseInt(dec, 10);
        if (
          Number.isInteger(code) &&
          code >= 0 &&
          code <= 0x10ffff &&
          (code < 0xd800 || code > 0xdfff)
        ) {
          return String.fromCodePoint(code);
        }
        return full;
      }
      if (typeof hex === "string") {
        const code = Number.parseInt(hex, 16);
        if (
          Number.isInteger(code) &&
          code >= 0 &&
          code <= 0x10ffff &&
          (code < 0xd800 || code > 0xdfff)
        ) {
          return String.fromCodePoint(code);
        }
        return full;
      }
      if (typeof named === "string") {
        return NAMED_HTML_ENTITIES.get(named.toLowerCase()) ?? full;
      }
      return full;
    },
  );
}

function stripHtmlTags(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalizes either a PoE2 English entity name (`Gladiator's Prowess`, `Morrigan's Insight`)
 * or a `poe2db.tw` href slug (`/cn/Gladiators_Prowess`, `/cn/M%C3%B3rrigans_Insight`) into
 * a canonical ASCII lowercase lookup key.
 */
export function normalizePoe2dbSlugKey(raw: string): string {
  let decoded = raw;
  if (raw.includes("%")) {
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      decoded = raw;
    }
  }
  return decoded
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^\/?(?:cn|tw|us|kr|ru|jp|fr|de|th|pt|sp|tr)\//i, "")
    .replace(/[’']/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/**
 * Validates that an extracted PoE2DB Chinese display name is a genuine CJK translation
 * rather than English fallback, `[DNT]`/`DNT_` internal text, or malformed markup.
 */
export function isValidPoe2dbZhName(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_ZH_NAME_LENGTH) {
    return false;
  }
  if (hasControlChar(trimmed)) {
    return false;
  }
  if (trimmed.includes("<") || trimmed.includes(">")) {
    return false;
  }
  if (DNT_ITEM_RE.test(trimmed) || DNT_PREFIX_RE.test(trimmed)) {
    return false;
  }
  return CJK_CHAR_RE.test(trimmed);
}

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

function isSkippableHref(href: string): boolean {
  if (
    href.length === 0 ||
    href.startsWith("#") ||
    href.startsWith("?") ||
    href.startsWith("//") ||
    hasControlChar(href) ||
    URL_SCHEME_RE.test(href)
  ) {
    return true;
  }
  return DNT_ITEM_RE.test(href) || DNT_PREFIX_RE.test(href);
}

function isTagNameBoundaryCode(code: number): boolean {
  return (
    code === 32 || // space
    code === 9 || // \t
    code === 10 || // \n
    code === 13 || // \r
    code === 12 || // \f
    code === 47 || // /
    code === 62 // >
  );
}

const ATTR_CLASS_RE = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const ATTR_HREF_RE = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

function readAttrValue(attrs: string, attrName: "class" | "href"): string {
  const re = attrName === "class" ? ATTR_CLASS_RE : ATTR_HREF_RE;
  const match = re.exec(attrs);
  return match?.[1] ?? match?.[2] ?? "";
}

function hasCssClassToken(classValue: string, tokenLower: string): boolean {
  for (const part of classValue.split(/\s+/)) {
    if (part.toLowerCase() === tokenLower) {
      return true;
    }
  }
  return false;
}

/**
 * Linear O(N) cursor scan for the first `<span class="...<classToken>...">...</span>`
 * inside a small HTML fragment, avoiding regex backtracking on malformed/unclosed markup.
 */
function extractFirstSpanByClassLinear(fragment: string, classTokenLower: string): string | null {
  const lower = fragment.toLowerCase();
  let cursor = 0;
  while (cursor < lower.length) {
    const start = lower.indexOf("<span", cursor);
    if (start === -1) {
      return null;
    }
    const nextIdx = start + 5;
    if (nextIdx >= lower.length || !isTagNameBoundaryCode(lower.charCodeAt(nextIdx))) {
      cursor = nextIdx;
      continue;
    }
    const openEnd = fragment.indexOf(">", nextIdx);
    if (openEnd === -1) {
      return null;
    }
    const attrs = fragment.slice(nextIdx, openEnd);
    const classVal = readAttrValue(attrs, "class");
    if (!hasCssClassToken(classVal, classTokenLower)) {
      cursor = openEnd + 1;
      continue;
    }
    const closeIdx = lower.indexOf("</span>", openEnd + 1);
    if (closeIdx === -1) {
      return null;
    }
    return fragment.slice(openEnd + 1, closeIdx);
  }
  return null;
}

/**
 * Extracts `canonicalSlugKey -> localizedZhName` pairs from a `poe2db.tw/{cn,tw}/...`
 * category HTML page using linear O(N) `indexOf` cursor scanning, strict CSS class filtering,
 * and `Map` storage (prototype-chain immune).
 */
export function extractPoe2dbEntityMap(
  html: string,
  kind: Poe2dbEntityKind,
): ReadonlyMap<string, string> {
  const classRe = ENTITY_CLASS_PATTERNS[kind];
  const result = new Map<string, string>();
  const lower = html.toLowerCase();
  let cursor = 0;

  while (cursor < lower.length) {
    const openStart = lower.indexOf("<a", cursor);
    if (openStart === -1) {
      break;
    }
    const afterTag = openStart + 2;
    if (afterTag >= lower.length || !isTagNameBoundaryCode(lower.charCodeAt(afterTag))) {
      cursor = afterTag;
      continue;
    }
    const openEnd = html.indexOf(">", afterTag);
    if (openEnd === -1) {
      break;
    }
    const attrs = html.slice(afterTag, openEnd);
    const classValue = readAttrValue(attrs, "class");
    if (!classRe.test(classValue)) {
      cursor = openEnd + 1;
      continue;
    }
    const closeIdx = lower.indexOf("</a>", openEnd + 1);
    if (closeIdx === -1) {
      break;
    }
    cursor = closeIdx + 4;

    const inner = html.slice(openEnd + 1, closeIdx);
    if (inner.toLowerCase().includes("<img")) {
      continue;
    }
    const href = readAttrValue(attrs, "href").trim();
    if (isSkippableHref(href)) {
      continue;
    }

    let candidateText: string;
    if (kind === "unique") {
      const uniqueSpan = extractFirstSpanByClassLinear(inner, "uniquename");
      candidateText = uniqueSpan !== null ? stripHtmlTags(uniqueSpan) : stripHtmlTags(inner);
    } else {
      candidateText = stripHtmlTags(inner);
    }

    if (!isValidPoe2dbZhName(candidateText)) {
      continue;
    }
    const slugKey = normalizePoe2dbSlugKey(href);
    if (slugKey.length === 0 || result.has(slugKey)) {
      continue;
    }
    result.set(slugKey, candidateText);
  }

  return result;
}

/**
 * Extracts the localized item/keystone title from a single `poe2db.tw/cn/<Slug>` page
 * (`<div class="itemName ..."><span class="lc">...</span></div>`) in strict O(N) time.
 */
export function extractPoe2dbSingleItemTitleZh(html: string): string | null {
  const lower = html.toLowerCase();
  let cursor = 0;
  while (cursor < lower.length) {
    const openStart = lower.indexOf("<div", cursor);
    if (openStart === -1) {
      return null;
    }
    const afterTag = openStart + 4;
    if (afterTag >= lower.length || !isTagNameBoundaryCode(lower.charCodeAt(afterTag))) {
      cursor = afterTag;
      continue;
    }
    const openEnd = html.indexOf(">", afterTag);
    if (openEnd === -1) {
      return null;
    }
    const attrs = html.slice(afterTag, openEnd);
    const classValue = readAttrValue(attrs, "class");
    if (!hasCssClassToken(classValue, "itemname")) {
      cursor = openEnd + 1;
      continue;
    }
    const closeIdx = lower.indexOf("</div>", openEnd + 1);
    if (closeIdx === -1) {
      return null;
    }
    cursor = closeIdx + 6;

    const body = html.slice(openEnd + 1, closeIdx);
    const lcSpan = extractFirstSpanByClassLinear(body, "lc");
    const text = lcSpan !== null ? stripHtmlTags(lcSpan) : stripHtmlTags(body);
    if (isValidPoe2dbZhName(text)) {
      return text;
    }
  }
  return null;
}

/**
 * HTML completeness sentinel: fails closed when upstream returns a stub, error, or anti-bot
 * shell with fewer parsed entities than expected.
 */
export function assertMinimumEntries(
  map: ReadonlyMap<string, string>,
  minEntries: number,
  label: string,
): void {
  if (map.size < minEntries) {
    throw new Error(
      `PoE2DB HTML completeness sentinel tripped for '${sanitizeDiagnosticText(label, 80)}': parsed ${map.size} entries, expected >= ${minEntries}.`,
    );
  }
}

/**
 * Merges multiple `Map<string, string>` tables in priority order (first non-empty entry wins).
 */
export function mergeEntityMaps(
  ...maps: readonly ReadonlyMap<string, string>[]
): ReadonlyMap<string, string> {
  const merged = new Map<string, string>();
  for (const map of maps) {
    for (const [key, value] of map) {
      if (!merged.has(key)) {
        merged.set(key, value);
      }
    }
  }
  return merged;
}
