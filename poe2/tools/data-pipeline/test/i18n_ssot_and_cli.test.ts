// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
  assertSafeOutDir,
  deterministicGzip,
  emitSsotBundle,
  resolveDefaultSsotDataDir,
  verifyCrossAssetInvariants,
} from "../src/assets/emit_ssot.js";
import { runRegenerateCli } from "../src/cli.js";
import { EMPTY_POBTOOLS_ZH_PACK } from "../src/common/pobtools_zh.js";
import { runRegeneratePipeline } from "../src/pipeline_runner.js";
import {
  loadSnapshotBundles,
  NORMATIVE_CRAFT_CORE_INTENTS,
  NORMATIVE_WAYSTONE_INTENTS,
  resolveAllNormativeIntents,
} from "../src/trade2/fingerprint.js";
import {
  buildCrossRealmStatMap,
  compileTrade2StatI18nDoc,
  formatMissingTranslationReportMd,
  isEnglishVerbatim,
  resolveStatText,
} from "../src/trade2/localization.js";
import { readSchemaFingerprintsFile } from "../src/trade2/schema_fingerprints.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const TOOL_ROOT = path.resolve(TEST_DIR, "..");
const FIXTURES_ROOT = TOOL_ROOT.endsWith(`${path.sep}dist`)
  ? path.resolve(TOOL_ROOT, "../fixtures")
  : path.resolve(TOOL_ROOT, "fixtures");
const BASE_META_DIR = path.join(FIXTURES_ROOT, "trade2_meta");
const DRIFTED_META_DIR = path.join(BASE_META_DIR, "drifted_1_0");
const BASELINE_FP_PATH = path.join(FIXTURES_ROOT, "schema_fingerprints.json");

describe("Duplicate stat_id string[], english_verbatim, P0/P1/P2 tiering, and waystone/craftCore intents", () => {
  it("preserves duplicate stat_id texts (in this Area / in Map), pipe IDs, verbatim detection, PobTools patching, and P0/P1/P2 tiers", () => {
    const bundles = loadSnapshotBundles(BASE_META_DIR);
    const allIntents = resolveAllNormativeIntents(bundles.intl.stats);
    assert.equal(allIntents.tablet.brokenIntents.length, 0);
    assert.equal(allIntents.waystone.brokenIntents.length, 0);
    assert.equal(allIntents.craftCore.brokenIntents.length, 0);
    assert.equal(
      Object.keys(allIntents.waystone.resolvedIntents).length,
      Object.keys(NORMATIVE_WAYSTONE_INTENTS).length,
    );
    assert.equal(
      Object.keys(allIntents.craftCore.resolvedIntents).length,
      Object.keys(NORMATIVE_CRAFT_CORE_INTENTS).length,
    );

    const liveMap = buildCrossRealmStatMap(bundles, "0.5.5");
    assert.ok(
      liveMap.duplicateStatIdCount > 0,
      "baseline fixture has duplicate multi-text stat IDs",
    );
    const dupGold = liveMap.entries.find((e) => e.statId === "explicit.stat_1276056105");
    assert.ok(dupGold !== undefined);
    assert.equal(dupGold.intlTexts.length, 2);
    assert.ok(dupGold.intlTexts.some((t) => t.includes("in this Area")));
    assert.ok(dupGold.intlTexts.some((t) => t.includes("in Map")));

    assert.equal(isEnglishVerbatim(["Conduit"], ["Conduit"]), true);
    assert.equal(isEnglishVerbatim(["#% to Fire Resistance"], ["+#% 火焰抗性"]), false);

    // Synthetic 1.0 test: duplicate ID, pipe ID (P2), verbatim EN, missing ID patched by PobTools-zh, P0 normative
    const synthBundles = {
      intl: {
        realm: "intl" as const,
        leagues: { result: [{ id: "Conquerors" }] },
        items: { result: [] },
        stats: {
          result: [
            {
              id: "explicit",
              label: "Explicit",
              entries: [
                { id: "explicit.stat_dup", text: "#% Gold in this Area", type: "explicit" },
                { id: "explicit.stat_dup", text: "#% Gold in Map", type: "explicit" },
                { id: "explicit.stat_pipe|1", text: "Conduit", type: "explicit" },
                { id: "explicit.stat_patch", text: "Area contains Act 6 Shrine", type: "explicit" },
              ],
            },
          ],
        },
      },
      tw: {
        realm: "tw" as const,
        leagues: { result: [{ id: "Conquerors" }] },
        items: { result: [] },
        stats: {
          result: [
            {
              id: "explicit",
              label: "Explicit",
              entries: [
                { id: "explicit.stat_dup", text: "此區域內金幣 +#%", type: "explicit" },
                { id: "explicit.stat_dup", text: "地圖內金幣 +#%", type: "explicit" },
                { id: "explicit.stat_pipe|1", text: "Conduit", type: "explicit" }, // english_verbatim!
              ],
            },
          ],
        },
      },
      cn: {
        realm: "cn" as const,
        leagues: { result: [{ id: "Conquerors" }] },
        items: { result: [] },
        stats: { result: [] },
      },
    };

    const synthMap = buildCrossRealmStatMap(synthBundles, "1.0.0", {
      p0StatIds: new Set(["explicit.stat_dup"]),
      pobtoolsZh: {
        ...EMPTY_POBTOOLS_ZH_PACK,
        cnStats: { "Area contains Act 6 Shrine": "区域内含第六章神殿" },
      },
      betterByStatId: { "explicit.stat_dup": 1 },
    });

    assert.equal(synthMap.duplicateStatIdCount, 1);
    assert.equal(synthMap.twVerbatimCount, 1);
    const dupEntry = synthMap.entries.find((e) => e.statId === "explicit.stat_dup");
    assert.equal(dupEntry?.tier, "P0");
    assert.equal(dupEntry?.twTexts.length, 2);
    assert.equal(dupEntry?.better, 1);

    const pipeEntry = synthMap.entries.find((e) => e.statId === "explicit.stat_pipe|1");
    assert.equal(pipeEntry?.tier, "P2");
    assert.equal(pipeEntry?.twStatus, "english_verbatim");
    assert.equal(pipeEntry?.twFallback, true);

    const patchEntry = synthMap.entries.find((e) => e.statId === "explicit.stat_patch");
    assert.equal(patchEntry?.tier, "P1");
    assert.equal(patchEntry?.cnStatus, "patched_pobtools");
    assert.equal(patchEntry?.cnFallback, false);
    assert.equal(patchEntry?.cn, "区域内含第六章神殿");

    const i18nDoc = compileTrade2StatI18nDoc(synthBundles, synthMap);
    assert.equal(resolveStatText(i18nDoc, "explicit.stat_pipe|1", "tw").fallbackUsed, true);
    assert.equal(
      resolveStatText(i18nDoc, "explicit.stat_pipe|1", "tw").fallbackReason,
      "english_verbatim",
    );
    assert.equal(resolveStatText(i18nDoc, "explicit.stat_patch", "cn").fallbackUsed, false);
    assert.equal(resolveStatText(i18nDoc, "explicit.stat_patch", "cn").status, "patched_pobtools");
    assert.equal(resolveStatText(i18nDoc, "explicit.stat_unknown", "cn").status, "unknown_stat_id");

    const md = formatMissingTranslationReportMd(synthMap);
    assert.ok(md.includes("| Tier | `stat_id` |"));
    assert.ok(md.includes("english_verbatim"));
  });
});

describe("Deterministic mtime:0 SSOT emission, <=2.00 MiB budget, safety guards, and unified CLI", () => {
  it("emits byte-reproducible mtime:0 SSOT .json.gz + data_manifest.json, defaults SSOT target to assets/data, and rejects writes into the deprecated oracle", () => {
    assert.throws(
      () => assertSafeOutDir(path.join("poe2", "deprecated", "oracle", "src", "pob2_cli", "data")),
      /Refusing to write/,
    );
    const defaultTarget = resolveDefaultSsotDataDir();
    assert.match(defaultTarget.replaceAll("\\", "/"), /\/assets\/data$/);
    assert.doesNotThrow(() => assertSafeOutDir(defaultTarget));

    const g1 = deterministicGzip({ b: 2, a: 1 });
    const g2 = deterministicGzip({ a: 1, b: 2 });
    assert.equal(g1.sha256, g2.sha256);
    assert.equal(g1.gzBuffer.readUInt32LE(4), 0, "gzip header mtime MUST be 0");

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-ssot-cli-"));
    try {
      const luaDir = path.join(tmpRoot, "PoE2", "Data");
      fs.mkdirSync(path.join(luaDir, "Bases"), { recursive: true });
      fs.writeFileSync(
        path.join(luaDir, "Bases", "bow.lua"),
        `itemBases["Warmonger Bow"] = { type = "Bow", tags = { bow = true } }`,
        "utf8",
      );
      const modsPath = path.join(tmpRoot, "modsview.json");
      fs.writeFileSync(
        modsPath,
        JSON.stringify({
          patch: "0.5.5",
          client_version: "4.5.4.3",
          generated_at: "2026-12-01T00:00:00Z",
          source: "test",
          slug_count: 1,
          measured_slug_count: 0,
          classes: {
            Bows: {
              item_class_label: "Bows",
              has_measured_normal_weights: false,
              max_normal_drop_chance: 1,
              pools: { normal: [] },
            },
          },
        }),
        "utf8",
      );

      const out1 = path.join(tmpRoot, "out1");
      const out2 = path.join(tmpRoot, "out2");
      const r1 = runRegeneratePipeline({
        metaDir: BASE_META_DIR,
        luaDataDir: luaDir,
        modsviewPath: modsPath,
        outDir: out1,
        emitSsot: true,
        offline: true,
      });
      const r2 = runRegeneratePipeline({
        metaDir: BASE_META_DIR,
        luaDataDir: luaDir,
        modsviewPath: modsPath,
        outDir: out2,
        emitSsot: true,
        offline: true,
      });

      assert.equal(r1.ok, true);
      assert.equal(r1.exitCode, 0);
      assert.ok(r1.manifest !== null);
      assert.equal(r1.manifest.within_budget, true);
      assert.ok(r1.manifest.total_disk_bytes <= 2_097_152);

      const expectedFiles = [
        "poe2_en_bases.json.gz",
        "poe2_craft_l10n.json.gz",
        "rune_instill_catalog.json.gz",
        "wegame_runes_gems.json.gz",
        "modsview_weights.json.gz",
        "trade2_stat_i18n.json.gz",
        "quest_spectre_catalog.json.gz",
      ];
      for (const fileName of expectedFiles) {
        assert.ok(fs.existsSync(path.join(out1, fileName)), `missing ${fileName}`);
        assert.equal(
          r1.manifest.files[fileName]?.sha256,
          r2.manifest?.files[fileName]?.sha256,
          `non-deterministic sha256 for ${fileName}`,
        );
        const buf = fs.readFileSync(path.join(out1, fileName));
        assert.equal(buf.readUInt32LE(4), 0, `${fileName} mtime != 0`);
        // Verify gunzip roundtrip parses cleanly
        const parsed: unknown = JSON.parse(gunzipSync(buf).toString("utf8"));
        assert.notEqual(parsed, undefined);
      }
      assert.ok(fs.existsSync(path.join(out1, "data_manifest.json")));

      // Tight budget guard fails closed without creating files
      const tinyOut = path.join(tmpRoot, "tiny_out");
      assert.throws(
        () =>
          emitSsotBundle(tinyOut, r1.ssotArtifacts, "0.5.5", "0_5", "1970-01-01T00:00:00Z", 100),
        /exceeds hard budget/,
      );
      assert.equal(fs.existsSync(tinyOut), false);

      // Cross-asset invariant fails closed when en_bases differs from wegame.bases
      const brokenInv = verifyCrossAssetInvariants({
        ...r1.ssotArtifacts,
        wegameRunesGems: { ...r1.ssotArtifacts.wegameRunesGems, bases: [] },
      });
      assert.equal(brokenInv.ok, false);
      assert.ok(brokenInv.violations.length > 0);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("enforces unified CLI flags (--profile, --offline, --accept-drift --reason, accept-baseline, Fail-Closed Exit 2)", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-cli-flags-"));
    try {
      const outDrifted = path.join(tmp, "out_drifted");
      // Drifted 1.0 fixtures have broken normative intents -> BLOCK_FATAL Exit 2 & zero writes!
      const rcFatal = runRegenerateCli([
        "sync",
        "--profile",
        "trade-only",
        "--offline",
        "--meta-dir",
        DRIFTED_META_DIR,
        "--out-dir",
        outDrifted,
      ]);
      assert.equal(rcFatal, 2);
      assert.equal(fs.existsSync(outDrifted), false);

      // Patch bump against 0.5.5 baseline without --accept-drift -> WARN_DRIFT Exit 1 & zero writes!
      const outWarn = path.join(tmp, "out_warn");
      const rcWarn = runRegenerateCli([
        "sync",
        "--profile",
        "trade-only",
        "--offline",
        "--meta-dir",
        BASE_META_DIR,
        "--baseline-fp",
        BASELINE_FP_PATH,
        "--patch",
        "1.1.0",
        "--out-dir",
        outWarn,
      ]);
      assert.equal(rcWarn, 1);
      assert.equal(fs.existsSync(outWarn), false);

      // --accept-drift WITHOUT --reason -> Exit 2!
      const rcNoReason = runRegenerateCli([
        "sync",
        "--meta-dir",
        BASE_META_DIR,
        "--baseline-fp",
        BASELINE_FP_PATH,
        "--patch",
        "1.1.0",
        "--accept-drift",
      ]);
      assert.equal(rcNoReason, 2);

      // --accept-drift WITH --reason -> Exit 0 and emits SSOT!
      const outOk = path.join(tmp, "out_ok");
      const rcAccepted = runRegenerateCli([
        "sync",
        "--profile",
        "trade-only",
        "--offline",
        "--meta-dir",
        BASE_META_DIR,
        "--baseline-fp",
        BASELINE_FP_PATH,
        "--patch",
        "1.1.0",
        "--accept-drift",
        "--reason",
        "PoE2 1.1 launch refresh",
        "--out-dir",
        outOk,
      ]);
      assert.equal(rcAccepted, 0);
      assert.ok(fs.existsSync(path.join(outOk, "trade2_stat_i18n.json.gz")));
      assert.ok(fs.existsSync(path.join(outOk, "data_manifest.json")));

      // accept-baseline writes updated fingerprints cleanly when --reason is supplied
      const newBaseline = path.join(tmp, "new_baseline.json");
      const rcBaselineNoReason = runRegenerateCli([
        "accept-baseline",
        "--meta-dir",
        BASE_META_DIR,
        "--baseline-fp",
        newBaseline,
      ]);
      assert.equal(rcBaselineNoReason, 1);
      assert.equal(fs.existsSync(newBaseline), false);

      const rcBaselineOk = runRegenerateCli([
        "accept-baseline",
        "--meta-dir",
        BASE_META_DIR,
        "--baseline-fp",
        newBaseline,
        "--patch",
        "1.0.0",
        "--reason",
        "Lock 1.0 baseline",
      ]);
      assert.equal(rcBaselineOk, 0);
      assert.equal(readSchemaFingerprintsFile(newBaseline).poe2Patch, "1.0.0");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("auto-updates sibling assets/manifest.json bytes and sha256 when --write-ssot writes to assets/data", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-assets-manifest-sync-"));
    try {
      const assetsDir = path.join(tmp, "assets");
      const luaDir = path.join(assetsDir, "lua");
      const dataDir = path.join(assetsDir, "data");
      fs.mkdirSync(luaDir, { recursive: true });
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(path.join(luaDir, "headless_runner.lua"), "-- runner\n", "utf8");
      const manifestPath = path.join(assetsDir, "manifest.json");
      fs.writeFileSync(
        manifestPath,
        `${JSON.stringify(
          {
            schemaVersion: 1,
            game: "poe2",
            license: "GPL-3.0-only",
            assetRoot: "assets",
            counts: { lua: 0, data: 0, total: 0 },
            files: [],
          },
          null,
          2,
        )}\n`,
        "utf8",
      );

      const rc = runRegenerateCli([
        "sync",
        "--profile",
        "trade-only",
        "--offline",
        "--meta-dir",
        BASE_META_DIR,
        "--out-dir",
        dataDir,
        "--write-ssot",
      ]);
      assert.equal(rc, 0);

      const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      assert.ok(typeof parsed === "object" && parsed !== null && !Array.isArray(parsed));
      const filesRaw: unknown = Reflect.get(parsed, "files");
      const countsRaw: unknown = Reflect.get(parsed, "counts");
      assert.ok(Array.isArray(filesRaw) && filesRaw.length > 1);
      assert.ok(typeof countsRaw === "object" && countsRaw !== null && !Array.isArray(countsRaw));
      assert.equal(Reflect.get(countsRaw, "lua"), 1);
      assert.equal(Reflect.get(countsRaw, "total"), filesRaw.length);

      let foundBases = false;
      for (const entry of filesRaw) {
        assert.ok(typeof entry === "object" && entry !== null && !Array.isArray(entry));
        const relFile: unknown = Reflect.get(entry, "file");
        const bytes: unknown = Reflect.get(entry, "bytes");
        const sha256: unknown = Reflect.get(entry, "sha256");
        assert.equal(typeof relFile, "string");
        assert.equal(typeof bytes, "number");
        assert.equal(typeof sha256, "string");
        if (typeof relFile !== "string") {
          continue;
        }
        const buf = fs.readFileSync(path.join(assetsDir, ...relFile.split("/")));
        assert.equal(bytes, buf.byteLength, `bytes mismatch for ${relFile}`);
        assert.equal(
          sha256,
          createHash("sha256").update(buf).digest("hex"),
          `sha256 mismatch for ${relFile}`,
        );
        if (relFile === "data/poe2_en_bases.json.gz") {
          foundBases = true;
        }
      }
      assert.equal(foundBases, true, "expected data/poe2_en_bases.json.gz in synced manifest");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
