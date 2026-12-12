// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import zlib from "node:zlib";
import { Poe2ReferenceBundleSchema, TOTAL_DATA_BUNDLE_BUDGET_BYTES } from "../src/index.js";
import { Poe2ReferenceEntrySchema } from "../src/poe2_reference.js";

function walkDiskBytes(dir: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const stat = fs.lstatSync(abs);
    if (stat.isDirectory()) {
      total += walkDiskBytes(abs);
    } else if (stat.isFile()) {
      total += stat.size;
    }
  }
  return total;
}

describe("@pob4agents/schema — PoE2 1.0 offline reference bundle strict contract", () => {
  it("validates strict Poe2ReferenceEntrySchema and rejects unknown keys, pollution, and duplicate slugs", () => {
    const validEntry = {
      kind: "keyword",
      slug: "kw_weaknesses",
      name: "Weaknesses",
      nameZh: "弱點",
      summary: "Enemies with an Open Weakness take 20% more damage from you.",
      aliases: ["Open Weakness"],
      source: "poe2db_1_0",
    };
    const parsedEntry = Poe2ReferenceEntrySchema.parse(validEntry);
    assert.equal(parsedEntry.slug, "kw_weaknesses");
    assert.equal(parsedEntry.group, undefined);
    assert.deepEqual(parsedEntry.aliases, ["Open Weakness"]);

    assert.equal(
      Poe2ReferenceEntrySchema.safeParse({ ...validEntry, extraField: true }).success,
      false,
    );
    assert.equal(
      Poe2ReferenceEntrySchema.safeParse({ ...validEntry, kind: "skill" }).success,
      false,
    );
    assert.equal(Poe2ReferenceEntrySchema.safeParse({ ...validEntry, aliases: [] }).success, false);

    const polluted: unknown = JSON.parse(
      '{"schemaVersion":1,"patch":"1.0.0","entries":[],"__proto__":{"polluted":true}}',
    );
    assert.equal(Poe2ReferenceBundleSchema.safeParse(polluted).success, false);

    // Reject case-insensitive duplicate slugs within the same bundle.
    const dupBundle = {
      schemaVersion: 1,
      patch: "1.0.0",
      entries: [
        validEntry,
        {
          kind: "keystone",
          slug: "KW_WEAKNESSES",
          name: "Duplicate",
          summary: "Duplicate slug must fail.",
          source: "pob2_tree_1_0",
        },
      ],
    };
    assert.equal(Poe2ReferenceBundleSchema.safeParse(dupBundle).success, false);
  });

  it("round-trips the shipped assets/data/poe2db_reference.json.gz within the 2.00 MiB asset budget", () => {
    const poe2Root = path.resolve(import.meta.dirname, "..", "..", "..", "..");
    const dataDir = path.join(poe2Root, "assets", "data");
    const gzPath = path.join(dataDir, "poe2db_reference.json.gz");
    assert.ok(fs.existsSync(gzPath), `Expected shipped reference bundle at ${gzPath}`);

    const raw: unknown = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8"));
    const bundle = Poe2ReferenceBundleSchema.parse(raw);
    assert.equal(bundle.schemaVersion, 1);
    assert.equal(bundle.patch, "1.0.0");
    assert.ok(
      bundle.entries.length >= 1_200,
      `Expected >= 1200 entries, got ${bundle.entries.length}`,
    );

    const kinds = new Set(bundle.entries.map((e) => e.kind));
    assert.deepEqual(kinds, new Set(["keyword", "ascendancy", "keystone", "unique"]));

    const totalDataBytes = walkDiskBytes(dataDir);
    assert.ok(
      totalDataBytes <= TOTAL_DATA_BUNDLE_BUDGET_BYTES,
      `assets/data total bytes (${totalDataBytes}) exceeds 2.00 MiB budget (${TOTAL_DATA_BUNDLE_BUDGET_BYTES})`,
    );
  });
});
