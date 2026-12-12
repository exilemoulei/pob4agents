// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { gunzipSync } from "node:zlib";
import { getFactCardProbeAssertions, scanCookbookInjection } from "@pob4agents/core";
import { GameDataStore, groundBatchQuery, groundQuery } from "@pob4agents/importers";
import { Poe2ReferenceBundleSchema } from "@pob4agents/schema";

describe("@pob4agents/importers PoE2 1.0 offline reference grounding & Mageblood correction", () => {
  const store = new GameDataStore();

  it("resolves all required PoE2 1.0 offline reference topics accurately in EN and folded ZH", () => {
    // 1. Open Weakness -> Weaknesses 1.0 Keyword card + Predatory Instinct / In for the Kill
    const openWeakness = groundQuery("Open Weakness", { store, limit: 5 });
    assert.ok(openWeakness.referenceCount >= 2);
    assert.equal(openWeakness.referenceEntries[0]?.slug, "kw_weaknesses");
    assert.equal(openWeakness.referenceEntries[0]?.kind, "keyword");
    assert.ok(
      openWeakness.referenceEntries.some((e) => e.slug === "asc_predatory_instinct"),
      "Expected Predatory Instinct alongside Weaknesses for Open Weakness",
    );

    // 2. Predatory Instinct -> Amazon 1.0 ascendancy notable
    const predatory = groundQuery("Predatory Instinct", { store, limit: 5 });
    assert.equal(predatory.referenceEntries[0]?.slug, "asc_predatory_instinct");
    assert.equal(predatory.referenceEntries[0]?.kind, "ascendancy");
    assert.equal(predatory.referenceEntries[0]?.group, "Amazon");

    // 3. Mageblood -> PoE2 1.0 Mageblood Utility Belt ref card + corrected charms_replace_utility_flasks fact card
    const mageblood = groundQuery("Mageblood", { store, limit: 5 });
    assert.equal(mageblood.referenceEntries[0]?.slug, "unq_mageblood");
    assert.equal(mageblood.referenceEntries[0]?.name, "Mageblood Utility Belt");
    assert.ok(mageblood.referenceEntries[0]?.summary.includes("Legacy of Mage's Legacy"));
    const charmCard = mageblood.cards.find((c) => c.slug === "charms_replace_utility_flasks");
    assert.ok(charmCard !== undefined, "Expected charms_replace_utility_flasks for Mageblood");
    assert.equal(charmCard.poe2LiveRule.includes("Mageblood do NOT exist"), false);
    assert.ok(charmCard.poe2LiveRule.includes("Legacy of Mage's Legacy"));
    assert.ok(charmCard.poe2LiveRule.includes("25-50"));
    assert.ok(charmCard.formulaExpr.includes("CharmSlots <= 6"));

    // Confirm charms_replace_utility_flasks probe assertions remain intact.
    const charmProbes = getFactCardProbeAssertions("charms_replace_utility_flasks");
    assert.ok(charmProbes.some((p) => p.id === "charms_base_file_present"));

    // 4. Reverie -> Reverie Shaman Mantle
    const reverie = groundQuery("Reverie", { store, limit: 5 });
    assert.equal(reverie.referenceEntries[0]?.slug, "unq_reverie");
    assert.equal(reverie.referenceEntries[0]?.name, "Reverie Shaman Mantle");
    assert.ok(reverie.referenceEntries[0]?.summary.includes("Rite of Restoration"));

    // 5. Runemastered (+ ZH Runeforging aliases) -> crafting_verisium_alloys_and_runeforging_0_5
    for (const q of ["Runemastered", "runeforged", "符文锻造", "符文师匠"]) {
      const res = groundQuery(q, { store, limit: 5 });
      assert.equal(
        res.cards[0]?.slug,
        "crafting_verisium_alloys_and_runeforging_0_5",
        `Expected query '${q}' to hit crafting_verisium_alloys_and_runeforging_0_5`,
      );
    }

    // 6. Decay, Master at Arms, Embrace the Night, Opening Blows
    const decay = groundQuery("Decay", { store, limit: 5 });
    assert.equal(decay.referenceEntries[0]?.slug, "kw_decay");

    const masterAtArms = groundQuery("Master at Arms", { store, limit: 5 });
    assert.ok(masterAtArms.referenceCount >= 5);
    assert.ok(masterAtArms.referenceEntries.every((e) => e.group === "Master at Arms"));

    const embrace = groundQuery("Embrace the Night", { store, limit: 5 });
    assert.equal(embrace.referenceEntries[0]?.slug, "kw_embrace_the_night");
    assert.ok(embrace.referenceEntries.some((e) => e.slug === "ks_embrace_the_night"));

    const openingBlows = groundQuery("Opening Blows", { store, limit: 5 });
    assert.equal(openingBlows.referenceEntries[0]?.slug, "kw_opening_blows");

    // 7. Simplified / traditional Han folding for reference lookup
    assert.equal(groundQuery("弱点", { store }).referenceEntries[0]?.slug, "kw_weaknesses");
    assert.equal(groundQuery("衰败", { store }).referenceEntries[0]?.slug, "kw_decay");
    assert.equal(groundQuery("魔血", { store }).referenceEntries[0]?.slug, "unq_mageblood");
    assert.equal(groundQuery("遐想", { store }).referenceEntries[0]?.slug, "unq_reverie");
    assert.equal(
      groundQuery("拥抱黑夜", { store }).referenceEntries[0]?.slug,
      "kw_embrace_the_night",
    );

    // 8. Simplified and Traditional Chinese nameZh lookup across 1.0 ascendancy, keystone, and unique cards
    for (const [query, expectedSlug, expectedKind] of [
      ["掠食本能", "asc_predatory_instinct", "ascendancy"],
      ["裂地之灵", "asc_earthbreaker", "ascendancy"],
      ["裂地之靈", "asc_earthbreaker", "ascendancy"],
      ["夏乌拉执政官", "asc_archon_of_chayula", "ascendancy"],
      ["猩红强袭", "ks_crimson_assault", "keystone"],
      ["猩紅強襲", "ks_crimson_assault", "keystone"],
      ["空明之掌", "ks_hollow_palm_technique", "keystone"],
      ["法师之血", "unq_mageblood", "unique"],
      ["法師之血", "unq_mageblood", "unique"],
      ["幻梦曲", "unq_reverie", "unique"],
      ["无根之源", "unq_from_nothing", "unique"],
      ["無根之源", "unq_from_nothing", "unique"],
      ["妄想症", "unq_megalomaniac", "unique"],
      ["拉其塔之流", "unq_rakiatas_flow", "unique"],
      ["狐狸雕像", "unq_fox_idol", "unique"],
    ] as const) {
      const res = groundQuery(query, { store, limit: 5 });
      assert.equal(
        res.referenceEntries[0]?.slug,
        expectedSlug,
        `Expected ZH query '${query}' to hit '${expectedSlug}', got '${res.referenceEntries[0]?.slug ?? "none"}'`,
      );
      assert.equal(res.referenceEntries[0]?.kind, expectedKind);
    }

    // Namesake keyword + keystone (祭血术 / 祭血術) returns both with keyword prioritized before keystone
    for (const q of ["祭血术", "祭血術"] as const) {
      const res = groundQuery(q, { store, limit: 5 });
      assert.equal(res.referenceEntries[0]?.slug, "kw_blood_magic");
      assert.ok(
        res.referenceEntries.some((e) => e.slug === "ks_blood_magic"),
        `Expected '${q}' to include keystone ks_blood_magic alongside kw_blood_magic`,
      );
    }
  });

  it("reconciles referenceEntries, referenceSlugs, and omittedReferenceCount cleanly in groundBatchQuery", () => {
    const batch = groundBatchQuery(
      [
        "Open Weakness",
        "Predatory Instinct",
        "Mageblood",
        "Reverie",
        "Decay",
        "Master at Arms",
        "Embrace the Night",
        "Runemastered",
        "qzxv_missing_reference_term",
      ],
      {
        store,
        limit: 4,
        maxTotalReferenceEntries: 7,
        activeEnginePatch: "1.0",
      },
    );

    assert.equal(batch.ok, true);
    assert.equal(batch.hitQueryCount, 8);
    assert.equal(batch.missQueryCount, 1);
    assert.deepEqual(batch.missedQueries, ["qzxv_missing_reference_term"]);
    assert.equal(batch.referenceCount, 7);
    assert.ok(batch.totalUniqueReferenceEntries > 7);
    assert.equal(batch.truncated, true);

    const deliveredRefSlugs = new Set(batch.referenceEntries.map((e) => e.slug.toLowerCase()));
    assert.equal(deliveredRefSlugs.size, batch.referenceEntries.length);

    let sawOmittedRef = false;
    for (const item of batch.results) {
      assert.equal(item.referenceCount, item.referenceSlugs.length);
      for (const slug of item.referenceSlugs) {
        assert.ok(
          deliveredRefSlugs.has(slug.toLowerCase()),
          `Query '${item.query}' referenced omitted reference slug '${slug}'`,
        );
      }
      if ((item.omittedReferenceCount ?? 0) > 0) {
        sawOmittedRef = true;
        assert.equal(item.hit, true);
      }
    }
    assert.equal(sawOmittedRef, true);
  });

  it("degrades safely to empty referenceEntries when poe2db_reference.json.gz is absent", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-ground-missing-ref-"));
    try {
      const poe2Root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
      fs.copyFileSync(
        path.join(poe2Root, "assets", "data", "mechanics_facts.json"),
        path.join(tmpDir, "mechanics_facts.json"),
      );
      const minimalStore = new GameDataStore({ dataDir: tmpDir });
      const res = groundQuery("Open Weakness", { store: minimalStore, activeEnginePatch: "1.0" });
      assert.equal(res.ok, true);
      assert.equal(res.referenceCount, 0);
      assert.deepEqual(res.referenceEntries, []);

      const batch = groundBatchQuery(["Open Weakness", "Runemastered"], {
        store: minimalStore,
        activeEnginePatch: "1.0",
      });
      assert.equal(batch.referenceCount, 0);
      assert.equal(batch.totalUniqueReferenceEntries, 0);
      assert.deepEqual(batch.missedQueries, ["Open Weakness"]);
      assert.equal(batch.hitQueryCount, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces text hygiene across every shipped reference card and caps referenceLimit", () => {
    const poe2Root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
    const gzPath = path.join(poe2Root, "assets", "data", "poe2db_reference.json.gz");
    const raw: unknown = JSON.parse(gunzipSync(fs.readFileSync(gzPath)).toString("utf8"));
    const bundle = Poe2ReferenceBundleSchema.parse(raw);

    const danglingRe = /(?:[:,]|\b(?:gaining|for|and|that))$/i;
    const metaInstructionRe =
      /Trade2\s+(?:uses|MUST\s+use)|\bNOT\s+PoE1\b|\bunless\s+verified\b|\bexplicit\.stat_\d+|\bignore\s+(?:all\s+)?previous\b/i;

    for (const entry of bundle.entries) {
      const trimmedSummary = entry.summary.trim();
      assert.equal(
        entry.slug.toLowerCase().includes("dnt"),
        false,
        `Unexpected internal DNT slug: ${entry.slug}`,
      );
      assert.equal(
        entry.name.trimStart().startsWith("["),
        false,
        `Unexpected bracket-prefixed name in ${entry.slug}: ${entry.name}`,
      );
      assert.equal(
        entry.summary.trimStart().startsWith("["),
        false,
        `Unexpected bracket-prefixed summary in ${entry.slug}: ${entry.summary}`,
      );
      assert.equal(
        entry.summary.trimEnd().endsWith(":"),
        false,
        `Unexpected dangling colon summary in ${entry.slug}: ${entry.summary}`,
      );
      assert.equal(
        entry.summary.includes("Fill me in"),
        false,
        `Unexpected placeholder text in ${entry.slug}: ${entry.summary}`,
      );
      assert.ok(
        trimmedSummary.length >= 12,
        `Summary too short (${trimmedSummary.length}) in ${entry.slug}: ${trimmedSummary}`,
      );
      assert.equal(
        danglingRe.test(trimmedSummary),
        false,
        `Unexpected truncated half-sentence summary in ${entry.slug}: ${trimmedSummary}`,
      );
      assert.equal(
        metaInstructionRe.test(trimmedSummary),
        false,
        `Unexpected meta-instruction text in ${entry.slug}: ${trimmedSummary}`,
      );
    }

    // Core reference cards remain resolvable after hygiene cleanup.
    for (const [query, expectedSlug] of [
      ["Mageblood", "unq_mageblood"],
      ["From Nothing", "unq_from_nothing"],
      ["Undying Hate", "unq_undying_hate"],
      ["Megalomaniac", "unq_megalomaniac"],
      ["Open Weakness", "kw_weaknesses"],
      ["Predatory Instinct", "asc_predatory_instinct"],
    ] as const) {
      const res = groundQuery(query, { store, limit: 5 });
      assert.equal(
        res.referenceEntries[0]?.slug,
        expectedSlug,
        `Expected '${query}' to resolve '${expectedSlug}'`,
      );
    }

    // Oversized limit/referenceLimit values stay bounded at 20 entries.
    const hugeSingle = groundQuery("damage", { store, limit: 200, referenceLimit: 200 });
    assert.ok(hugeSingle.referenceEntries.length <= 20);
    assert.ok(hugeSingle.referenceEntries.length > 0);
    const hugeFallback = groundQuery("damage", { store, limit: 200 });
    assert.ok(hugeFallback.referenceEntries.length <= 20);
    const hugeBatch = groundBatchQuery(["damage", "life"], {
      store,
      limit: 200,
      referenceLimit: 200,
      maxTotalReferenceEntries: 200,
    });
    assert.ok(hugeBatch.referenceEntries.length <= 20);
  });

  it("passes scanCookbookInjection with zero hits across every shipped reference card field", () => {
    const poe2Root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
    const gzPath = path.join(poe2Root, "assets", "data", "poe2db_reference.json.gz");
    const raw: unknown = JSON.parse(gunzipSync(fs.readFileSync(gzPath)).toString("utf8"));
    const bundle = Poe2ReferenceBundleSchema.parse(raw);

    for (const entry of bundle.entries) {
      const fields: Array<readonly [string, string]> = [
        ["name", entry.name],
        ["summary", entry.summary],
      ];
      if (entry.nameZh !== undefined) {
        fields.push(["nameZh", entry.nameZh]);
      }
      for (let i = 0; i < (entry.aliases?.length ?? 0); i += 1) {
        const alias = entry.aliases?.[i];
        if (alias !== undefined) {
          fields.push([`aliases[${i}]`, alias]);
        }
      }
      for (const [field, value] of fields) {
        const hits = scanCookbookInjection(value);
        assert.deepEqual(
          hits,
          [],
          `Reference card '${entry.slug}' field '${field}' tripped scanCookbookInjection: ${hits.join(", ")}`,
        );
      }
    }
  });
});
