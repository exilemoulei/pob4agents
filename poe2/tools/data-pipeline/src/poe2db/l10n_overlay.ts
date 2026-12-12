// SPDX-License-Identifier: GPL-3.0-only
import { z } from "zod";
import { foldHanLite } from "../common/pobtools_zh.js";
import { type WegameRunesGemsDoc, WegameRunesGemsDocSchema } from "../common/schemas.js";
import { findInjectionHits } from "../cookbook/security.js";
import {
  isValidPoe2dbZhName,
  normalizePoe2dbSlugKey,
  sanitizeDiagnosticText,
} from "./html_parser.js";

export const Poe2ReferenceKindDocSchema = z.enum(["keyword", "ascendancy", "keystone", "unique"]);
export type Poe2ReferenceKindDoc = z.infer<typeof Poe2ReferenceKindDocSchema>;

export const Poe2ReferenceSourceDocSchema = z.enum([
  "poe2db_1_0",
  "pob2_tree_1_0",
  "pob2_uniques_1_0",
]);

export const Poe2ReferenceEntryDocSchema = z
  .object({
    kind: Poe2ReferenceKindDocSchema,
    slug: z.string().trim().min(1),
    name: z.string().trim().min(1),
    nameZh: z.string().trim().min(1).exactOptional(),
    group: z.string().trim().min(1).exactOptional(),
    summary: z.string().trim().min(1),
    aliases: z.array(z.string().trim().min(1)).min(1).readonly().exactOptional(),
    source: Poe2ReferenceSourceDocSchema,
  })
  .strict();
export type Poe2ReferenceEntryDoc = z.infer<typeof Poe2ReferenceEntryDocSchema>;

export const Poe2ReferenceBundleDocSchema = z
  .object({
    schemaVersion: z.literal(1),
    patch: z.string().trim().min(1),
    entries: z.array(Poe2ReferenceEntryDocSchema).readonly(),
  })
  .strict()
  .superRefine((bundle, ctx) => {
    const seenSlugs = new Set<string>();
    for (let i = 0; i < bundle.entries.length; i += 1) {
      const entry = bundle.entries[i];
      if (entry === undefined) {
        continue;
      }
      const key = entry.slug.toLowerCase();
      if (seenSlugs.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", i, "slug"],
          message: `Duplicate PoE2 reference slug '${entry.slug}'`,
        });
      } else {
        seenSlugs.add(key);
      }
    }
  });
export type Poe2ReferenceBundleDoc = z.infer<typeof Poe2ReferenceBundleDocSchema>;

export interface Poe2dbWegameOverlay {
  readonly gemsCn: ReadonlyMap<string, string>;
  readonly gemsTw: ReadonlyMap<string, string>;
  readonly runesCn?: ReadonlyMap<string, string> | undefined;
  readonly runesTw?: ReadonlyMap<string, string> | undefined;
}

export interface WegameOverlayStats {
  readonly gemsTotal: number;
  readonly gemsBeforeEmptyCn: number;
  readonly gemsAfterEmptyCn: number;
  readonly gemsFilledCn: number;
  readonly gemsBeforeEmptyTw: number;
  readonly gemsAfterEmptyTw: number;
  readonly gemsFilledTw: number;
  readonly runesTotal: number;
  readonly runesBeforeEmptyCn: number;
  readonly runesAfterEmptyCn: number;
  readonly runesFilledCn: number;
  readonly runesBeforeEmptyTw: number;
  readonly runesAfterEmptyTw: number;
  readonly runesFilledTw: number;
  readonly preservedExistingGemCn: number;
  readonly preservedExistingGemTw: number;
  readonly preservedExistingRuneCn: number;
  readonly preservedExistingRuneTw: number;
}

export interface ApplyWegameOverlayResult {
  readonly doc: WegameRunesGemsDoc;
  readonly stats: WegameOverlayStats;
}

function assertSafeOverlayZh(label: string, value: string): string {
  const clean = value.trim();
  const injectionHits = findInjectionHits(clean);
  if (injectionHits.length > 0) {
    throw new Error(
      `Refusing unsafe PoE2DB translation for '${sanitizeDiagnosticText(label, 64)}': tripped security guardrail (${injectionHits.join(", ")}).`,
    );
  }
  return clean;
}

/**
 * Fills ONLY empty `zh_cn` and `zh_tw` slots in `wegame_runes_gems.json.gz`.
 * Existing non-empty translations are strictly preserved; `zh_tw` values pass through
 * `foldHanLite` to match `emit_ssot.ts` conventions.
 */
export function applyPoe2dbOverlayToWegameRunesGems(
  rawDoc: WegameRunesGemsDoc,
  overlay: Poe2dbWegameOverlay,
): ApplyWegameOverlayResult {
  const input = WegameRunesGemsDocSchema.parse(rawDoc);

  let gemsBeforeEmptyCn = 0;
  let gemsAfterEmptyCn = 0;
  let gemsFilledCn = 0;
  let gemsBeforeEmptyTw = 0;
  let gemsAfterEmptyTw = 0;
  let gemsFilledTw = 0;
  let preservedExistingGemCn = 0;
  let preservedExistingGemTw = 0;

  const updatedGems: Array<[string, number, string, string, string, number, string, string]> =
    input.gems.map((row) => {
      const [name, isSupport, gameId, grantedEffectId, variantId, isItemGranted, rawCn, rawTw] =
        row;
      const slugKey = normalizePoe2dbSlugKey(name);

      let nextCn = rawCn;
      if (rawCn.trim().length > 0) {
        preservedExistingGemCn += 1;
      } else {
        gemsBeforeEmptyCn += 1;
        const candidate = overlay.gemsCn.get(slugKey);
        if (candidate !== undefined && isValidPoe2dbZhName(candidate)) {
          nextCn = assertSafeOverlayZh(`gem:${name}:zh_cn`, candidate);
          gemsFilledCn += 1;
        } else {
          gemsAfterEmptyCn += 1;
        }
      }

      let nextTw = rawTw;
      if (rawTw.trim().length > 0) {
        preservedExistingGemTw += 1;
      } else {
        gemsBeforeEmptyTw += 1;
        const candidate = overlay.gemsTw.get(slugKey);
        if (candidate !== undefined && isValidPoe2dbZhName(candidate)) {
          nextTw = foldHanLite(assertSafeOverlayZh(`gem:${name}:zh_tw`, candidate));
          gemsFilledTw += 1;
        } else {
          gemsAfterEmptyTw += 1;
        }
      }

      return [name, isSupport, gameId, grantedEffectId, variantId, isItemGranted, nextCn, nextTw];
    });

  let runesBeforeEmptyCn = 0;
  let runesAfterEmptyCn = 0;
  let runesFilledCn = 0;
  let runesBeforeEmptyTw = 0;
  let runesAfterEmptyTw = 0;
  let runesFilledTw = 0;
  let preservedExistingRuneCn = 0;
  let preservedExistingRuneTw = 0;

  const updatedRunes: Array<[string, string, string]> = input.runes.map((row) => {
    const [name, rawCn, rawTw] = row;
    const slugKey = normalizePoe2dbSlugKey(name);

    let nextCn = rawCn;
    if (rawCn.trim().length > 0) {
      preservedExistingRuneCn += 1;
    } else {
      runesBeforeEmptyCn += 1;
      const candidate = overlay.runesCn?.get(slugKey);
      if (candidate !== undefined && isValidPoe2dbZhName(candidate)) {
        nextCn = assertSafeOverlayZh(`rune:${name}:zh_cn`, candidate);
        runesFilledCn += 1;
      } else {
        runesAfterEmptyCn += 1;
      }
    }

    let nextTw = rawTw;
    if (rawTw.trim().length > 0) {
      preservedExistingRuneTw += 1;
    } else {
      runesBeforeEmptyTw += 1;
      const candidate = overlay.runesTw?.get(slugKey);
      if (candidate !== undefined && isValidPoe2dbZhName(candidate)) {
        nextTw = foldHanLite(assertSafeOverlayZh(`rune:${name}:zh_tw`, candidate));
        runesFilledTw += 1;
      } else {
        runesAfterEmptyTw += 1;
      }
    }

    return [name, nextCn, nextTw];
  });

  const nextSource = input.source.includes("poe2db.tw")
    ? input.source
    : `${input.source}; poe2db.tw`;

  const doc = WegameRunesGemsDocSchema.parse({
    version: input.version,
    source: nextSource,
    bases: [...input.bases],
    runes: updatedRunes,
    gems: updatedGems,
  });

  return {
    doc,
    stats: {
      gemsTotal: doc.gems.length,
      gemsBeforeEmptyCn,
      gemsAfterEmptyCn,
      gemsFilledCn,
      gemsBeforeEmptyTw,
      gemsAfterEmptyTw,
      gemsFilledTw,
      runesTotal: doc.runes.length,
      runesBeforeEmptyCn,
      runesAfterEmptyCn,
      runesFilledCn,
      runesBeforeEmptyTw,
      runesAfterEmptyTw,
      runesFilledTw,
      preservedExistingGemCn,
      preservedExistingGemTw,
      preservedExistingRuneCn,
      preservedExistingRuneTw,
    },
  };
}

export interface Poe2dbReferenceOverlay {
  readonly ascendancyCn: ReadonlyMap<string, string>;
  readonly keystoneCn: ReadonlyMap<string, string>;
  readonly uniqueCn: ReadonlyMap<string, string>;
  readonly fallbackCn?: ReadonlyMap<string, string> | undefined;
}

export interface ReferenceKindCounts {
  readonly total: number;
  readonly beforeMissingZh: number;
  readonly filledZh: number;
  readonly afterMissingZh: number;
}

export interface ReferenceOverlayStats {
  readonly total: number;
  readonly beforeMissingZh: number;
  readonly filledZh: number;
  readonly afterMissingZh: number;
  readonly byKind: Readonly<Record<Poe2ReferenceKindDoc, ReferenceKindCounts>>;
  readonly missingSlugs: readonly string[];
}

export interface ApplyReferenceOverlayResult {
  readonly bundle: Poe2ReferenceBundleDoc;
  readonly stats: ReferenceOverlayStats;
}

export function stripUniqueSlugPrefix(slug: string): string {
  return slug.replace(/^unq_/i, "");
}

/**
 * Derives a `poe2db.tw/cn/<Slug>` page segment for a unique reference card whose
 * `name` includes a trailing base type (e.g. `unq_from_nothing` + `"From Nothing Diamond"`
 * -> `"From_Nothing"`).
 */
export function resolvePoe2dbSinglePageSlug(entry: Poe2ReferenceEntryDoc): string {
  const bareSlug = stripUniqueSlugPrefix(entry.slug);
  const slugWords = bareSlug.split("_").filter((w) => w.length > 0);
  const nameWords = entry.name
    .replace(/[’']/g, "")
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w.length > 0);
  if (slugWords.length > 0 && nameWords.length >= slugWords.length) {
    const prefix = nameWords.slice(0, slugWords.length);
    const matches = prefix.every(
      (w, idx) => w.toLowerCase() === (slugWords[idx] ?? "").toLowerCase(),
    );
    if (matches) {
      return prefix.join("_");
    }
  }
  return slugWords.map((w) => `${w.charAt(0).toUpperCase()}${w.slice(1)}`).join("_");
}

function lookupReferenceZh(
  entry: Poe2ReferenceEntryDoc,
  overlay: Poe2dbReferenceOverlay,
): string | undefined {
  const nameKey = normalizePoe2dbSlugKey(entry.name);
  if (entry.kind === "ascendancy") {
    return overlay.ascendancyCn.get(nameKey);
  }
  if (entry.kind === "keystone") {
    return overlay.keystoneCn.get(nameKey);
  }
  if (entry.kind === "unique") {
    const slugKey = normalizePoe2dbSlugKey(stripUniqueSlugPrefix(entry.slug));
    return (
      overlay.uniqueCn.get(nameKey) ??
      overlay.uniqueCn.get(slugKey) ??
      overlay.fallbackCn?.get(nameKey) ??
      overlay.fallbackCn?.get(slugKey)
    );
  }
  return undefined;
}

/**
 * Fills missing `nameZh` on `ascendancy` / `keystone` / `unique` reference cards without
 * altering existing `nameZh`, `keyword` entries, or any English metadata fields.
 */
export function applyPoe2dbOverlayToReferenceBundle(
  rawBundle: Poe2ReferenceBundleDoc,
  overlay: Poe2dbReferenceOverlay,
): ApplyReferenceOverlayResult {
  const input = Poe2ReferenceBundleDocSchema.parse(rawBundle);

  const counters: Record<
    Poe2ReferenceKindDoc,
    { total: number; beforeMissingZh: number; filledZh: number; afterMissingZh: number }
  > = {
    keyword: { total: 0, beforeMissingZh: 0, filledZh: 0, afterMissingZh: 0 },
    ascendancy: { total: 0, beforeMissingZh: 0, filledZh: 0, afterMissingZh: 0 },
    keystone: { total: 0, beforeMissingZh: 0, filledZh: 0, afterMissingZh: 0 },
    unique: { total: 0, beforeMissingZh: 0, filledZh: 0, afterMissingZh: 0 },
  };
  const missingSlugs: string[] = [];

  const updatedEntries: Poe2ReferenceEntryDoc[] = input.entries.map((entry) => {
    const bucket = counters[entry.kind];
    bucket.total += 1;
    if (entry.nameZh !== undefined && entry.nameZh.trim().length > 0) {
      return entry;
    }
    bucket.beforeMissingZh += 1;
    if (entry.kind === "keyword") {
      bucket.afterMissingZh += 1;
      missingSlugs.push(entry.slug);
      return entry;
    }

    const candidate = lookupReferenceZh(entry, overlay);
    if (candidate === undefined || !isValidPoe2dbZhName(candidate)) {
      bucket.afterMissingZh += 1;
      missingSlugs.push(entry.slug);
      return entry;
    }

    const cleanZh = candidate.trim();
    const injectionHits = findInjectionHits(cleanZh);
    if (injectionHits.length > 0) {
      throw new Error(
        `Refusing unsafe PoE2DB nameZh for '${sanitizeDiagnosticText(entry.slug, 64)}': tripped security guardrail (${injectionHits.join(", ")}).`,
      );
    }

    bucket.filledZh += 1;
    return {
      ...entry,
      nameZh: cleanZh,
    };
  });

  const bundle = Poe2ReferenceBundleDocSchema.parse({
    schemaVersion: input.schemaVersion,
    patch: input.patch,
    entries: updatedEntries,
  });

  const kinds: readonly Poe2ReferenceKindDoc[] = ["keyword", "ascendancy", "keystone", "unique"];
  let beforeMissingZh = 0;
  let filledZh = 0;
  let afterMissingZh = 0;
  for (const k of kinds) {
    beforeMissingZh += counters[k].beforeMissingZh;
    filledZh += counters[k].filledZh;
    afterMissingZh += counters[k].afterMissingZh;
  }

  return {
    bundle,
    stats: {
      total: bundle.entries.length,
      beforeMissingZh,
      filledZh,
      afterMissingZh,
      byKind: counters,
      missingSlugs,
    },
  };
}
