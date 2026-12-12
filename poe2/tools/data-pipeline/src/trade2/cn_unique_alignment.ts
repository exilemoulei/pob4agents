// SPDX-License-Identifier: GPL-3.0-only
const CJK_CHAR_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

export interface ParsedGroupUniquesView {
  readonly uniqByBase: ReadonlyMap<string, ReadonlySet<string>>;
  readonly uniqNames: ReadonlySet<string>;
}

export interface SingletonAlignedUniquePair {
  readonly en: string;
  readonly cn: string;
  readonly base: string;
}

export function buildInitialClaimedCnMap(
  uniqueCandidates: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, Set<string>> {
  const claimedCnToEns = new Map<string, Set<string>>();
  for (const [en, cands] of uniqueCandidates) {
    for (const cn of cands) {
      addReverseClaim(claimedCnToEns, cn, en);
    }
  }
  return claimedCnToEns;
}

function addReverseClaim(claimedCnToEns: Map<string, Set<string>>, cn: string, en: string): void {
  const set = claimedCnToEns.get(cn) ?? new Set<string>();
  set.add(en);
  claimedCnToEns.set(cn, set);
}

function isCnClaimedByOtherEn(
  claimedCnToEns: ReadonlyMap<string, ReadonlySet<string>>,
  cn: string,
  en: string,
): boolean {
  const owners = claimedCnToEns.get(cn);
  if (owners === undefined) return false;
  for (const owner of owners) {
    if (owner !== en) return true;
  }
  return false;
}

/**
 * Aligns unique items within one Trade2 item group via 3 strictly guarded passes:
 * 1. Verified anchor hits (preferring the anchored base pool, falling back to group pool).
 * 2. Singleton-base pairing (ONLY when `enU` has zero known anchors and `cnU` is unclaimed by any other EN unique).
 * 3. N-1 elimination on same-size base sets (ONLY under strict closure with zero asymmetric missing resolved uniques,
 *    zero known anchors on the remaining EN unique, and zero reverse-claim conflict on the remaining CN unique).
 */
export function alignGroupUniques(
  iGrp: ParsedGroupUniquesView,
  cGrp: ParsedGroupUniquesView,
  resolveAnchoredBase: (enBase: string) => string | undefined,
  uniqueCandidates: ReadonlyMap<string, ReadonlySet<string>>,
  rawUniqueEnToCn: Map<string, string>,
  claimedCnToEns: Map<string, Set<string>>,
): {
  readonly anchorAligned: number;
  readonly singletonAligned: number;
  readonly singletonAlignedPairs: readonly SingletonAlignedUniquePair[];
  readonly eliminationAligned: number;
  readonly ambiguous: number;
} {
  let anchorAligned = 0;
  let singletonAligned = 0;
  const singletonAlignedPairs: SingletonAlignedUniquePair[] = [];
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
        addReverseClaim(claimedCnToEns, hits[0], enU);
        anchorAligned += 1;
      } else if (hits.length > 1) {
        ambiguous += 1;
      }
    }
  }

  for (const [enBase, enNames] of iGrp.uniqByBase) {
    if (enNames.size !== 1) continue;
    const enU = [...enNames][0];
    if (enU === undefined || rawUniqueEnToCn.has(enU) || uniqueCandidates.has(enU)) continue;
    const cnBase = resolveAnchoredBase(enBase);
    if (cnBase === undefined) continue;
    const cnNames = cGrp.uniqByBase.get(cnBase);
    if (cnNames === undefined || cnNames.size !== 1) continue;
    const cnU = [...cnNames][0];
    if (
      cnU !== undefined &&
      CJK_CHAR_RE.test(cnU) &&
      !isCnClaimedByOtherEn(claimedCnToEns, cnU, enU)
    ) {
      rawUniqueEnToCn.set(enU, cnU);
      addReverseClaim(claimedCnToEns, cnU, enU);
      singletonAlignedPairs.push({ en: enU, cn: cnU, base: enBase });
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
    let asymmetricOrClosedViolation = false;
    for (const enU of enNames) {
      const hit = rawUniqueEnToCn.get(enU);
      if (hit !== undefined) {
        if (!cnNames.has(hit)) {
          asymmetricOrClosedViolation = true;
          break;
        }
        matchedCn.add(hit);
      } else {
        unmatchedEn.push(enU);
      }
    }
    if (asymmetricOrClosedViolation) continue;
    if (matchedCn.size !== enNames.size - unmatchedEn.length) continue;
    const unmatchedCn = [...cnNames].filter((c) => !matchedCn.has(c));
    const candEn = unmatchedEn[0];
    const candCn = unmatchedCn[0];
    if (
      unmatchedEn.length === 1 &&
      unmatchedCn.length === 1 &&
      candEn !== undefined &&
      candCn !== undefined &&
      !uniqueCandidates.has(candEn) &&
      !rawUniqueEnToCn.has(candEn) &&
      CJK_CHAR_RE.test(candCn) &&
      !isCnClaimedByOtherEn(claimedCnToEns, candCn, candEn)
    ) {
      rawUniqueEnToCn.set(candEn, candCn);
      addReverseClaim(claimedCnToEns, candCn, candEn);
      eliminationAligned += 1;
    }
  }

  return { anchorAligned, singletonAligned, singletonAlignedPairs, eliminationAligned, ambiguous };
}
