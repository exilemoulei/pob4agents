// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { TOTAL_BUNDLE_BUDGET_BYTES } from "../src/guards.js";
import { buildTree10Asset, runTree10Cli } from "../src/tree10/cli.js";
import { convertGggTree10Data } from "../src/tree10/convert.js";
import { gzipTree10Lua, serializeTree10Lua } from "../src/tree10/serialize.js";
import {
  cleanTreeText,
  TREE_1_0_JEWEL_RADIUS,
  TREE_1_0_ORBIT_RADII,
  TREE_1_0_SKILLS_PER_ORBIT,
} from "../src/tree10/types.js";

function resolveRepoAssetsDataDir(): string {
  let cur = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    const candidate = path.join(cur, "assets", "data");
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(cur);
    if (parent === cur) {
      break;
    }
    cur = parent;
  }
  throw new Error("Could not locate poe2/assets/data from test directory");
}

function makeSampleClassesAndOverrides(): {
  readonly classes: readonly Record<string, unknown>[];
  readonly skillOverrides: Readonly<Record<string, unknown>>;
} {
  return {
    classes: [
      { name: "Marauder", base_str: 15, base_dex: 7, base_int: 7, ascendancies: [] },
      {
        name: "Witch",
        base_str: 7,
        base_dex: 7,
        base_int: 15,
        overridePairs: { "1755": 31707 },
        ascendancies: [
          { id: "Witch3", name: "Lich", overridePairs: [] },
          { id: "Witch3b", name: "Abyssal Lich", overridePairs: { "2516": 11705 } },
        ],
      },
      {
        name: "Duelist",
        base_str: 11,
        base_dex: 11,
        base_int: 7,
        overridePairs: { "97": 15734 },
        ascendancies: [
          { id: "Duelist1", name: "Master at Arms", overridePairs: [] },
          { id: "Duelist2", name: "Knight", overridePairs: [] },
          { id: "Duelist3", name: null, overridePairs: [] },
        ],
      },
      {
        name: "Druid",
        base_str: 11,
        base_dex: 7,
        base_int: 11,
        ascendancies: [{ id: "Druid1", name: "Oracle", overridePairs: [] }],
      },
    ],
    skillOverrides: {
      "26297": { skill: 26297, name: "Strength", stats: ["+5 to [Strength]"] },
      "14927": { skill: 14927, name: "Dexterity", stats: ["+5 to [Dexterity]"] },
      "57022": { skill: 57022, name: "Intelligence", stats: ["+5 to [Intelligence]"] },
      "15734": { skill: 15734, name: "Melee Edge", stats: ["10% increased [Melee] Damage"] },
      "31707": {
        skill: 31707,
        name: "Spell and Minion Damage",
        stats: ["8% increased Spell Damage"],
      },
      "11705": {
        skill: 11705,
        name: "Steward of Kulemak",
        ascendancyId: "Witch3b",
        stats: ["Grants Skill: <underline>{Abyssal Apparition}"],
      },
      "19007": {
        skill: 19007,
        name: "Redblade",
        isNotable: true,
        ascendancyId: "Duelist1",
        stats: ["Grants Skill: <underline>{Forge of the Molten One}"],
        grantedSkill: { baseType: "Forge of the Molten One" },
      },
      "19993": {
        skill: 19993,
        name: "Mutewind",
        isNotable: true,
        ascendancyId: "Duelist1",
        stats: ["Grants Skill: <underline>{Tempest of the Snowy Peaks}"],
        grantedSkill: { baseType: "Tempest of the Snowy Peaks" },
      },
      "20051": {
        skill: 20051,
        name: "Brinerot",
        isNotable: true,
        ascendancyId: "Duelist1",
        stats: ["Grants Skill: <underline>{Conduit of the Stormy Seas}"],
        grantedSkill: { baseType: "Conduit of the Stormy Seas" },
      },
    },
  };
}

function makeSampleNodes(): Readonly<Record<string, unknown>> {
  return {
    root: { group: 0, orbit: 0, orbitIndex: 0, out: ["50986"], in: [] },
    "50986": {
      skill: 50986,
      name: "DUELIST",
      classStartIndex: [2],
      group: 100,
      orbit: 0,
      orbitIndex: 0,
      out: ["97", "62386", "10889"],
      in: [],
    },
    "97": {
      skill: 97,
      name: "Attack Damage",
      stats: ["8% increased [Attack] Damage"],
      group: 100,
      orbit: 1,
      orbitIndex: 0,
      connections: [{ to: "722", orbit: 4, orbitX: 10, orbitY: 20 }],
      out: ["722", "1755"],
      in: ["50986"],
    },
    "1755": {
      skill: 1755,
      name: "Spell Damage",
      stats: ["8% increased [Spell] Damage"],
      group: 100,
      orbit: 1,
      orbitIndex: 1,
      out: [],
      in: ["97"],
    },
    "722": {
      skill: 722,
      name: "Attribute",
      isGenericAttribute: true,
      stats: ["+5 to any [Attributes|Attribute]"],
      group: 100,
      orbit: 1,
      orbitIndex: 2,
      out: [],
      in: ["97"],
    },
    "62386": {
      skill: 62386,
      name: "Master at Arms",
      isAscendancyStart: true,
      ascendancyId: "Duelist1",
      group: 200,
      orbit: 0,
      orbitIndex: 0,
      out: ["635"],
      in: ["50986"],
    },
    "635": {
      skill: 635,
      name: "Lessons in War",
      isNotable: true,
      isMultipleChoiceVariant: true,
      ascendancyId: "Duelist1",
      variantEffects: [
        { stats: ["Grants Skill: <underline>{Forge of the Molten One}"] },
        { stats: ["Grants Skill: <underline>{Tempest of the Snowy Peaks}"] },
        { stats: ["Grants Skill: <underline>{Conduit of the Stormy Seas}"] },
      ],
      stats: ["Select a Skill learned from your time with a Warband"],
      group: 200,
      orbit: 3,
      orbitIndex: 0,
      out: ["15234"],
      in: ["62386"],
    },
    "15234": {
      skill: 15234,
      name: "Molten Offering",
      isNotable: true,
      ascendancyId: "Duelist1",
      unlockConstraint: { nodes: [19007, 19993, 20051] },
      stats: ["Gain added [Fire] damage"],
      group: 200,
      orbit: 3,
      orbitIndex: 1,
      out: [],
      in: ["635"],
    },
    "240": {
      skill: 240,
      name: "Lightning Mastery",
      isMastery: true,
      group: 200,
      orbit: 0,
      orbitIndex: 0,
      out: ["635"],
      in: [],
    },
    "3367": {
      id: "voices_jewel_slot5",
      skill: 3367,
      name: "[SinisterJewelSockets|Sinister] [Jewel] Socket",
      isJewelSocket: true,
      isBlighted: true,
      group: 200,
      orbit: 0,
      orbitIndex: 0,
      out: [],
      in: [],
    },
    "23710": {
      skill: 23710,
      name: "Necromancer",
      isAscendancyStart: true,
      ascendancyId: "Witch3",
      group: 300,
      orbit: 0,
      orbitIndex: 0,
      out: ["2516"],
      in: [],
    },
    "2516": {
      skill: 2516,
      name: "Price of Power",
      isNotable: true,
      ascendancyId: "Witch3",
      stats: ["Spells consume a [PowerCharge|Power Charge]"],
      group: 300,
      orbit: 0,
      orbitIndex: 0,
      out: [],
      in: ["23710"],
    },
    "17788": {
      skill: 17788,
      name: "Crystalline Phylactery",
      isNotable: true,
      isJewelSocket: true,
      ascendancyId: "Witch3",
      group: 300,
      orbit: 0,
      orbitIndex: 0,
      out: [],
      in: [],
    },
    "5571": {
      skill: 5571,
      name: "The Unseen Path",
      isNotable: true,
      ascendancyId: "Druid1",
      group: 300,
      orbit: 0,
      orbitIndex: 0,
      out: [],
      in: [],
    },
    "479": {
      skill: 479,
      name: "Hidden Forms",
      isNotable: true,
      unlockConstraint: { nodes: [5571], ascendancy: "Druid1" },
      group: 300,
      orbit: 0,
      orbitIndex: 0,
      out: [],
      in: [],
    },
    "10889": {
      skill: 10889,
      name: "",
      isAscendancyStart: true,
      ascendancyId: "Duelist3",
      group: 400,
      orbit: 0,
      orbitIndex: 0,
      out: [],
      in: ["50986"],
    },
  };
}

function makeSampleGgg10Json(): Record<string, unknown> {
  const { classes, skillOverrides } = makeSampleClassesAndOverrides();
  return {
    tree: "Default",
    min_x: -22597,
    max_x: 21814,
    min_y: -18720,
    max_y: 20053,
    classes,
    groups: {
      "100": { x: 100, y: 200, orbits: [0, 1], nodes: ["50986", "97", "1755", "722"] },
      "200": { x: 300, y: 400, orbits: [0, 3], nodes: ["62386", "635", "15234", "240", "3367"] },
      "300": { x: 500, y: 600, orbits: [0], nodes: ["23710", "2516", "17788", "479", "5571"] },
      "400": { x: 700, y: 800, orbits: [0], nodes: ["10889"] },
    },
    jewelSlots: [3367, 17788],
    skillOverrides,
    nodes: makeSampleNodes(),
  };
}

describe("@pob4agents/data-pipeline GGG 1.0 passive tree converter", () => {
  it("strips PoE2 bracket and angle-tag tooltip markup cleanly", () => {
    assert.equal(
      cleanTreeText("[SinisterJewelSockets|Sinister] [Jewel] Socket"),
      "Sinister Jewel Socket",
    );
    assert.equal(
      cleanTreeText("Grants Skill: <underline>{Forge of the Molten One}"),
      "Grants Skill: Forge of the Molten One",
    );
    assert.equal(cleanTreeText("15% increased chance to [Shock]"), "15% increased chance to Shock");
  });

  it("converts connections, ascendancyId, skillOverrides (19007/19993/20051), unlockConstraint, jewelSlots, and constants deterministically", () => {
    const converted = convertGggTree10Data(makeSampleGgg10Json());

    assert.equal(converted.summary.skippedPlaceholderNodes, 1);
    assert.equal(converted.summary.overrideNodes, 3);
    assert.equal(converted.summary.notables, 6);
    assert.equal(converted.summary.jewelSockets, 2);
    assert.equal(converted.summary.jewelSlots, 2);
    assert.equal(converted.summary.classes, 4);
    assert.equal(converted.summary.playableClasses, 3);

    const byId = new Map(converted.nodes.map((n) => [n.skill, n]));

    // Placeholder ascendancy node 10889 (Duelist3: null) is dropped and removed from start edges
    assert.equal(byId.has(10889), false);
    const duelistStart = byId.get(50986);
    assert.deepEqual(duelistStart?.classesStart, ["Duelist"]);
    assert.deepEqual(
      duelistStart?.connections.map((c) => c.id),
      [97, 62386],
    );

    // Node 97 preserves arc orbit from connections and merges out edge with orbit=0, plus class switchable override
    const node97 = byId.get(97);
    assert.deepEqual(node97?.connections, [
      { id: 722, orbit: 4 },
      { id: 1755, orbit: 0 },
    ]);
    assert.equal(node97?.isSwitchable, true);
    assert.equal(node97?.switchOptions?.get("Duelist")?.id, 15734);

    // Attribute node gets 3 attribute options from skillOverrides
    const attrNode = byId.get(722);
    assert.equal(attrNode?.isAttribute, true);
    assert.equal(attrNode?.attributeOptions?.length, 3);
    assert.equal(attrNode?.attributeOptions?.[0]?.name, "Strength");

    // Lich start node renamed to "Lich" and switchable to "Abyssal Lich"
    const lichStart = byId.get(23710);
    assert.equal(lichStart?.name, "Lich");
    assert.equal(lichStart?.ascendancyName, "Lich");
    assert.equal(lichStart?.switchOptions?.get("Abyssal Lich")?.ascendancyName, "Abyssal Lich");
    assert.equal(byId.get(2516)?.switchOptions?.get("Abyssal Lich")?.id, 11705);

    // Master at Arms warband overrides 19007/19993/20051 materialized with Lessons in War host group (200)
    for (const [id, name] of [
      [19007, "Redblade"],
      [19993, "Mutewind"],
      [20051, "Brinerot"],
    ] as const) {
      const ovrNode = byId.get(id);
      assert.ok(ovrNode !== undefined, `missing materialized override node ${id}`);
      assert.equal(ovrNode.name, name);
      assert.equal(ovrNode.ascendancyName, "Master at Arms");
      assert.equal(ovrNode.group, 200);
      assert.equal(ovrNode.isNotable, undefined);
      assert.equal(ovrNode.isSkillOverride, true);
    }
    assert.deepEqual(
      converted.skillOverrides.map((o) => o.skill),
      [19007, 19993, 20051],
    );

    // unlockConstraint.ascendancy mapped from Druid1 -> Oracle
    assert.deepEqual(byId.get(479)?.unlockConstraint, { ascendancy: "Oracle", nodes: [5571] });

    // Mastery becomes isOnlyImage; Sinister socket gets noRadius + sinister; Crystalline Phylactery gets containJewelSocket
    assert.equal(byId.get(240)?.isOnlyImage, true);
    assert.equal(byId.get(3367)?.name, "Sinister Jewel Socket");
    assert.equal(byId.get(3367)?.sinister, true);
    assert.equal(byId.get(3367)?.noRadius, true);
    assert.equal(byId.get(17788)?.containJewelSocket, true);

    // Serialization + deterministic gzip reproducibility
    const lua1 = serializeTree10Lua(converted);
    const lua2 = serializeTree10Lua(converted);
    assert.equal(lua1, lua2);
    assert.match(lua1, /orbitRadii=\{/);
    assert.match(lua1, /skillsPerOrbit=\{/);
    assert.match(lua1, /jewelRadius=\{/);
    assert.equal(TREE_1_0_ORBIT_RADII[2], 164);
    assert.equal(TREE_1_0_SKILLS_PER_ORBIT[9], 144);
    assert.equal(TREE_1_0_JEWEL_RADIUS[0]?.outer, 700);

    const gz1 = gzipTree10Lua(lua1);
    const gz2 = gzipTree10Lua(lua2);
    assert.equal(gz1.sha256, gz2.sha256);
    assert.equal(gunzipSync(gz1.gzBuffer).toString("utf8"), lua1);
  });

  it("writes deterministic tree_1_0.lua.gz via CLI and rejects unknown flags", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-tree10-cli-"));
    try {
      const inputPath = path.join(tmpDir, "data.json");
      const outputPath = path.join(tmpDir, "out", "tree_1_0.lua.gz");
      fs.writeFileSync(inputPath, JSON.stringify(makeSampleGgg10Json()), "utf8");

      const built = buildTree10Asset(inputPath, outputPath);
      assert.equal(fs.existsSync(outputPath), true);
      assert.equal(built.diskBytes, fs.statSync(outputPath).size);
      assert.equal(runTree10Cli(["--input", inputPath, "--output", outputPath, "--json"]), 0);
      assert.equal(runTree10Cli(["--unknown-flag"]), 1);
      assert.equal(runTree10Cli(["--input", inputPath]), 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("validates shipped assets/data/tree_1_0.lua.gz completeness and 2.00 MiB SEA bundle budget", () => {
    const dataDir = resolveRepoAssetsDataDir();
    const treeGzPath = path.join(dataDir, "tree_1_0.lua.gz");
    assert.equal(fs.existsSync(treeGzPath), true, "poe2/assets/data/tree_1_0.lua.gz must exist");

    const gzBuf = fs.readFileSync(treeGzPath);
    assert.ok(
      gzBuf.byteLength <= 350 * 1024,
      `tree_1_0.lua.gz size ${gzBuf.byteLength}B exceeds 350 KiB target`,
    );

    let totalDataBytes = 0;
    for (const entry of fs.readdirSync(dataDir, { withFileTypes: true })) {
      if (entry.isFile()) {
        totalDataBytes += fs.statSync(path.join(dataDir, entry.name)).size;
      }
    }
    assert.ok(
      totalDataBytes <= 2_097_152 && totalDataBytes <= TOTAL_BUNDLE_BUDGET_BYTES,
      `assets/data total ${totalDataBytes}B must stay <= 2.00 MiB hard cap (2,097,152B / ${TOTAL_BUNDLE_BUDGET_BYTES}B)`,
    );

    const luaText = gunzipSync(gzBuf).toString("utf8");
    assert.ok(luaText.startsWith("return {"), "tree_1_0.lua must return a Lua table");

    const nodesSectionStart = luaText.indexOf("\nnodes={\n");
    const nodesSectionEnd = luaText.indexOf("\n},\nskillOverrides={", nodesSectionStart);
    assert.ok(nodesSectionStart > 0 && nodesSectionEnd > nodesSectionStart);
    const nodeLines = luaText
      .slice(nodesSectionStart + "\nnodes={\n".length, nodesSectionEnd)
      .split("\n")
      .filter((line) => line.startsWith("["));

    let notables = 0;
    let keystones = 0;
    let jewelSockets = 0;
    let ascStarts = 0;
    for (const line of nodeLines) {
      if (line.includes("isNotable=true")) notables += 1;
      if (line.includes("isKeystone=true")) keystones += 1;
      if (line.includes("isJewelSocket=true")) jewelSockets += 1;
      if (line.includes("isAscendancyStart=true")) ascStarts += 1;
    }

    assert.ok(nodeLines.length >= 5400, `expected >= 5400 nodes, got ${nodeLines.length}`);
    assert.equal(notables, 1326, "expected exact 1,326 notables");
    assert.equal(keystones, 38, "expected exact 38 keystones");
    assert.equal(jewelSockets, 67, "expected exact 67 jewel sockets");
    assert.equal(ascStarts, 26, "expected 26 ascendancy start nodes");

    // Classes & new 1.0 ascendancies
    for (const token of [
      'name="Duelist"',
      'name="Master at Arms"',
      'name="Knight"',
      'name="Shadow"',
      'name="Assassin"',
      'name="Infiltrator"',
      'name="Redblade"',
      'name="Mutewind"',
      'name="Brinerot"',
      'outer=700,col="^xBB6600",label="Small"',
    ]) {
      assert.ok(luaText.includes(token), `expected ${token} in tree_1_0.lua`);
    }
  });
});
