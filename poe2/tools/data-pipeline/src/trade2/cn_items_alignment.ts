// SPDX-License-Identifier: GPL-3.0-only
import { TRI_REALM_TABLET_RELIC_DICT } from "../common/tablet_relic_dict.js";
import { isDntItem } from "../guards.js";
import type { Trade2StatsDoc } from "../types.js";

export interface Trade2ItemsInput {
  readonly result: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly entries: ReadonlyArray<{
      readonly type: string;
      readonly text?: string | undefined;
      readonly name?: string | undefined;
      readonly flags?: { readonly unique?: boolean | undefined } | undefined;
    }>;
  }>;
}

const CJK_CHAR_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const ALLOCATES_PREFIX_RE = /^配置\s*/;
const PLACEHOLDER_UNIQUE_NAMES: ReadonlySet<string> = new Set(["INCOMPLETE", "未完成"]);

export interface Trade2StaticEntry {
  readonly id: string;
  readonly text: string;
  readonly image?: string | undefined;
}

export interface Trade2StaticGroup {
  readonly id: string;
  readonly label?: string | null | undefined;
  readonly entries: readonly Trade2StaticEntry[];
}

export interface Trade2StaticDoc {
  readonly result: readonly Trade2StaticGroup[];
}

export interface StaticCnAlignmentResult {
  readonly enToCn: ReadonlyMap<string, string>;
  readonly normEnToCn: ReadonlyMap<string, string>;
  readonly cnToEn: ReadonlyMap<string, string>;
  readonly intlCount: number;
  readonly cnCount: number;
  readonly alignedCount: number;
  readonly unmatchedIntlCount: number;
  readonly unmatchedCnCount: number;
  readonly dntSkippedCount: number;
  readonly cnCollisionCount: number;
}

export type KnownAnchorMap = Readonly<Record<string, string | readonly string[]>>;

export interface AlignTrade2ItemsOptions {
  readonly knownCnBases?: KnownAnchorMap | undefined;
  readonly knownCnUniques?: KnownAnchorMap | undefined;
  readonly staticEnToCn?: ReadonlyMap<string, string> | undefined;
}

export interface ItemsCnAlignmentResult {
  readonly baseEnToCn: ReadonlyMap<string, string>;
  readonly uniqueEnToCn: ReadonlyMap<string, string>;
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
  readonly eliminationUniqueAligned: number;
  readonly unmatchedIntlUniqueCount: number;
  readonly unmatchedCnUniqueCount: number;
  readonly ambiguousUniqueCount: number;
  readonly skippedPlaceholderCount: number;
}

export interface InstillDuplicateCnGroup {
  readonly zhCn: string;
  readonly names: readonly string[];
  readonly nodeIds: readonly number[];
}

export interface InstillsCnAlignmentResult {
  readonly nodeIdToCn: ReadonlyMap<number, string>;
  readonly alignedCount: number;
  readonly duplicateZhCn: readonly InstillDuplicateCnGroup[];
}

export function normalizeStaticLookupKey(name: string): string {
  return name.toLowerCase().replaceAll("'", "").replaceAll("’", "").replace(/\s+/g, " ").trim();
}

export function lookupStaticCnName(
  alignment: StaticCnAlignmentResult,
  enName: string,
): string | undefined {
  return alignment.enToCn.get(enName) ?? alignment.normEnToCn.get(normalizeStaticLookupKey(enName));
}

function isPlaceholderItem(entry: {
  readonly type: string;
  readonly text?: string | undefined;
  readonly name?: string | undefined;
}): boolean {
  if (isDntItem(entry)) {
    return true;
  }
  const nm = entry.name?.trim();
  return nm !== undefined && PLACEHOLDER_UNIQUE_NAMES.has(nm);
}

/**
 * Aligns official `intl` and `cn` Trade2 `/api/trade2/data/static` entries strictly 1:1 by
 * `entry.id` (currencies, Forgemarks, Verisium, runes, soul cores, wombgifts, omens, waystones).
 */
export function alignTrade2StaticCnNames(
  intlStatic: Trade2StaticDoc,
  cnStatic: Trade2StaticDoc,
): StaticCnAlignmentResult {
  const cnById = new Map<string, string>();
  const intlById = new Map<string, string>();
  let dntSkippedCount = 0;

  for (const group of cnStatic.result) {
    for (const entry of group.entries) {
      if (entry.id === "sep") continue;
      if (isDntItem({ text: entry.text })) {
        dntSkippedCount += 1;
        continue;
      }
      const trimmed = entry.text.trim();
      if (trimmed.length > 0 && CJK_CHAR_RE.test(trimmed) && !cnById.has(entry.id)) {
        cnById.set(entry.id, trimmed);
      }
    }
  }
  for (const group of intlStatic.result) {
    for (const entry of group.entries) {
      if (entry.id === "sep") continue;
      if (isDntItem({ text: entry.text })) {
        dntSkippedCount += 1;
        continue;
      }
      const enText = entry.text.trim();
      if (enText.length > 0 && !intlById.has(entry.id)) {
        intlById.set(entry.id, enText);
      }
    }
  }

  const rawEnToCn = new Map<string, string>();
  const cnToEns = new Map<string, Set<string>>();
  let matchedIds = 0;

  for (const [id, enText] of intlById) {
    const cnText = cnById.get(id);
    if (cnText === undefined) continue;
    matchedIds += 1;
    if (!rawEnToCn.has(enText)) rawEnToCn.set(enText, cnText);
    const bucket = cnToEns.get(cnText) ?? new Set<string>();
    bucket.add(enText);
    cnToEns.set(cnText, bucket);
  }

  const enToCn = toSortedMap(rawEnToCn);
  const normEnToCn = new Map<string, string>();
  for (const [en, cn] of enToCn) {
    const normKey = normalizeStaticLookupKey(en);
    if (!normEnToCn.has(normKey)) normEnToCn.set(normKey, cn);
  }

  const cnToEn = new Map<string, string>();
  let cnCollisionCount = 0;
  for (const cn of [...cnToEns.keys()].sort()) {
    const ens = cnToEns.get(cn);
    if (ens === undefined) continue;
    if (ens.size === 1) {
      const only = [...ens][0];
      if (only !== undefined) cnToEn.set(cn, only);
    } else if (ens.size > 1) {
      cnCollisionCount += 1;
    }
  }

  return {
    enToCn,
    normEnToCn,
    cnToEn,
    intlCount: intlById.size,
    cnCount: cnById.size,
    alignedCount: enToCn.size,
    unmatchedIntlCount: intlById.size - matchedIds,
    unmatchedCnCount: cnById.size - matchedIds,
    dntSkippedCount,
    cnCollisionCount,
  };
}

function addCandidate(map: Map<string, Set<string>>, en: string, cn: string): void {
  const cleanEn = en.trim();
  const cleanCn = cn.trim();
  if (cleanEn.length === 0 || cleanCn.length === 0 || !CJK_CHAR_RE.test(cleanCn)) {
    return;
  }
  const set = map.get(cleanEn) ?? new Set<string>();
  set.add(cleanCn);
  map.set(cleanEn, set);
}

function buildCandidateSetMap(input?: KnownAnchorMap): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (input === undefined) return out;
  for (const [en, rawVal] of Object.entries(input)) {
    if (typeof rawVal === "string") {
      addCandidate(out, en, rawVal);
    } else {
      for (const item of rawVal) addCandidate(out, en, item);
    }
  }
  return out;
}

function toSortedMap(source: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const key of [...source.keys()].sort()) {
    const val = source.get(key);
    if (val !== undefined) out.set(key, val);
  }
  return out;
}

function isAlignTrade2ItemsOptions(
  val: KnownAnchorMap | AlignTrade2ItemsOptions,
): val is AlignTrade2ItemsOptions {
  if (Object.hasOwn(val, "knownCnBases") || Object.hasOwn(val, "knownCnUniques")) {
    return true;
  }
  if (Object.hasOwn(val, "staticEnToCn")) {
    const candidate = Reflect.get(val, "staticEnToCn");
    return candidate === undefined || candidate instanceof Map;
  }
  return false;
}

interface ParsedGroupItems {
  readonly norms: ReadonlySet<string>;
  readonly uniqByBase: ReadonlyMap<string, ReadonlySet<string>>;
  readonly uniqNames: ReadonlySet<string>;
  readonly skippedPlaceholders: number;
}

function extractGroupItems(
  group: Trade2ItemsInput["result"][number] | undefined,
): ParsedGroupItems {
  const norms = new Set<string>();
  const uniqByBase = new Map<string, Set<string>>();
  const uniqNames = new Set<string>();
  let skippedPlaceholders = 0;

  if (group === undefined) {
    return { norms, uniqByBase, uniqNames, skippedPlaceholders };
  }
  for (const e of group.entries) {
    if (isPlaceholderItem(e)) {
      skippedPlaceholders += 1;
      continue;
    }
    const tp = e.type.trim();
    if (tp.length === 0) continue;
    if (e.flags?.unique === true) {
      const nm = e.name?.trim();
      if (nm !== undefined && nm.length > 0) {
        uniqNames.add(nm);
        const set = uniqByBase.get(tp) ?? new Set<string>();
        set.add(nm);
        uniqByBase.set(tp, set);
      }
    } else {
      norms.add(tp);
    }
  }
  return { norms, uniqByBase, uniqNames, skippedPlaceholders };
}

function alignGroupBases(
  iNorms: ReadonlySet<string>,
  cNorms: ReadonlySet<string>,
  baseCandidates: ReadonlyMap<string, ReadonlySet<string>>,
  rawBaseEnToCn: Map<string, string>,
): {
  readonly groupMap: Map<string, string>;
  readonly anchorAligned: number;
  readonly derivedAligned: number;
  readonly ambiguous: number;
} {
  const groupMap = new Map<string, string>();
  let anchorAligned = 0;
  let derivedAligned = 0;
  let ambiguous = 0;

  for (const en of iNorms) {
    const cands = baseCandidates.get(en);
    if (cands === undefined) continue;
    const hits = [...cands].filter((c) => cNorms.has(c));
    if (hits.length === 1 && hits[0] !== undefined) {
      groupMap.set(en, hits[0]);
      if (!rawBaseEnToCn.has(en)) {
        rawBaseEnToCn.set(en, hits[0]);
        anchorAligned += 1;
      }
    } else if (hits.length > 1) {
      ambiguous += 1;
    }
  }

  const recordDerived = (en: string, cn: string): void => {
    groupMap.set(en, cn);
    if (!rawBaseEnToCn.has(en)) {
      rawBaseEnToCn.set(en, cn);
      derivedAligned += 1;
    }
  };

  for (const en of iNorms) {
    if (groupMap.has(en)) continue;
    if (en.startsWith("Runeforged ")) {
      const rootCn = groupMap.get(en.slice("Runeforged ".length));
      if (rootCn !== undefined && cNorms.has(`符文${rootCn}`)) {
        recordDerived(en, `符文${rootCn}`);
      }
    } else if (en.startsWith("Runemastered ")) {
      const rootCn = groupMap.get(en.slice("Runemastered ".length));
      if (rootCn !== undefined && cNorms.has(`符文师匠${rootCn}`)) {
        recordDerived(en, `符文师匠${rootCn}`);
      }
    }
  }
  for (const en of iNorms) {
    if (groupMap.has(en)) continue;
    const rfCn = groupMap.get(`Runeforged ${en}`);
    if (rfCn?.startsWith("符文") && cNorms.has(rfCn.slice(2))) {
      recordDerived(en, rfCn.slice(2));
      continue;
    }
    const rmCn = groupMap.get(`Runemastered ${en}`);
    if (rmCn?.startsWith("符文师匠") && cNorms.has(rmCn.slice(4))) {
      recordDerived(en, rmCn.slice(4));
    }
  }

  return { groupMap, anchorAligned, derivedAligned, ambiguous };
}

function alignGroupUniques(
  iGrp: ParsedGroupItems,
  cGrp: ParsedGroupItems,
  resolveAnchoredBase: (enBase: string) => string | undefined,
  uniqueCandidates: ReadonlyMap<string, ReadonlySet<string>>,
  rawUniqueEnToCn: Map<string, string>,
): {
  readonly anchorAligned: number;
  readonly singletonAligned: number;
  readonly eliminationAligned: number;
  readonly ambiguous: number;
} {
  let anchorAligned = 0;
  let singletonAligned = 0;
  let eliminationAligned = 0;
  let ambiguous = 0;

  for (const [enBase, enNames] of iGrp.uniqByBase) {
    const cnBase = resolveAnchoredBase(enBase);
    const cnNamesOnBase = cnBase !== undefined ? cGrp.uniqByBase.get(cnBase) : undefined;
    for (const enU of enNames) {
      if (rawUniqueEnToCn.has(enU)) continue;
      const cands = uniqueCandidates.get(enU);
      if (cands === undefined) continue;
      const pool = cnNamesOnBase ?? cGrp.uniqNames;
      const hits = [...cands].filter((c) => pool.has(c));
      if (hits.length === 1 && hits[0] !== undefined) {
        rawUniqueEnToCn.set(enU, hits[0]);
        anchorAligned += 1;
      } else if (hits.length > 1) {
        ambiguous += 1;
      }
    }
  }

  for (const [enBase, enNames] of iGrp.uniqByBase) {
    if (enNames.size !== 1) continue;
    const enU = [...enNames][0];
    if (enU === undefined || rawUniqueEnToCn.has(enU)) continue;
    const cnBase = resolveAnchoredBase(enBase);
    if (cnBase === undefined) continue;
    const cnNames = cGrp.uniqByBase.get(cnBase);
    if (cnNames === undefined || cnNames.size !== 1) continue;
    const cnU = [...cnNames][0];
    if (cnU !== undefined && CJK_CHAR_RE.test(cnU)) {
      rawUniqueEnToCn.set(enU, cnU);
      singletonAligned += 1;
    }
  }

  for (const [enBase, enNames] of iGrp.uniqByBase) {
    const cnBase = resolveAnchoredBase(enBase);
    if (cnBase === undefined) continue;
    const cnNames = cGrp.uniqByBase.get(cnBase);
    if (cnNames === undefined || cnNames.size !== enNames.size) continue;
    const matchedCn = new Set<string>();
    const unmatchedEn: string[] = [];
    for (const enU of enNames) {
      const hit = rawUniqueEnToCn.get(enU);
      if (hit !== undefined && cnNames.has(hit)) matchedCn.add(hit);
      else unmatchedEn.push(enU);
    }
    const unmatchedCn = [...cnNames].filter((c) => !matchedCn.has(c));
    if (
      unmatchedEn.length === 1 &&
      unmatchedCn.length === 1 &&
      unmatchedEn[0] !== undefined &&
      unmatchedCn[0] !== undefined &&
      CJK_CHAR_RE.test(unmatchedCn[0])
    ) {
      rawUniqueEnToCn.set(unmatchedEn[0], unmatchedCn[0]);
      eliminationAligned += 1;
    }
  }

  return { anchorAligned, singletonAligned, eliminationAligned, ambiguous };
}

/**
 * Aligns official `intl` and `cn` Trade2 `/api/trade2/data/items` entries strictly via
 * deterministic structural keys and verified anchors — NEVER by positional array-index zipping.
 */
export function alignTrade2ItemsCnNames(
  intlItems: Trade2ItemsInput,
  cnItems: Trade2ItemsInput,
  optionsOrKnownBases: KnownAnchorMap | AlignTrade2ItemsOptions = {},
): ItemsCnAlignmentResult {
  const opts: AlignTrade2ItemsOptions = isAlignTrade2ItemsOptions(optionsOrKnownBases)
    ? optionsOrKnownBases
    : { knownCnBases: optionsOrKnownBases };

  const baseCandidates = buildCandidateSetMap(opts.knownCnBases);
  const uniqueCandidates = buildCandidateSetMap(opts.knownCnUniques);

  if (opts.staticEnToCn !== undefined) {
    for (const [en, cn] of opts.staticEnToCn) addCandidate(baseCandidates, en, cn);
  }
  for (const tb of TRI_REALM_TABLET_RELIC_DICT.tabletBases) {
    addCandidate(baseCandidates, tb.canonicalEn, tb.realmNames.cn);
  }
  for (const rb of TRI_REALM_TABLET_RELIC_DICT.relicBases) {
    addCandidate(baseCandidates, rb.canonicalEn, rb.realmNames.cn);
  }
  for (const tu of TRI_REALM_TABLET_RELIC_DICT.tabletUniques) {
    addCandidate(uniqueCandidates, tu.canonicalEn, tu.realmNames.cn);
  }

  const rawBaseEnToCn = new Map<string, string>();
  const rawUniqueEnToCn = new Map<string, string>();
  const cnGroupById = new Map(cnItems.result.map((g) => [g.id, g]));
  const visitedCnGroups = new Set<string>();

  let intlBaseCount = 0;
  let cnBaseCount = 0;
  let anchorBaseAligned = 0;
  let derivedBaseAligned = 0;
  let ambiguousBaseCount = 0;
  let intlUniqueCount = 0;
  let cnUniqueCount = 0;
  let anchorUniqueAligned = 0;
  let singletonUniqueAligned = 0;
  let eliminationUniqueAligned = 0;
  let ambiguousUniqueCount = 0;
  let skippedPlaceholderCount = 0;

  for (const ig of intlItems.result) {
    const cg = cnGroupById.get(ig.id);
    if (cg !== undefined) visitedCnGroups.add(cg.id);

    const iGrp = extractGroupItems(ig);
    const cGrp = extractGroupItems(cg);
    intlBaseCount += iGrp.norms.size;
    cnBaseCount += cGrp.norms.size;
    intlUniqueCount += iGrp.uniqNames.size;
    cnUniqueCount += cGrp.uniqNames.size;
    skippedPlaceholderCount += iGrp.skippedPlaceholders + cGrp.skippedPlaceholders;
    if (cg === undefined) continue;

    const bRes = alignGroupBases(iGrp.norms, cGrp.norms, baseCandidates, rawBaseEnToCn);
    anchorBaseAligned += bRes.anchorAligned;
    derivedBaseAligned += bRes.derivedAligned;
    ambiguousBaseCount += bRes.ambiguous;

    const uRes = alignGroupUniques(
      iGrp,
      cGrp,
      (enBase) => bRes.groupMap.get(enBase) ?? rawBaseEnToCn.get(enBase),
      uniqueCandidates,
      rawUniqueEnToCn,
    );
    anchorUniqueAligned += uRes.anchorAligned;
    singletonUniqueAligned += uRes.singletonAligned;
    eliminationUniqueAligned += uRes.eliminationAligned;
    ambiguousUniqueCount += uRes.ambiguous;
  }

  for (const cg of cnItems.result) {
    if (visitedCnGroups.has(cg.id)) continue;
    const extra = extractGroupItems(cg);
    cnBaseCount += extra.norms.size;
    cnUniqueCount += extra.uniqNames.size;
    skippedPlaceholderCount += extra.skippedPlaceholders;
  }

  const baseEnToCn = toSortedMap(rawBaseEnToCn);
  const uniqueEnToCn = toSortedMap(rawUniqueEnToCn);

  return {
    baseEnToCn,
    uniqueEnToCn,
    intlBaseCount,
    cnBaseCount,
    alignedBaseCount: baseEnToCn.size,
    anchorBaseAligned,
    derivedBaseAligned,
    unmatchedIntlBaseCount: Math.max(0, intlBaseCount - baseEnToCn.size),
    unmatchedCnBaseCount: Math.max(0, cnBaseCount - baseEnToCn.size),
    ambiguousBaseCount,
    intlUniqueCount,
    cnUniqueCount,
    alignedUniqueCount: uniqueEnToCn.size,
    anchorUniqueAligned,
    singletonUniqueAligned,
    eliminationUniqueAligned,
    unmatchedIntlUniqueCount: Math.max(0, intlUniqueCount - uniqueEnToCn.size),
    unmatchedCnUniqueCount: Math.max(0, cnUniqueCount - uniqueEnToCn.size),
    ambiguousUniqueCount,
    skippedPlaceholderCount,
  };
}

/**
 * Aligns PoE2 instill notable CN names via official Trade2 `enchant.stat_2954116742|<nodeId>`
 * (with `explicit.` fallback) and explicitly reports official CN duplicate notable names.
 */
export function alignTrade2InstillsCnNames(
  cnStats: Trade2StatsDoc,
  instills: ReadonlyArray<{ readonly nodeId: number; readonly name: string }>,
): InstillsCnAlignmentResult {
  const enchantByNode = new Map<number, string>();
  const explicitByNode = new Map<number, string>();

  for (const group of cnStats.result) {
    for (const entry of group.entries) {
      const pipeIdx = entry.id.indexOf("stat_2954116742|");
      if (pipeIdx < 0) continue;
      const idStr = entry.id.slice(pipeIdx + "stat_2954116742|".length);
      const nodeId = Number.parseInt(idStr, 10);
      if (!Number.isInteger(nodeId) || nodeId < 0) continue;
      const stripped = entry.text.trim().replace(ALLOCATES_PREFIX_RE, "").trim();
      if (stripped.length === 0 || !CJK_CHAR_RE.test(stripped)) continue;
      if (group.id === "enchant") enchantByNode.set(nodeId, stripped);
      else explicitByNode.set(nodeId, stripped);
    }
  }

  const nodeIdToCn = new Map<number, string>();
  const byZhCn = new Map<string, { names: Set<string>; nodeIds: number[] }>();
  let alignedCount = 0;

  for (const ins of instills) {
    const cn = enchantByNode.get(ins.nodeId) ?? explicitByNode.get(ins.nodeId);
    if (cn === undefined) continue;
    nodeIdToCn.set(ins.nodeId, cn);
    alignedCount += 1;
    const bucket = byZhCn.get(cn) ?? { names: new Set<string>(), nodeIds: [] };
    bucket.names.add(ins.name.trim());
    bucket.nodeIds.push(ins.nodeId);
    byZhCn.set(cn, bucket);
  }

  const duplicateZhCn: InstillDuplicateCnGroup[] = [];
  for (const [zhCn, bucket] of byZhCn) {
    if (bucket.names.size > 1) {
      duplicateZhCn.push({
        zhCn,
        names: [...bucket.names].sort(),
        nodeIds: [...bucket.nodeIds].sort((a, b) => a - b),
      });
    }
  }
  duplicateZhCn.sort((a, b) => (a.zhCn < b.zhCn ? -1 : a.zhCn > b.zhCn ? 1 : 0));

  return { nodeIdToCn, alignedCount, duplicateZhCn };
}
