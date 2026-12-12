// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import type { RuneInstillCatalogDoc } from "../common/schemas.js";
import { TRI_REALM_TABLET_RELIC_DICT } from "../common/tablet_relic_dict.js";
import { parseJsonSafely } from "../guards.js";
import type { Trade2ItemsInput } from "./cn_items_alignment.js";
import { buildCompactNumericSkeleton, countHashChars } from "./cn_stat_patch.js";

export interface MergedTemplatesOutcome {
  readonly sortedEntries: ReadonlyArray<readonly [string, string]>;
  readonly multilineCount: number;
  readonly addedTemplatesVsBaseline: number;
  readonly preservedLegacyTemplates: number;
}

export function collectNonGemBaseSet(itemsDoc: Trade2ItemsInput): Set<string> {
  const out = new Set<string>();
  for (const grp of itemsDoc.result) {
    if (grp.id === "gem") continue;
    for (const entry of grp.entries) {
      if (entry.flags?.unique !== true && entry.type.trim().length > 0) {
        out.add(entry.type.trim());
      }
    }
  }
  return out;
}

export function loadTraditionalHanCharSet(absDataDir: string): ReadonlySet<string> {
  const hanPath = path.join(absDataDir, "han_fold.json");
  if (!fs.existsSync(hanPath) || !fs.statSync(hanPath).isFile()) {
    return new Set();
  }
  const raw = parseJsonSafely(fs.readFileSync(hanPath, "utf8"), hanPath);
  if (typeof raw !== "object" || raw === null || !("entries" in raw)) {
    return new Set();
  }
  const entries = Reflect.get(raw, "entries");
  if (typeof entries !== "object" || entries === null || Array.isArray(entries)) {
    return new Set();
  }
  return new Set(Object.keys(entries));
}

function hasTraditionalHanChar(text: string, tradChars: ReadonlySet<string>): boolean {
  for (const ch of text) {
    if (tradChars.has(ch)) return true;
  }
  return false;
}

function buildTabletRelicCnMap(): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const tb of TRI_REALM_TABLET_RELIC_DICT.tabletBases) {
    out.set(tb.canonicalEn, tb.realmNames.cn);
  }
  for (const rb of TRI_REALM_TABLET_RELIC_DICT.relicBases) {
    out.set(rb.canonicalEn, rb.realmNames.cn);
  }
  return out;
}

const TABLET_RELIC_CN_MAP = buildTabletRelicCnMap();

/**
 * Computes the minimal CN `base_en_to_cn` disambiguation overlay: keeps only non-gem, non-static
 * aligned bases whose CN name is NOT already unambiguously resolved offline from:
 * - `TRI_REALM_TABLET_RELIC_DICT` (authoritative tablet/relic tri-realm bases),
 * - `zhToUnique` for exact `Legacy of <Unique>` <-> `<UniqueCn>之遗产` entries, or
 * - `craftZhToBase` plus `han_fold.json` traditional-character disambiguation.
 */
export function buildMinimalCnBaseOverlay(
  alignedBases: ReadonlyMap<string, string>,
  nonGemIntlBases: ReadonlySet<string>,
  staticEnToCn: ReadonlyMap<string, string>,
  craftZhToBase: Readonly<Record<string, string>>,
  tradChars: ReadonlySet<string>,
  zhToUnique?: ReadonlyMap<string, string>,
): Map<string, string> {
  const candsByEn = new Map<string, string[]>();
  for (const [zh, en] of Object.entries(craftZhToBase)) {
    const list = candsByEn.get(en);
    if (list === undefined) candsByEn.set(en, [zh]);
    else if (!list.includes(zh)) list.push(zh);
  }
  const out = new Map<string, string>();
  for (const [en, cn] of alignedBases) {
    if ((nonGemIntlBases.size > 0 && !nonGemIntlBases.has(en)) || staticEnToCn.has(en)) continue;
    if (TABLET_RELIC_CN_MAP.get(en) === cn) continue;
    if (
      zhToUnique !== undefined &&
      en.startsWith("Legacy of ") &&
      cn.endsWith("之遗产") &&
      zhToUnique.get(cn.slice(0, -3)) === en.slice("Legacy of ".length)
    ) {
      continue;
    }
    const list = candsByEn.get(en) ?? [];
    let resolvedOffline: string | undefined;
    if (list.length === 1 && list[0] !== undefined && !hasTraditionalHanChar(list[0], tradChars)) {
      resolvedOffline = list[0];
    } else if (list.length === 2 && list[0] !== undefined && list[1] !== undefined) {
      const aTrad = hasTraditionalHanChar(list[0], tradChars);
      const bTrad = hasTraditionalHanChar(list[1], tradChars);
      if (aTrad && !bTrad) resolvedOffline = list[1];
      else if (bTrad && !aTrad) resolvedOffline = list[0];
    }
    if (resolvedOffline !== cn) {
      out.set(en, cn);
    }
  }
  return out;
}

/**
 * Collects exact `EN -> CN` mappings already stored in `rune_instill_catalog.json.gz` (runes +
 * emotions) so `wegame_cn_stat_patch.static_en_to_cn` avoids storing duplicate copies of runes,
 * soul cores, and distilled emotions — matching `GameDataStore.getRuneInstillData()` 1:1.
 */
export function collectCatalogCoveredStaticCn(catalog: RuneInstillCatalogDoc): Map<string, string> {
  const covered = new Map<string, string>();
  for (const r of catalog.runes) {
    const en = r.name.trim();
    const cn = r.zh_cn.trim();
    if (en.length > 0 && cn.length > 0) covered.set(en, cn);
  }
  for (const em of catalog.emotions) {
    const cn = em.zh_cn.trim();
    if (cn.length === 0) continue;
    const live = em.live_name.trim();
    const legacy = em.legacy_name.trim();
    if (live.length > 0 && !covered.has(live)) covered.set(live, cn);
    if (legacy.length > 0 && !covered.has(legacy)) covered.set(legacy, cn);
  }
  return covered;
}

/**
 * Strips entries from `staticEnToCn` whose exact `(en, cn)` pair is already stored in the
 * rune/emotion SSOT catalogs (guaranteeing zero runtime loss while reclaiming ~3.5 KB gz).
 */
export function pruneStaticEnToCnCoveredByCatalog(
  staticEnToCn: ReadonlyMap<string, string>,
  coveredCatalogCn: ReadonlyMap<string, string>,
): { readonly pruned: Map<string, string>; readonly prunedCount: number } {
  const pruned = new Map<string, string>();
  let prunedCount = 0;
  for (const [en, cn] of staticEnToCn) {
    if (coveredCatalogCn.get(en) === cn) {
      prunedCount += 1;
      continue;
    }
    pruned.set(en, cn);
  }
  return { pruned, prunedCount };
}

/**
 * Collision-safe reverse merge of `uniqueEnToCn` (`EN -> CN`) into `zh_to_unique` (`CN -> EN`).
 * If two distinct EN uniques share the same CN name (e.g. `阿兹里的蔑视` -> `Atziri's Contempt`
 * and `Atziri's Disdain`), skips overwriting/inserting that ambiguous reverse key.
 */
export function mergeUniqueEnToCnSafe(
  baselineZhToUnique: Readonly<Record<string, string>>,
  uniqueEnToCn: ReadonlyMap<string, string>,
  allowedUniqueNames?: ReadonlySet<string>,
): { readonly zhToUnique: Map<string, string>; readonly addedCount: number } {
  const cnToUniqueEns = new Map<string, Set<string>>();
  for (const [en, cn] of uniqueEnToCn) {
    if (cn.length === 0) continue;
    if (
      allowedUniqueNames !== undefined &&
      allowedUniqueNames.size > 0 &&
      !allowedUniqueNames.has(en)
    ) {
      continue;
    }
    const ens = cnToUniqueEns.get(cn) ?? new Set<string>();
    ens.add(en);
    cnToUniqueEns.set(cn, ens);
  }

  const zhToUnique = new Map<string, string>(Object.entries(baselineZhToUnique));
  let addedCount = 0;
  for (const [cn, ens] of cnToUniqueEns) {
    if (ens.size !== 1) continue;
    const onlyEn = [...ens][0];
    if (onlyEn === undefined) continue;
    if (!zhToUnique.has(cn)) addedCount += 1;
    zhToUnique.set(cn, onlyEn);
  }
  return { zhToUnique, addedCount };
}

export function mergeTemplatesNonRegressively(
  liveTemplates: Readonly<Record<string, string>>,
  baselineTemplates: Readonly<Record<string, string>>,
  excludeCraftKeys: ReadonlySet<string>,
): MergedTemplatesOutcome {
  const liveMap = new Map<string, string>(Object.entries(liveTemplates));
  const paramSkeletons = new Set<string>();
  for (const cnKey of liveMap.keys()) {
    if (countHashChars(cnKey) === 1) {
      paramSkeletons.add(buildCompactNumericSkeleton(cnKey).skeleton);
    }
  }

  const merged = new Map<string, string>(liveMap);
  let preservedLegacyTemplates = 0;
  for (const [cnKey, enVal] of Object.entries(baselineTemplates)) {
    if (merged.has(cnKey) || excludeCraftKeys.has(cnKey)) continue;
    const cnH = countHashChars(cnKey);
    const enH = countHashChars(enVal);
    if (cnH > 1 || enH > 1 || cnH !== enH) continue;
    if (cnH === 0) {
      const sk = buildCompactNumericSkeleton(cnKey);
      if (sk.hasDigits && paramSkeletons.has(sk.skeleton)) continue;
    } else {
      paramSkeletons.add(buildCompactNumericSkeleton(cnKey).skeleton);
    }
    merged.set(cnKey, enVal);
    preservedLegacyTemplates += 1;
  }

  const addedTemplatesVsBaseline = [...liveMap.keys()].filter(
    (k) => !Object.hasOwn(baselineTemplates, k),
  ).length;
  const sortedEntries: Array<readonly [string, string]> = [];
  let multilineCount = 0;
  for (const key of [...merged.keys()].sort()) {
    const val = merged.get(key);
    if (val === undefined) continue;
    sortedEntries.push([key, val]);
    if (key.includes("\n")) multilineCount += 1;
  }
  return { sortedEntries, multilineCount, addedTemplatesVsBaseline, preservedLegacyTemplates };
}
