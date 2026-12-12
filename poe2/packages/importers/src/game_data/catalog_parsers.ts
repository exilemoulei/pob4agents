// SPDX-License-Identifier: GPL-3.0-only
import {
  hasPrototypePollutionKey,
  readOptionalBoolean,
  readOptionalNumber,
  readOptionalString,
} from "@pob4agents/core";
import { isRecord, readStringArray } from "../shared/guards.js";
import type {
  CatalogEmotionEntry,
  CatalogGemEntry,
  CatalogInstillEntry,
  CatalogRuneEntry,
  CatalogSpiritSupportEntry,
  ModPoolSummaryEntry,
  RuneInstillData,
  WegameCnStatPatchCatalog,
} from "./store.js";

function parseRuneSlots(rawSlots: unknown): Readonly<Record<string, readonly string[]>> {
  if (!isRecord(rawSlots)) {
    return {};
  }
  const out: Record<string, readonly string[]> = {};
  for (const [slotName, slotVal] of Object.entries(rawSlots)) {
    if (isRecord(slotVal)) {
      out[slotName] = readStringArray(slotVal, "stats");
    } else if (Array.isArray(slotVal)) {
      const strs: string[] = [];
      for (const s of slotVal) {
        if (typeof s === "string") {
          strs.push(s);
        }
      }
      out[slotName] = strs;
    }
  }
  return out;
}

export function parseRuneInstillJson(raw: unknown): RuneInstillData {
  if (!isRecord(raw)) {
    return {
      version: "0.5.5",
      runes: [],
      socketBoundNames: new Set(),
      emotions: [],
      instills: [],
      goldRespecPrices: [],
      spiritSupports: [],
    };
  }
  const runes: CatalogRuneEntry[] = [];
  const socketBoundNames = new Set<string>();
  if (Array.isArray(raw.runes)) {
    for (const item of raw.runes) {
      if (!isRecord(item)) continue;
      const name = readOptionalString(item, "name") ?? "";
      if (name.length === 0) continue;
      const isSocketBound = readOptionalBoolean(item, "is_socket_bound") ?? false;
      if (isSocketBound) socketBoundNames.add(name);
      runes.push({
        name,
        zhCn: readOptionalString(item, "zh_cn") ?? "",
        zhTw: readOptionalString(item, "zh_tw") ?? "",
        kind: readOptionalString(item, "kind") ?? "Rune",
        isSocketBound,
        reqLevel: readOptionalNumber(item, "req_level") ?? 0,
        slots: parseRuneSlots(item.slots),
      });
    }
  }

  const emotions: CatalogEmotionEntry[] = [];
  if (Array.isArray(raw.emotions)) {
    for (const item of raw.emotions) {
      if (!isRecord(item)) continue;
      const short = readOptionalString(item, "short") ?? "";
      if (short.length === 0) continue;
      emotions.push({
        short,
        legacyName: readOptionalString(item, "legacy_name") ?? `Distilled ${short}`,
        liveName: readOptionalString(item, "live_name") ?? `Liquid ${short}`,
        metadataId: readOptionalString(item, "metadata_id") ?? "",
        tier: readOptionalNumber(item, "tier") ?? 0,
        zhCn: readOptionalString(item, "zh_cn") ?? "",
        zhTw: readOptionalString(item, "zh_tw") ?? "",
      });
    }
  }

  const instills: CatalogInstillEntry[] = [];
  if (Array.isArray(raw.instills)) {
    for (const item of raw.instills) {
      if (!isRecord(item)) continue;
      const name = readOptionalString(item, "name") ?? "";
      if (name.length === 0) continue;
      instills.push({
        nodeId: readOptionalNumber(item, "node_id") ?? 0,
        name,
        zhCn: readOptionalString(item, "zh_cn") ?? "",
        recipe: readStringArray(item, "recipe"),
        stats: readStringArray(item, "stats"),
      });
    }
  }

  const goldRespecPrices: number[] = [];
  if (Array.isArray(raw.gold_respec_prices)) {
    for (const val of raw.gold_respec_prices) {
      if (typeof val === "number" && Number.isFinite(val)) {
        goldRespecPrices.push(val);
      }
    }
  }

  const spiritSupports: CatalogSpiritSupportEntry[] = [];
  if (Array.isArray(raw.spirit_supports)) {
    for (const item of raw.spirit_supports) {
      if (!isRecord(item)) continue;
      const name = readOptionalString(item, "name") ?? "";
      if (name.length === 0) continue;
      spiritSupports.push({
        name,
        skillId: readOptionalString(item, "skill_id") ?? "",
        spiritCost: readOptionalNumber(item, "spirit_cost") ?? 0,
        zhCn: readOptionalString(item, "zh_cn") ?? "",
      });
    }
  }

  return {
    version: readOptionalString(raw, "version") ?? "0.5.5",
    runes,
    socketBoundNames,
    emotions,
    instills,
    goldRespecPrices,
    spiritSupports,
  };
}

export function parseGemsFromWegamePayload(raw: unknown): readonly CatalogGemEntry[] {
  if (!isRecord(raw) || !Array.isArray(raw.gems)) {
    return [];
  }
  const out: CatalogGemEntry[] = [];
  for (const row of raw.gems) {
    if (!Array.isArray(row) || row.length < 8) continue;
    const name = typeof row[0] === "string" ? row[0] : "";
    if (name.length === 0) continue;
    out.push({
      name,
      isSupport: Boolean(row[1]),
      gemId: typeof row[2] === "string" ? row[2] : "",
      skillId: typeof row[3] === "string" ? row[3] : "",
      variantId: typeof row[4] === "string" ? row[4] : "",
      isItemGranted: Boolean(row[5]),
      zhCn: typeof row[6] === "string" ? row[6] : "",
      zhTw: typeof row[7] === "string" ? row[7] : "",
    });
  }
  return out;
}

export function parseModsViewSummary(raw: unknown): readonly ModPoolSummaryEntry[] {
  if (!isRecord(raw) || !isRecord(raw.classes)) {
    return [];
  }
  const out: ModPoolSummaryEntry[] = [];
  for (const [slug, clsVal] of Object.entries(raw.classes)) {
    if (!isRecord(clsVal) || !isRecord(clsVal.pools)) continue;
    const normal = clsVal.pools.normal;
    if (!Array.isArray(normal)) continue;
    for (const row of normal) {
      if (!isRecord(row)) continue;
      const modId = readOptionalString(row, "mod_id") ?? "";
      if (modId.length === 0) continue;
      const genType = readOptionalNumber(row, "gen_type_id");
      const families = readStringArray(row, "families");
      out.push({
        modId,
        name: readOptionalString(row, "name") ?? modId,
        affix:
          readOptionalString(row, "affix") ??
          (genType === 1 ? "Prefix" : genType === 2 ? "Suffix" : ""),
        group: readOptionalString(row, "group") ?? families[0] ?? "",
        ilvl: readOptionalNumber(row, "level") ?? readOptionalNumber(row, "ilvl") ?? 1,
        weight: readOptionalNumber(row, "drop_chance") ?? readOptionalNumber(row, "weight") ?? 0,
        text:
          readOptionalString(row, "stat_text") ??
          readOptionalString(row, "text") ??
          readOptionalString(row, "stat") ??
          "",
        itemClassSlug: slug,
      });
    }
  }
  return out;
}

function countHashInText(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 35) {
      n += 1;
    }
  }
  return n;
}

function parseSafeStringMap(raw: unknown): Readonly<Record<string, string>> {
  if (!isRecord(raw)) {
    return {};
  }
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== "string" || k.length === 0 || v.length === 0) {
      continue;
    }
    if (hasPrototypePollutionKey(Object.defineProperty({}, k, { value: 0 }))) {
      continue;
    }
    out.set(k, v);
  }
  return Object.fromEntries(out);
}

export function parseWegameCnStatPatchJson(raw: unknown): WegameCnStatPatchCatalog {
  if (!isRecord(raw)) {
    return {
      version: "1.0.0",
      maxPlaceholders: 1,
      templates: {},
      zhToUnique: {},
      staticEnToCn: {},
      baseEnToCn: {},
      cnLeagues: [],
    };
  }
  const templatesMap = new Map<string, string>();
  if (isRecord(raw.templates)) {
    for (const [cn, en] of Object.entries(raw.templates)) {
      if (typeof en !== "string" || cn.length === 0 || en.length === 0) {
        continue;
      }
      if (hasPrototypePollutionKey(Object.defineProperty({}, cn, { value: 0 }))) {
        continue;
      }
      // Defense-in-depth red line: never load any >=2 `#` positional template.
      if (countHashInText(cn) > 1 || countHashInText(en) > 1) {
        continue;
      }
      templatesMap.set(cn, en);
    }
  }
  const cnLeagues: string[] = [];
  if (Array.isArray(raw.cn_leagues)) {
    for (const entry of raw.cn_leagues) {
      if (typeof entry === "string" && entry.trim().length > 0) {
        cnLeagues.push(entry.trim());
      }
    }
  }
  return {
    version: readOptionalString(raw, "patch") ?? "1.0.0",
    maxPlaceholders: readOptionalNumber(raw, "max_placeholders") ?? 1,
    templates: Object.fromEntries(templatesMap),
    zhToUnique: parseSafeStringMap(raw.zh_to_unique),
    staticEnToCn: parseSafeStringMap(raw.static_en_to_cn),
    baseEnToCn: parseSafeStringMap(raw.base_en_to_cn),
    cnLeagues,
  };
}
