// SPDX-License-Identifier: GPL-3.0-only
import {
  echoArg,
  foldHan,
  hasCjk,
  hasPrototypePollutionKey,
  normalizeLookupKey,
  readOptionalBoolean,
  readOptionalString,
} from "@pob4agents/core";
import type { Trade2QueryBody, Trade2Realm } from "@pob4agents/schema";
import { RELIC_BASES, TABLET_BASES, TABLET_UNIQUES } from "../game_data/tablet_relic_dict.js";
import { isRecord } from "../shared/guards.js";
import { lockSecurableQuery } from "./securable.js";

const DNT_ITEM_RE = /\[DNT\]/i;

function hasTraditionalHan(text: string): boolean {
  return foldHan(text) !== text;
}

interface ParsedItemGroup {
  readonly normals: readonly string[];
  readonly uniques: ReadonlyArray<readonly [string, string]>;
}

function parseItemGroups(itemsDoc: unknown): {
  readonly byGroupId: ReadonlyMap<string, ParsedItemGroup>;
  readonly validUniques: ReadonlySet<string>;
  readonly validBases: ReadonlySet<string>;
} {
  const byGroupId = new Map<string, ParsedItemGroup>();
  const validUniques = new Set<string>();
  const validBases = new Set<string>();
  if (!isRecord(itemsDoc) || !Array.isArray(itemsDoc.result)) {
    return { byGroupId, validUniques, validBases };
  }
  for (const grp of itemsDoc.result) {
    if (!isRecord(grp) || !Array.isArray(grp.entries)) {
      continue;
    }
    const groupId = readOptionalString(grp, "id")?.trim() ?? "";
    const normals: string[] = [];
    const uniques: Array<readonly [string, string]> = [];
    for (const entry of grp.entries) {
      if (!isRecord(entry)) {
        continue;
      }
      const itemType = readOptionalString(entry, "type")?.trim() ?? "";
      const name = readOptionalString(entry, "name")?.trim() ?? "";
      const text = readOptionalString(entry, "text")?.trim() ?? "";
      if (
        itemType.length === 0 ||
        DNT_ITEM_RE.test(itemType) ||
        DNT_ITEM_RE.test(name) ||
        DNT_ITEM_RE.test(text)
      ) {
        continue;
      }
      validBases.add(itemType);
      const isUnique = isRecord(entry.flags) && readOptionalBoolean(entry.flags, "unique") === true;
      if (isUnique) {
        if (name.length > 0) {
          uniques.push([name, itemType]);
          validUniques.add(name);
        }
      } else {
        normals.push(itemType);
      }
    }
    if (groupId.length > 0 && !byGroupId.has(groupId)) {
      byGroupId.set(groupId, { normals, uniques });
    }
  }
  return { byGroupId, validUniques, validBases };
}

export interface AlignedTrade2MetaItems {
  readonly baseEnToLocal: ReadonlyMap<string, string>;
  readonly uniqueEnToLocal: ReadonlyMap<string, string>;
  readonly intlValidBases: ReadonlySet<string>;
  readonly intlValidUniques: ReadonlySet<string>;
  readonly targetValidBases: ReadonlySet<string>;
  readonly targetValidUniques: ReadonlySet<string>;
}

/**
 * Align `intl` and `target` Trade2 `/api/trade2/data/items` documents per item group (`group.id`),
 * skipping `[DNT]` entries, with singleton-base unique fallback when a group's length differs.
 */
export function alignTrade2MetaItems(
  intlItemsDoc: unknown,
  targetItemsDoc: unknown,
): AlignedTrade2MetaItems {
  const intl = parseItemGroups(intlItemsDoc);
  const target = targetItemsDoc === intlItemsDoc ? intl : parseItemGroups(targetItemsDoc);
  const baseEnToLocal = new Map<string, string>();
  const uniqueEnToLocal = new Map<string, string>();

  const intlUniquesByBase = new Map<string, Set<string>>();
  const targetUniquesByBase = new Map<string, Set<string>>();

  for (const [groupId, intlGrp] of intl.byGroupId) {
    const targetGrp = target.byGroupId.get(groupId);
    if (targetGrp === undefined) {
      continue;
    }
    if (intlGrp.normals.length > 0 && intlGrp.normals.length === targetGrp.normals.length) {
      for (let i = 0; i < intlGrp.normals.length; i += 1) {
        const en = intlGrp.normals[i];
        const loc = targetGrp.normals[i];
        if (en !== undefined && loc !== undefined && !baseEnToLocal.has(en)) {
          baseEnToLocal.set(en, loc);
        }
      }
    }
    if (intlGrp.uniques.length > 0 && intlGrp.uniques.length === targetGrp.uniques.length) {
      const intlNameCounts = new Map<string, number>();
      const targetNameCounts = new Map<string, number>();
      for (const [name] of intlGrp.uniques) {
        intlNameCounts.set(name, (intlNameCounts.get(name) ?? 0) + 1);
      }
      for (const [name] of targetGrp.uniques) {
        targetNameCounts.set(name, (targetNameCounts.get(name) ?? 0) + 1);
      }
      for (let i = 0; i < intlGrp.uniques.length; i += 1) {
        const enU = intlGrp.uniques[i];
        const locU = targetGrp.uniques[i];
        if (enU !== undefined && locU !== undefined) {
          if (!uniqueEnToLocal.has(enU[0])) {
            uniqueEnToLocal.set(enU[0], locU[0]);
          }
          // Only derive base mapping from a unique row when that unique name is distinct in both
          // realms (avoids corrupting Ruby/Emerald/Sapphire via reordered Grand Spectrum rows).
          if (
            intlNameCounts.get(enU[0]) === 1 &&
            targetNameCounts.get(locU[0]) === 1 &&
            !baseEnToLocal.has(enU[1])
          ) {
            baseEnToLocal.set(enU[1], locU[1]);
          }
        }
      }
    }
    for (const [name, base] of intlGrp.uniques) {
      const set = intlUniquesByBase.get(base) ?? new Set<string>();
      set.add(name);
      intlUniquesByBase.set(base, set);
    }
    for (const [name, base] of targetGrp.uniques) {
      const set = targetUniquesByBase.get(base) ?? new Set<string>();
      set.add(name);
      targetUniquesByBase.set(base, set);
    }
  }

  // Singleton-base fallback for groups where unique counts differ across realms.
  for (const [enBase, enNames] of intlUniquesByBase) {
    if (enNames.size !== 1) {
      continue;
    }
    const locBase = baseEnToLocal.get(enBase);
    if (locBase === undefined) {
      continue;
    }
    const locNames = targetUniquesByBase.get(locBase);
    if (locNames === undefined || locNames.size !== 1) {
      continue;
    }
    const enName = [...enNames][0];
    const locName = [...locNames][0];
    if (enName !== undefined && locName !== undefined && !uniqueEnToLocal.has(enName)) {
      uniqueEnToLocal.set(enName, locName);
    }
  }

  return {
    baseEnToLocal,
    uniqueEnToLocal,
    intlValidBases: intl.validBases,
    intlValidUniques: intl.validUniques,
    targetValidBases: target.validBases,
    targetValidUniques: target.validUniques,
  };
}

export function safeRecordFromMap(
  map: ReadonlyMap<string, string>,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [k, v] of map) {
    if (!hasPrototypePollutionKey(Object.defineProperty({}, k, { value: 0 }))) {
      out[k] = v;
    }
  }
  return out;
}

export interface Trade2ItemLocalizerSources {
  readonly realm: Trade2Realm;
  readonly intlItemsDoc?: unknown;
  readonly targetItemsDoc?: unknown;
  readonly zhToUnique?: Readonly<Record<string, string>> | undefined;
  readonly zhToBase?: Readonly<Record<string, string>> | undefined;
  readonly enBases?: Readonly<Record<string, string>> | undefined;
  readonly localEnToTargetUnique?: ReadonlyMap<string, string> | undefined;
  readonly localEnToTargetBase?: ReadonlyMap<string, string> | undefined;
}

export interface LocalizedTrade2FieldResult {
  readonly value: string;
  readonly changed: boolean;
  readonly warning?: string | undefined;
  readonly needsLiveMeta: boolean;
}

export interface LocalizedTrade2QueryResult {
  readonly query: Trade2QueryBody;
  readonly changed: boolean;
  readonly warnings: readonly string[];
  readonly needsLiveMeta: boolean;
}

export interface Trade2ItemLocalizer {
  readonly realm: Trade2Realm;
  localizeName(rawName: string): LocalizedTrade2FieldResult;
  localizeType(rawType: string): LocalizedTrade2FieldResult;
  localizeQuery(body: Trade2QueryBody): LocalizedTrade2QueryResult;
}

interface DomainIndex {
  readonly enToTarget: Map<string, string>;
  readonly normEnToCanonicalEn: Map<string, string>;
  readonly zhToEn: Map<string, string>;
  readonly foldedZhToEn: Map<string, string>;
  readonly targetValid: Set<string>;
  readonly targetValidFoldedAmbiguous: Set<string>;
  readonly ambiguousByEn: Map<string, readonly string[]>;
}

function registerEnCanonical(index: DomainIndex, en: string): void {
  const trimmed = en.trim();
  if (trimmed.length === 0) {
    return;
  }
  const norm = normalizeLookupKey(trimmed);
  if (!index.normEnToCanonicalEn.has(norm)) {
    index.normEnToCanonicalEn.set(norm, trimmed);
  }
}

function registerMapping(index: DomainIndex, en: string, target: string, overwrite = false): void {
  const cleanEn = en.trim();
  const cleanTarget = target.trim();
  if (cleanEn.length === 0 || cleanTarget.length === 0) {
    return;
  }
  registerEnCanonical(index, cleanEn);
  if (overwrite || !index.enToTarget.has(cleanEn)) {
    index.enToTarget.set(cleanEn, cleanTarget);
  }
  index.targetValid.add(cleanTarget);
}

function disambiguateCandidatesForRealm(
  candidates: readonly string[],
  realm: "tw" | "cn",
  liveTargetValid: ReadonlySet<string>,
): { readonly resolved?: string | undefined; readonly ambiguous?: readonly string[] | undefined } {
  if (liveTargetValid.size > 0) {
    const liveMatches = candidates.filter((c) => liveTargetValid.has(c));
    if (liveMatches.length === 1 && liveMatches[0] !== undefined) {
      return { resolved: liveMatches[0] };
    }
  }
  if (candidates.length === 1 && candidates[0] !== undefined) {
    const only = candidates[0];
    if (realm === "tw") {
      return hasTraditionalHan(only) ? { resolved: only } : { ambiguous: candidates };
    }
    return !hasTraditionalHan(only) ? { resolved: only } : {};
  }
  if (candidates.length === 2) {
    const a = candidates[0];
    const b = candidates[1];
    if (a !== undefined && b !== undefined) {
      const aTrad = hasTraditionalHan(a);
      const bTrad = hasTraditionalHan(b);
      if (aTrad && !bTrad) {
        return { resolved: realm === "tw" ? a : b };
      }
      if (bTrad && !aTrad) {
        return { resolved: realm === "tw" ? b : a };
      }
      return { ambiguous: candidates };
    }
  }
  return candidates.length > 0 ? { ambiguous: candidates } : {};
}

function buildDomainIndex(params: {
  readonly realm: Trade2Realm;
  readonly alignedEnToLocal: ReadonlyMap<string, string>;
  readonly intlValid: ReadonlySet<string>;
  readonly liveTargetValid: ReadonlySet<string>;
  readonly triRealmEntries: ReadonlyArray<{
    readonly intl: string;
    readonly tw: string;
    readonly cn: string;
    readonly aliases?: readonly string[] | undefined;
  }>;
  readonly localEnToTarget?: ReadonlyMap<string, string> | undefined;
  readonly zhToEnRecord?: Readonly<Record<string, string>> | undefined;
  readonly extraCanonicalEn?: readonly string[] | undefined;
}): DomainIndex {
  const index: DomainIndex = {
    enToTarget: new Map(),
    normEnToCanonicalEn: new Map(),
    zhToEn: new Map(),
    foldedZhToEn: new Map(),
    targetValid: new Set(params.liveTargetValid),
    targetValidFoldedAmbiguous: new Set(),
    ambiguousByEn: new Map(),
  };

  for (const en of params.intlValid) {
    registerEnCanonical(index, en);
  }
  for (const en of params.extraCanonicalEn ?? []) {
    registerEnCanonical(index, en);
  }

  // Priority 1: Trade2 /api/trade2/data/items aligned pairs.
  for (const [en, loc] of params.alignedEnToLocal) {
    registerMapping(index, en, loc, true);
    if (hasCjk(loc)) {
      index.zhToEn.set(loc, en);
      index.foldedZhToEn.set(foldHan(loc), en);
    }
  }

  // Priority 2: Authoritative tri-realm Tablet/Relic dictionary.
  for (const row of params.triRealmEntries) {
    registerMapping(index, row.intl, row[params.realm], false);
    for (const alias of [row.tw, row.cn, ...(row.aliases ?? [])]) {
      const clean = alias.trim();
      if (clean.length === 0) {
        continue;
      }
      if (hasCjk(clean)) {
        if (!index.zhToEn.has(clean)) {
          index.zhToEn.set(clean, row.intl);
        }
        const folded = foldHan(clean);
        if (!index.foldedZhToEn.has(folded)) {
          index.foldedZhToEn.set(folded, row.intl);
        }
      } else {
        const norm = normalizeLookupKey(clean);
        if (!index.normEnToCanonicalEn.has(norm)) {
          index.normEnToCanonicalEn.set(norm, row.intl);
        }
      }
    }
  }

  // Priority 3: Optional local engine l10n (`Data/poe2/zh-r{TW,CN}`).
  if (params.localEnToTarget !== undefined) {
    for (const [en, loc] of params.localEnToTarget) {
      if (en.trim().length > 0 && loc.trim().length > 0) {
        registerMapping(index, en, loc, false);
        if (hasCjk(loc)) {
          if (!index.zhToEn.has(loc)) {
            index.zhToEn.set(loc, en);
          }
          const folded = foldHan(loc);
          if (!index.foldedZhToEn.has(folded)) {
            index.foldedZhToEn.set(folded, en);
          }
        }
      }
    }
  }

  // Priority 4: Bundled SSOT zh -> en dictionaries (`wegame_cn_stat_patch` / `poe2_craft_l10n`).
  const cjkCandidatesByEn = new Map<string, string[]>();
  if (params.zhToEnRecord !== undefined) {
    for (const [zh, en] of Object.entries(params.zhToEnRecord)) {
      const cleanZh = zh.trim();
      const cleanEn = en.trim();
      if (cleanZh.length === 0 || cleanEn.length === 0) {
        continue;
      }
      registerEnCanonical(index, cleanEn);
      if (!hasCjk(cleanZh)) {
        const normAlias = normalizeLookupKey(cleanZh);
        if (!index.normEnToCanonicalEn.has(normAlias)) {
          index.normEnToCanonicalEn.set(normAlias, cleanEn);
        }
        continue;
      }
      if (!index.zhToEn.has(cleanZh)) {
        index.zhToEn.set(cleanZh, cleanEn);
      }
      const folded = foldHan(cleanZh);
      if (!index.foldedZhToEn.has(folded)) {
        index.foldedZhToEn.set(folded, cleanEn);
      }
      const list = cjkCandidatesByEn.get(cleanEn);
      if (list === undefined) {
        cjkCandidatesByEn.set(cleanEn, [cleanZh]);
      } else if (!list.includes(cleanZh)) {
        list.push(cleanZh);
      }
    }
  }

  if (params.realm !== "intl") {
    for (const [en, candidates] of cjkCandidatesByEn) {
      if (index.enToTarget.has(en)) {
        continue;
      }
      const outcome = disambiguateCandidatesForRealm(
        candidates,
        params.realm,
        params.liveTargetValid,
      );
      if (outcome.resolved !== undefined) {
        registerMapping(index, en, outcome.resolved, false);
      } else if (outcome.ambiguous !== undefined) {
        index.ambiguousByEn.set(en, outcome.ambiguous);
        for (const cand of outcome.ambiguous) {
          if (params.realm === "tw" || !hasTraditionalHan(cand)) {
            index.targetValidFoldedAmbiguous.add(cand);
          }
        }
      }
    }
  }

  return index;
}

function localizeField(
  rawValue: string,
  kind: "unique" | "base",
  realm: Trade2Realm,
  index: DomainIndex,
): LocalizedTrade2FieldResult {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return { value: rawValue, changed: false, needsLiveMeta: false };
  }
  const label = kind === "unique" ? "unique name" : "base type";

  if (realm === "intl") {
    if (!hasCjk(trimmed)) {
      const canonical = index.normEnToCanonicalEn.get(normalizeLookupKey(trimmed));
      if (canonical !== undefined) {
        return { value: canonical, changed: canonical !== trimmed, needsLiveMeta: false };
      }
      return { value: trimmed, changed: false, needsLiveMeta: false };
    }
    const en = index.zhToEn.get(trimmed) ?? index.foldedZhToEn.get(foldHan(trimmed));
    if (en !== undefined) {
      return { value: en, changed: en !== trimmed, needsLiveMeta: false };
    }
    return {
      value: trimmed,
      changed: false,
      needsLiveMeta: false,
      warning: `Could not localize ${label} '${echoArg(trimmed)}' for realm 'intl'; kept original value.`,
    };
  }

  // Already a verified local name on the target realm: never alter.
  if (index.targetValid.has(trimmed)) {
    return { value: trimmed, changed: false, needsLiveMeta: false };
  }
  // Keep a script-compatible ambiguous local candidate offline, but still trigger live lookup online.
  if (index.targetValidFoldedAmbiguous.has(trimmed)) {
    return { value: trimmed, changed: false, needsLiveMeta: true };
  }

  // Resolve canonical English key (from EN input or cross-realm TW/CN input).
  let canonicalEn: string | undefined;
  if (hasCjk(trimmed)) {
    canonicalEn = index.zhToEn.get(trimmed) ?? index.foldedZhToEn.get(foldHan(trimmed));
  } else {
    canonicalEn = index.normEnToCanonicalEn.get(normalizeLookupKey(trimmed));
  }

  if (canonicalEn !== undefined) {
    const localized = index.enToTarget.get(canonicalEn);
    if (localized !== undefined) {
      return { value: localized, changed: localized !== trimmed, needsLiveMeta: false };
    }
    const ambiguous = index.ambiguousByEn.get(canonicalEn);
    if (ambiguous !== undefined && ambiguous.length > 0) {
      return {
        value: trimmed,
        changed: false,
        needsLiveMeta: true,
        warning: `Could not unambiguously localize ${label} '${echoArg(trimmed)}' for realm '${realm}' from offline data (candidates: ${ambiguous.join(" / ")}); kept original value.`,
      };
    }
  }

  return {
    value: trimmed,
    changed: false,
    needsLiveMeta: true,
    warning: `Could not localize ${label} '${echoArg(trimmed)}' for realm '${realm}'; kept original value.`,
  };
}

/**
 * Pure tri-realm (`intl`/`tw`/`cn`) Trade2 `name`/`type` localizer built from Trade2 items docs,
 * authoritative tablet/relic dicts, and bundled SSOT l10n tables. Prototype-safe (`Map`/`Set`).
 */
export function createTrade2ItemLocalizer(
  sources: Trade2ItemLocalizerSources,
): Trade2ItemLocalizer {
  const aligned = alignTrade2MetaItems(
    sources.intlItemsDoc,
    sources.realm === "intl" ? sources.intlItemsDoc : sources.targetItemsDoc,
  );
  const uniqueIndex = buildDomainIndex({
    realm: sources.realm,
    alignedEnToLocal: aligned.uniqueEnToLocal,
    intlValid: aligned.intlValidUniques,
    liveTargetValid: aligned.targetValidUniques,
    triRealmEntries: TABLET_UNIQUES.map((u) => u.realmNames),
    localEnToTarget: sources.localEnToTargetUnique,
    zhToEnRecord: sources.zhToUnique,
  });
  const baseIndex = buildDomainIndex({
    realm: sources.realm,
    alignedEnToLocal: aligned.baseEnToLocal,
    intlValid: aligned.intlValidBases,
    liveTargetValid: aligned.targetValidBases,
    triRealmEntries: [
      ...TABLET_BASES.map((t) => ({ ...t.realmNames, aliases: t.legacyAliases })),
      ...RELIC_BASES.map((r) => ({ ...r.realmNames, aliases: r.aliases })),
    ],
    localEnToTarget: sources.localEnToTargetBase,
    zhToEnRecord: sources.zhToBase,
    extraCanonicalEn: sources.enBases !== undefined ? Object.keys(sources.enBases) : undefined,
  });

  const localizeName = (rawName: string): LocalizedTrade2FieldResult =>
    localizeField(rawName, "unique", sources.realm, uniqueIndex);
  const localizeType = (rawType: string): LocalizedTrade2FieldResult => {
    const direct = localizeField(rawType, "base", sources.realm, baseIndex);
    if (direct.warning === undefined && !direct.needsLiveMeta) return direct;
    const trimmed = rawType.trim();
    if (sources.realm === "cn" && trimmed.startsWith("Legacy of ")) {
      const inner = localizeName(trimmed.slice("Legacy of ".length));
      if (inner.warning === undefined && !inner.needsLiveMeta && hasCjk(inner.value)) {
        return { value: `${inner.value}之遗产`, changed: true, needsLiveMeta: false };
      }
    } else if (sources.realm === "intl" && trimmed.endsWith("之遗产") && trimmed.length > 3) {
      const inner = localizeName(trimmed.slice(0, -3));
      if (inner.warning === undefined && !inner.needsLiveMeta && !hasCjk(inner.value)) {
        return { value: `Legacy of ${inner.value}`, changed: true, needsLiveMeta: false };
      }
    }
    return direct;
  };

  const localizeQuery = (body: Trade2QueryBody): LocalizedTrade2QueryResult => {
    const locked = lockSecurableQuery(body);
    const origName = locked.query.name;
    const origType = locked.query.type;
    if (origName === undefined && origType === undefined) {
      return { query: locked, changed: false, warnings: [], needsLiveMeta: false };
    }
    const warnings: string[] = [];
    let changed = false;
    let needsLiveMeta = false;
    let nextName = origName;
    let nextType = origType;

    if (origName !== undefined) {
      const nameRes = localizeName(origName);
      nextName = nameRes.value;
      changed = changed || nameRes.changed;
      needsLiveMeta = needsLiveMeta || nameRes.needsLiveMeta;
      if (nameRes.warning !== undefined) {
        warnings.push(nameRes.warning);
      }
    }
    if (origType !== undefined) {
      const typeRes = localizeType(origType);
      nextType = typeRes.value;
      changed = changed || typeRes.changed;
      needsLiveMeta = needsLiveMeta || typeRes.needsLiveMeta;
      if (typeRes.warning !== undefined) {
        warnings.push(typeRes.warning);
      }
    }

    if (!changed) {
      return { query: locked, changed: false, warnings, needsLiveMeta };
    }
    const localized = lockSecurableQuery({
      ...locked,
      query: {
        ...locked.query,
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(nextType !== undefined ? { type: nextType } : {}),
      },
    });
    return { query: localized, changed: true, warnings, needsLiveMeta };
  };

  return {
    realm: sources.realm,
    localizeName,
    localizeType,
    localizeQuery,
  };
}
