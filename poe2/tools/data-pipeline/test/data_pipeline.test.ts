// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runDriftCli } from "../src/check_drift.js";
import {
  compareSnapshots,
  computeSnapshotFingerprint,
  loadSnapshotBundles,
  NORMATIVE_TABLET_INTENTS,
} from "../src/trade2/fingerprint.js";
import {
  countGroupedEntries,
  makeDriftedItems,
  selectStatIdsFromIntl,
  trimItems,
  trimLeagues,
  trimStats,
} from "../src/trade2/snapshot.js";
import { TRADE2_REALMS } from "../src/types.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const TOOL_ROOT = path.resolve(TEST_DIR, "..");
// Support running either directly from test/ or from compiled dist/test/
const BASE_FIXTURES_DIR = TOOL_ROOT.endsWith(`${path.sep}dist`)
  ? path.resolve(TOOL_ROOT, "../fixtures/trade2_meta")
  : path.resolve(TOOL_ROOT, "fixtures/trade2_meta");
const DRIFTED_FIXTURES_DIR = path.join(BASE_FIXTURES_DIR, "drifted_1_0");

describe("data-pipeline offline Trade2 fixtures & drift detector", () => {
  it("loads all 18 Trade2 baseline and drifted_1_0 fixtures cleanly", () => {
    const baseBundles = loadSnapshotBundles(BASE_FIXTURES_DIR);
    const driftBundles = loadSnapshotBundles(DRIFTED_FIXTURES_DIR);

    for (const realm of TRADE2_REALMS) {
      assert.ok(
        baseBundles[realm].leagues.result.length > 0,
        `${realm} baseline leagues non-empty`,
      );
      assert.ok(
        countGroupedEntries(baseBundles[realm].items) > 0,
        `${realm} baseline items non-empty`,
      );
      assert.ok(
        countGroupedEntries(baseBundles[realm].stats) > 0,
        `${realm} baseline stats non-empty`,
      );
      assert.ok(
        driftBundles[realm].leagues.result.length > 0,
        `${realm} drifted leagues non-empty`,
      );
      assert.ok(
        countGroupedEntries(driftBundles[realm].items) > 0,
        `${realm} drifted items non-empty`,
      );
      assert.ok(
        countGroupedEntries(driftBundles[realm].stats) > 0,
        `${realm} drifted stats non-empty`,
      );
    }
  });

  it("computes deterministic structural fingerprints with zero broken normative intents on baseline", () => {
    const fp1 = computeSnapshotFingerprint(BASE_FIXTURES_DIR);
    const fp2 = computeSnapshotFingerprint(BASE_FIXTURES_DIR);

    assert.equal(fp1.overallSha256, fp2.overallSha256);
    assert.equal(fp1.overallSha256.length, 64);
    assert.equal(fp1.brokenIntents.length, 0, JSON.stringify(fp1.brokenIntents));
    assert.equal(
      Object.keys(fp1.resolvedIntents).length,
      Object.keys(NORMATIVE_TABLET_INTENTS).length,
    );
    assert.ok(fp1.realms.intl.tabletBases.includes("Breach Tablet"));
    assert.ok(fp1.realms.tw.tabletBases.includes("裂痕碑牌"));
    assert.ok(fp1.realms.cn.tabletBases.includes("裂隙石板"));
    assert.equal(fp1.realms.intl.defaultLeague, "Conquerors of Wraeclast");
    assert.equal(fp1.realms.tw.defaultLeague, "瓦爾克拉斯征服者");
    assert.equal(fp1.realms.cn.defaultLeague, "瓦尔克拉斯征服者");

    const baseBundles = loadSnapshotBundles(BASE_FIXTURES_DIR);
    for (const realm of ["intl", "tw", "cn"] as const) {
      const ids = new Set(
        baseBundles[realm].stats.result.flatMap((g) => g.entries.map((e) => e.id)),
      );
      for (const conquerorOpt of [21, 22, 23, 24, 25, 26, 27, 28]) {
        assert.ok(
          ids.has(`explicit.stat_3418580811|${conquerorOpt}`),
          `${realm} missing timeless conqueror option ${conquerorOpt}`,
        );
      }
      assert.ok(
        ids.has("explicit.stat_3642528642|6"),
        `${realm} missing Controlled Metamorphosis ring`,
      );
      assert.ok(ids.has("explicit.stat_3891355829|3"), `${realm} missing Time-Lost radius`);
      assert.ok(
        ids.has("explicit.stat_1060572482"),
        `${realm} missing Time-Lost small passive effect`,
      );
      assert.ok(
        [...ids].some((id) => id.startsWith("explicit.stat_2422708892|")),
        `${realm} missing From Nothing keystone stat`,
      );
    }

    const selfDiff = compareSnapshots(BASE_FIXTURES_DIR, BASE_FIXTURES_DIR);
    assert.equal(selfDiff.drifted, false);
    assert.equal(selfDiff.newlyBrokenIntents.length, 0);
  });

  it("deterministically detects baseline vs drifted_1_0 schema drift across all 3 realms", () => {
    const report = compareSnapshots(BASE_FIXTURES_DIR, DRIFTED_FIXTURES_DIR);

    assert.equal(report.drifted, true);
    assert.notEqual(report.baselineSha256, report.candidateSha256);

    assert.equal(report.realms.intl.changed, true);
    assert.deepEqual(report.realms.intl.removedTabletBases, ["Breach Tablet"]);
    assert.ok(report.realms.intl.removedStatIds.includes("implicit.stat_2219129443"));

    assert.equal(report.realms.tw.changed, true);
    assert.deepEqual(report.realms.tw.removedTabletBases, ["裂痕碑牌"]);
    assert.ok(report.realms.tw.removedStatIds.includes("implicit.stat_2219129443"));

    assert.equal(report.realms.cn.changed, true);
    assert.deepEqual(report.realms.cn.removedTabletBases, ["裂隙石板"]);
    assert.ok(report.realms.cn.removedStatIds.includes("implicit.stat_2219129443"));

    for (const expectedBroken of [
      "breach_wombgifts",
      "breach_hiveblood",
      "monster_effectiveness",
    ]) {
      assert.ok(
        report.newlyBrokenIntents.includes(expectedBroken),
        `expected broken intent '${expectedBroken}' in ${JSON.stringify(report.newlyBrokenIntents)}`,
      );
    }
  });

  it("supports pure snapshot trimming & drift generation helpers", () => {
    const leagues = trimLeagues({
      result: [
        { id: "Standard", realm: "poe2", text: "Standard" },
        { id: "Other", realm: "pc", text: "Other" },
      ],
    });
    assert.equal(leagues.result.length, 1);
    assert.equal(leagues.result[0]?.id, "Standard");

    const items = trimItems({
      result: [
        {
          id: "map",
          label: "Maps",
          entries: [
            { type: "Breach Tablet" },
            { type: "Irradiated Tablet" },
            { type: "Simple Robe" },
          ],
        },
      ],
    });
    assert.equal(countGroupedEntries(items), 2);

    const drifted = makeDriftedItems(items);
    assert.equal(countGroupedEntries(drifted), 1);
    assert.equal(drifted.result[0]?.entries[0]?.type, "Irradiated Tablet");

    const rawStats = {
      result: [
        {
          id: "explicit",
          label: "Explicit",
          entries: [
            {
              id: "explicit.stat_1",
              text: "Monsters have #% increased Effectiveness",
              type: "explicit",
            },
            {
              id: "explicit.stat_2",
              text: "#% increased Pack Size in Map",
              type: "explicit",
            },
            {
              id: "explicit.stat_3418580811|21",
              text: "Remembrancing # songworthy deeds by the line of Vorana",
              type: "explicit",
            },
            {
              id: "explicit.stat_3418580811|24",
              text: "Glorifying the defilement of # souls in tribute to Amanamu",
              type: "explicit",
            },
            {
              id: "explicit.stat_3642528642|6",
              text: "Only affects Passives in Large Ring",
              type: "explicit",
            },
            {
              id: "explicit.stat_3891355829|3",
              text: "Upgrades Radius to Large",
              type: "explicit",
            },
            {
              id: "explicit.stat_2422708892|46742",
              text: "Passives in Radius of Chaos Inoculation can be Allocated without being connected to your tree",
              type: "explicit",
            },
          ],
        },
      ],
    };
    const { keepIds, driftRemoveIds } = selectStatIdsFromIntl(rawStats);
    assert.ok(keepIds.has("explicit.stat_1"));
    assert.ok(keepIds.has("explicit.stat_2"));
    assert.ok(keepIds.has("explicit.stat_3418580811|21"));
    assert.ok(keepIds.has("explicit.stat_3418580811|24"));
    assert.ok(keepIds.has("explicit.stat_3642528642|6"));
    assert.ok(keepIds.has("explicit.stat_3891355829|3"));
    assert.ok(keepIds.has("explicit.stat_2422708892|46742"));
    assert.ok(driftRemoveIds.has("explicit.stat_1"));
    assert.ok(!driftRemoveIds.has("explicit.stat_2"));

    const trimmedBase = trimStats(rawStats, keepIds);
    const trimmedDrift = trimStats(rawStats, keepIds, driftRemoveIds);
    assert.equal(countGroupedEntries(trimmedBase), 7);
    assert.equal(countGroupedEntries(trimmedDrift), 6);
  });

  it("CLI check-drift returns expected exit codes for baseline and drifted_1_0", () => {
    assert.equal(runDriftCli(["--baseline", BASE_FIXTURES_DIR]), 0);
    assert.equal(
      runDriftCli([
        "--baseline",
        BASE_FIXTURES_DIR,
        "--candidate",
        DRIFTED_FIXTURES_DIR,
        "--expect-drift",
      ]),
      0,
    );
    assert.equal(
      runDriftCli([
        "--baseline",
        BASE_FIXTURES_DIR,
        "--candidate",
        DRIFTED_FIXTURES_DIR,
        "--fail-on-drift",
      ]),
      1,
    );
  });
});
