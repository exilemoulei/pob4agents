// SPDX-License-Identifier: GPL-3.0-only
import type { Trade2StatsDoc } from "../types.js";

const CJK_CHAR_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const EN_MALFORMED_RE = /[@<>]|\{\}/;
const NON_ELEMENT_EN_RE = /\bnon-(?:fire|cold|lightning|chaos|physical|elemental)\b/;
const NO_NON_EN_RE = /\b(?:no|cannot\s+deal)\s+non-/;
const TAKEN_EN_RE = /\btaken\b/;
const TAKEN_FROM_MANA_RE = /\btaken from mana before life\b/;
const DEAL_EN_RE = /\bdeals?\b/;
const CN_TAKEN_MARKER_RE = /受到|承受|所受|扣除/;
const CN_DEAL_MARKER_RE = /造成/;
const CN_NON_MARKER_RE = /非|以外|之外|除.+外/;
const CN_NEG_MARKER_RE = /不能|无法|不会|不造成|没有|无/;
const EN_NEG_MARKER_RE = /\b(?:cannot|never|can't|no)\b/;
const STARTING_POINT_CLASS_RE = /\bfrom the ([a-z]+)'s starting point\b/;
const NUMERIC_ROLL_RANGE_PAREN_RE =
  /\s*(?:\([+-]?\d+(?:\.\d+)?%?\s*[-–~]\s*[+-]?\d+(?:\.\d+)?%?\)|（[+-]?\d+(?:\.\d+)?[%％]?\s*[-–~]\s*[+-]?\d+(?:\.\d+)?[%％]?）)/g;

const CONFLICT_OPPOSITE_PAIRS: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/\bgains?\b/, /\bloses?\b/],
  [/\bincreased\b/, /\breduced\b/],
  [/\bmore\b/, /\bless\b/],
  [/\badditional\b/, /\bfewer\b/],
  [/\bdeals?\b/, /\btakes?\b/],
  [/\brecover\b/, /\blose\b/],
  [/\bcannot\b/, /\bcan\b/],
  [/\bmaximum\b/, /\bminimum\b/],
];

const CONFLICT_DOMAIN_GROUPS: ReadonlyArray<readonly RegExp[]> = [
  [/\bfire\b/, /\bcold\b/, /\blightning\b/, /\bchaos\b/, /\bphysical\b/],
  [/\blife\b/, /\bmana\b/, /\benergy shield\b/, /\bspirit\b/],
  [/\bstrength\b/, /\bdexterity\b/, /\bintelligence\b/],
  [/\barmour\b/, /\bevasion\b/],
];

const TRADE2_EN_SCOPE_SUFFIXES: readonly string[] = [
  " (Local)",
  " (Global)",
  " (Jewel)",
  " (Charm)",
  " (Flask)",
  " (Tablets)",
];

const TRADE2_CN_SCOPE_SUFFIXES: readonly string[] = [
  " (区域)",
  "(区域)",
  "（区域）",
  " (全域)",
  "(全域)",
  "（全域）",
  " (珠宝)",
  "(珠宝)",
  "（珠宝）",
  " (咒符)",
  "(咒符)",
  "（咒符）",
  " (药剂)",
  "(药剂)",
  "（药剂）",
  " (石板)",
  "(石板)",
  "（石板）",
];

const ZH_STARTING_POINT_CLASSES: ReadonlyArray<readonly [string, string]> = [
  ["圣堂武僧", "templar"],
  ["圣骑士", "templar"],
  ["暗影刺客", "shadow"],
  ["暗影", "shadow"],
  ["雇佣兵", "mercenary"],
  ["女猎手", "huntress"],
  ["女猎人", "huntress"],
  ["女术士", "sorceress"],
  ["女术者", "sorceress"],
  ["德鲁伊", "druid"],
  ["游侠", "ranger"],
  ["战士", "warrior"],
  ["魔巫", "sorceress"],
  ["女巫", "witch"],
  ["佣兵", "mercenary"],
  ["武僧", "monk"],
  ["决斗者", "duelist"],
];

const STAT_GROUP_PRIORITY: ReadonlyMap<string, number> = new Map([
  ["explicit", 50],
  ["rune", 45],
  ["desecrated", 42],
  ["implicit", 40],
  ["enchant", 38],
  ["fractured", 35],
  ["crafted", 32],
  ["skill", 20],
  ["sanctum", 15],
]);

/**
 * Upstream PoB2 ModParser/ModItemExclusive literal spellings that differ from Trade2 CN/INTL text
 * (e.g. Waistgate `Data/ModItemExclusive.lua:5474` spells `can can Overflow`).
 */
const POB2_ENGINE_SPELLING_OVERRIDES: ReadonlyMap<string, string> = new Map([
  [
    "Runic Ward recovery can Overflow maximum Runic Ward",
    // Upstream PoE2/Data/ModItemExclusive.lua:5474 literal spelling ("can can Overflow")
    "Runic Ward recovery can can Overflow maximum Runic Ward",
  ],
]);

/**
 * Linear O(N) normalizer inserting `+` before `#(%?) to <Stat>` after `also grant `, `grant: `,
 * `have `, or `bonded: ` (required by PoB2 `ModParser.lua`), collapsing From Nothing wrap, and
 * aligning known upstream PoB2 literal spellings.
 */
function ensurePlusBeforeGrantHashTo(en: string): string {
  const engineOverride = POB2_ENGINE_SPELLING_OVERRIDES.get(en);
  if (engineOverride !== undefined) {
    return engineOverride;
  }
  const markers = ["also grant ", "grant: ", "have ", "bonded: "] as const;
  let out = en;
  for (const marker of markers) {
    let lower = out.toLowerCase();
    let searchFrom = 0;
    while (searchFrom < out.length) {
      const idx = lower.indexOf(marker, searchFrom);
      if (idx < 0) {
        break;
      }
      const pos = idx + marker.length;
      if (out.charAt(pos) === "#") {
        let after = pos + 1;
        if (out.charAt(after) === "%") {
          after += 1;
        }
        if (out.slice(after, after + 4).toLowerCase() === " to ") {
          out = `${out.slice(0, pos)}+${out.slice(pos)}`;
          lower = out.toLowerCase();
          searchFrom = pos + 2;
          continue;
        }
      }
      searchFrom = pos;
    }
  }
  return out.replace(
    "can be Allocated\nwithout being connected to your tree",
    "can be Allocated without being connected to your tree",
  );
}

export interface BuildTrade2CnStatPatchOptions {
  readonly excludeCnKeys?: ReadonlySet<string> | undefined;
  readonly maxLines?: number | undefined;
}

export interface Trade2CnStatPatchResult {
  readonly templates: Readonly<Record<string, string>>;
  readonly statCount: number;
  readonly multilineCount: number;
  readonly intlUniqueIds: number;
  readonly cnUniqueIds: number;
  readonly idOverlapCount: number;
  readonly unmatchedIntlCount: number;
  readonly unmatchedCnCount: number;
  readonly rejectedMultiHashCount: number;
  readonly rejectedHashMismatchCount: number;
  readonly rejectedLiteralShadowCount: number;
  readonly rejectedAmbiguousCount: number;
  readonly rejectedPolarityConflictCount: number;
}

export function countHashChars(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 35) {
      n += 1;
    }
  }
  return n;
}

function stripNumericRollRangeParens(text: string): string {
  if (!text.includes("(") && !text.includes("（")) {
    return text;
  }
  return text.replace(NUMERIC_ROLL_RANGE_PAREN_RE, "").trim();
}

function normalizeStatLines(raw: string): string {
  return raw
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .split("\n")
    .map((ln) => stripNumericRollRangeParens(ln.trim()))
    .filter((ln) => ln.length > 0)
    .join("\n");
}

function stripTrailingSuffixes(text: string, suffixes: readonly string[]): string {
  let cur = text;
  for (const sfx of suffixes) {
    if (cur.endsWith(sfx)) {
      cur = cur.slice(0, cur.length - sfx.length).trim();
    }
  }
  return cur;
}

function hasUnaryMinusAsymmetry(cn: string, en: string): boolean {
  const enMinus = /(?:^|[\s(])-#/.test(en);
  const cnMinus = /(?:^|[\s（(])-#/.test(cn);
  if (enMinus !== cnMinus) {
    return true;
  }
  const enPlus = /(?:^|[\s(])\+#/.test(en);
  const cnPlus = /(?:^|[\s（(])\+#/.test(cn);
  return (enPlus && cnMinus) || (cnPlus && enMinus);
}

function hasTakenPolarityMismatch(cn: string, enLower: string): boolean {
  const enHasTaken = TAKEN_EN_RE.test(enLower);
  const cnHasTaken = CN_TAKEN_MARKER_RE.test(cn);
  if (
    enHasTaken &&
    !TAKEN_FROM_MANA_RE.test(enLower) &&
    CN_DEAL_MARKER_RE.test(cn) &&
    !cnHasTaken
  ) {
    return true;
  }
  if (cnHasTaken && DEAL_EN_RE.test(enLower) && !enHasTaken && !/\btakes?\b/.test(enLower)) {
    return true;
  }
  return false;
}

function hasSemanticConflictBetweenEn(aRaw: string, bRaw: string): boolean {
  const a = aRaw.toLowerCase();
  const b = bRaw.toLowerCase();
  for (const [r1, r2] of CONFLICT_OPPOSITE_PAIRS) {
    if ((r1.test(a) && r2.test(b)) || (r2.test(a) && r1.test(b))) {
      return true;
    }
  }
  if (TAKEN_EN_RE.test(a) !== TAKEN_EN_RE.test(b)) {
    return true;
  }
  if (NO_NON_EN_RE.test(a) !== NO_NON_EN_RE.test(b)) {
    return true;
  }
  if (EN_NEG_MARKER_RE.test(a) !== EN_NEG_MARKER_RE.test(b)) {
    return true;
  }
  for (const group of CONFLICT_DOMAIN_GROUPS) {
    let maskA = 0;
    let maskB = 0;
    for (let i = 0; i < group.length; i += 1) {
      const re = group[i];
      if (re === undefined) {
        continue;
      }
      if (re.test(a)) {
        maskA |= 1 << i;
      }
      if (re.test(b)) {
        maskB |= 1 << i;
      }
    }
    if (maskA !== 0 && maskB !== 0 && maskA !== maskB) {
      return true;
    }
  }
  return false;
}

function hasStartingPointMismatch(cn: string, enLower: string): boolean {
  const m = STARTING_POINT_CLASS_RE.exec(enLower);
  const enClass = m?.[1];
  if (enClass === undefined) {
    return false;
  }
  for (const [zhClass, mapped] of ZH_STARTING_POINT_CLASSES) {
    if (cn.includes(zhClass)) {
      return mapped !== enClass;
    }
  }
  return false;
}

function hasNonElementMismatch(cn: string, enLower: string): boolean {
  if (NO_NON_EN_RE.test(enLower)) {
    return !(CN_NEG_MARKER_RE.test(cn) && CN_NON_MARKER_RE.test(cn));
  }
  if (!NON_ELEMENT_EN_RE.test(enLower)) {
    return false;
  }
  return !CN_NON_MARKER_RE.test(cn);
}

export function buildCompactNumericSkeleton(text: string): {
  readonly skeleton: string;
  readonly hasDigits: boolean;
} {
  let out = "";
  let hasDigits = false;
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === " " || ch === "\t" || ch === "\u00a0" || ch === "\u3000" || ch === "+") {
      i += 1;
      continue;
    }
    const code = text.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      hasDigits = true;
      i += 1;
      while (i < text.length) {
        const c2 = text.charCodeAt(i);
        if ((c2 >= 48 && c2 <= 57) || c2 === 46) {
          i += 1;
        } else {
          break;
        }
      }
      out += "#";
      continue;
    }
    out += ch.toLowerCase();
    i += 1;
  }
  return { skeleton: out, hasDigits };
}

interface CandidateEntry {
  readonly cn: string;
  readonly en: string;
  readonly hashCount: number;
  readonly groupPriority: number;
  readonly skeleton: string;
  readonly hasLiteralDigits: boolean;
}

/**
 * Builds the lightweight CN -> EN incremental stat patch from official Trade2 `/stats`.
 *
 * HARD RED LINE: Any stat with `>= 2` `#` placeholders in either EN or CN is unconditionally
 * rejected to prevent reversed-slot positional corruption.
 */
export function buildTrade2CnStatPatch(
  intlStats: Trade2StatsDoc,
  cnStats: Trade2StatsDoc,
  options: BuildTrade2CnStatPatchOptions = {},
): Trade2CnStatPatchResult {
  const maxLines = options.maxLines ?? 3;
  const cnById = new Map<string, string>();
  for (const group of cnStats.result) {
    if (group.id === "pseudo") {
      continue;
    }
    for (const entry of group.entries) {
      if (!cnById.has(entry.id)) {
        cnById.set(entry.id, entry.text);
      }
    }
  }

  const intlIdSet = new Set<string>();
  for (const group of intlStats.result) {
    if (group.id === "pseudo") {
      continue;
    }
    for (const entry of group.entries) {
      intlIdSet.add(entry.id);
    }
  }
  let idOverlapCount = 0;
  for (const id of intlIdSet) {
    if (cnById.has(id)) {
      idOverlapCount += 1;
    }
  }
  const intlUniqueIds = intlIdSet.size;
  const cnUniqueIds = cnById.size;
  const unmatchedIntlCount = intlUniqueIds - idOverlapCount;
  const unmatchedCnCount = cnUniqueIds - idOverlapCount;

  let rejectedMultiHashCount = 0;
  let rejectedHashMismatchCount = 0;
  let rejectedAmbiguousCount = 0;
  let rejectedPolarityConflictCount = 0;
  const byCn = new Map<string, CandidateEntry | "AMBIGUOUS">();

  for (const group of intlStats.result) {
    if (group.id === "pseudo") {
      continue;
    }
    const groupPriority = STAT_GROUP_PRIORITY.get(group.id) ?? 10;
    for (const entry of group.entries) {
      if (entry.id.includes("stat_2954116742|")) {
        continue;
      }
      const rawCn = cnById.get(entry.id);
      if (rawCn === undefined) {
        continue;
      }
      const enHashes = countHashChars(entry.text);
      const cnHashes = countHashChars(rawCn);
      if (enHashes > 1 || cnHashes > 1) {
        rejectedMultiHashCount += 1;
        continue;
      }
      if (enHashes !== cnHashes) {
        rejectedHashMismatchCount += 1;
        continue;
      }

      const enClean = ensurePlusBeforeGrantHashTo(
        stripTrailingSuffixes(normalizeStatLines(entry.text), TRADE2_EN_SCOPE_SUFFIXES),
      );
      const cnClean = stripTrailingSuffixes(normalizeStatLines(rawCn), TRADE2_CN_SCOPE_SUFFIXES);
      if (
        enClean.length === 0 ||
        cnClean.length === 0 ||
        !CJK_CHAR_RE.test(cnClean) ||
        EN_MALFORMED_RE.test(enClean)
      ) {
        continue;
      }
      if (countHashChars(enClean) > 1 || countHashChars(cnClean) > 1) {
        rejectedMultiHashCount += 1;
        continue;
      }
      if (countHashChars(enClean) !== countHashChars(cnClean)) {
        rejectedHashMismatchCount += 1;
        continue;
      }

      const cnLineCount = cnClean.split("\n").length;
      const enLineCount = enClean.split("\n").length;
      if (cnLineCount > maxLines || enLineCount > maxLines + 1) {
        continue;
      }
      if (cnLineCount === 1 && enLineCount > 1) {
        continue;
      }

      const enLower = enClean.toLowerCase();
      if (
        hasStartingPointMismatch(cnClean, enLower) ||
        hasNonElementMismatch(cnClean, enLower) ||
        hasUnaryMinusAsymmetry(cnClean, enClean) ||
        hasTakenPolarityMismatch(cnClean, enLower)
      ) {
        rejectedPolarityConflictCount += 1;
        continue;
      }

      const sk = buildCompactNumericSkeleton(cnClean);
      const cand: CandidateEntry = {
        cn: cnClean,
        en: enClean,
        hashCount: enHashes,
        groupPriority,
        skeleton: sk.skeleton,
        hasLiteralDigits: enHashes === 0 && sk.hasDigits,
      };

      const prev = byCn.get(cnClean);
      if (prev === undefined) {
        byCn.set(cnClean, cand);
      } else if (prev !== "AMBIGUOUS") {
        if (prev.en.toLowerCase() === cand.en.toLowerCase()) {
          if (cand.groupPriority > prev.groupPriority) {
            byCn.set(cnClean, cand);
          }
        } else if (hasSemanticConflictBetweenEn(prev.en, cand.en)) {
          byCn.set(cnClean, "AMBIGUOUS");
          rejectedAmbiguousCount += 1;
          rejectedPolarityConflictCount += 1;
        } else if (cand.groupPriority > prev.groupPriority) {
          byCn.set(cnClean, cand);
        } else if (cand.groupPriority === prev.groupPriority) {
          byCn.set(cnClean, "AMBIGUOUS");
          rejectedAmbiguousCount += 1;
        }
      }
    }
  }

  const parameterizedSkeletons = new Set<string>();
  for (const val of byCn.values()) {
    if (val !== "AMBIGUOUS" && val.hashCount === 1) {
      parameterizedSkeletons.add(val.skeleton);
    }
  }

  const templateEntries: Array<readonly [string, string]> = [];
  let statCount = 0;
  let multilineCount = 0;
  let rejectedLiteralShadowCount = 0;
  const exclude = options.excludeCnKeys;

  const sortedKeys = [...byCn.keys()].sort();
  for (const key of sortedKeys) {
    const val = byCn.get(key);
    if (val === undefined || val === "AMBIGUOUS") {
      continue;
    }
    if (val.hasLiteralDigits && parameterizedSkeletons.has(val.skeleton)) {
      rejectedLiteralShadowCount += 1;
      continue;
    }
    if (exclude?.has(val.cn)) {
      continue;
    }
    templateEntries.push([val.cn, val.en]);
    statCount += 1;
    if (val.cn.includes("\n")) {
      multilineCount += 1;
    }
  }

  return {
    templates: Object.fromEntries(templateEntries),
    statCount,
    multilineCount,
    intlUniqueIds,
    cnUniqueIds,
    idOverlapCount,
    unmatchedIntlCount,
    unmatchedCnCount,
    rejectedMultiHashCount,
    rejectedHashMismatchCount,
    rejectedLiteralShadowCount,
    rejectedAmbiguousCount,
    rejectedPolarityConflictCount,
  };
}
