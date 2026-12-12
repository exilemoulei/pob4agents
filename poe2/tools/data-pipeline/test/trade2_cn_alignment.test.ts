// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import zlib from "node:zlib";
import {
  alignTrade2InstillsCnNames,
  alignTrade2ItemsCnNames,
  alignTrade2StaticCnNames,
  buildTrade2CnStatPatch,
  compileSsotArtifacts,
  emitSsotBundle,
  loadTrade2CnOverlayDir,
  lookupStaticCnName,
  type Trade2ItemsInput,
  type Trade2StaticDoc,
  type Trade2StatsDoc,
} from "../src/index.js";

describe("Trade2 CN dual-source alignment (static, items, instills, and 0/1-# stat patch)", () => {
  it("aligns /static 1.0 currencies, Forgemarks, Verisium, Wombgifts, and runes 1:1 by id while tracking unmatched and CN collisions", () => {
    const intlStatic: Trade2StaticDoc = {
      result: [
        {
          id: "Forgemarks",
          label: "Forgemarks",
          entries: [
            { id: "crimson-iron", text: "Crimson Iron" },
            { id: "verisium", text: "Verisium" },
            { id: "ornate-wombgift", text: "Ornate Wombgift" },
            { id: "intl-only-item", text: "Intl Only Unmatched" },
          ],
        },
        {
          id: "Runes",
          label: "Runes",
          entries: [
            { id: "sep", text: "Runes" },
            { id: "iron-rune", text: "Iron Rune" },
            { id: "soul-core-of-ticaba", text: "Soul Core of Ticaba" },
            { id: "legacy-of-edyrns-tusks", text: "Legacy of Edyrn's Tusks" },
            { id: "dup-a", text: "Duplicate Static A" },
            { id: "dup-b", text: "Duplicate Static B" },
            { id: "dnt-rune", text: "[DNT] Playtest Rune" },
          ],
        },
      ],
    };
    const cnStatic: Trade2StaticDoc = {
      result: [
        {
          id: "Forgemarks",
          label: "锻造印记",
          entries: [
            { id: "crimson-iron", text: "赤红之铁" },
            { id: "verisium", text: "维金" },
            { id: "ornate-wombgift", text: "华丽孕育赠礼" },
            { id: "cn-only-item", text: "国服独有条目" },
          ],
        },
        {
          id: "Runes",
          label: "符文",
          entries: [
            { id: "sep", text: "符文" },
            { id: "iron-rune", text: "钢铁符文" },
            { id: "soul-core-of-ticaba", text: "提卡巴的灵核" },
            { id: "legacy-of-edyrns-tusks", text: "艾丁的獠牙之遗产" },
            { id: "dup-a", text: "重名碰撞通货" },
            { id: "dup-b", text: "重名碰撞通货" },
            { id: "dnt-rune", text: "[DNT] 测试符文" },
          ],
        },
      ],
    };

    const aligned = alignTrade2StaticCnNames(intlStatic, cnStatic);
    assert.equal(aligned.alignedCount, 8);
    assert.equal(aligned.unmatchedIntlCount, 1);
    assert.equal(aligned.unmatchedCnCount, 1);
    assert.equal(aligned.cnCollisionCount, 1);
    assert.equal(aligned.dntSkippedCount, 2);
    assert.equal(lookupStaticCnName(aligned, "Crimson Iron"), "赤红之铁");
    assert.equal(lookupStaticCnName(aligned, "Verisium"), "维金");
    assert.equal(lookupStaticCnName(aligned, "Ornate Wombgift"), "华丽孕育赠礼");
    assert.equal(lookupStaticCnName(aligned, "Iron Rune"), "钢铁符文");
    assert.equal(lookupStaticCnName(aligned, "Soul Core of Ticaba"), "提卡巴的灵核");
    assert.equal(lookupStaticCnName(aligned, "Legacy of Edyrns Tusks"), "艾丁的獠牙之遗产");
    assert.equal(lookupStaticCnName(aligned, "[DNT] Playtest Rune"), undefined);
    // Reverse map rejects colliding CN text instead of silently picking one EN target
    assert.equal(aligned.cnToEn.get("赤红之铁"), "Crimson Iron");
    assert.equal(aligned.cnToEn.has("重名碰撞通货"), false);
  });

  it("aligns /items strictly by verified anchors, RF/RM derivation, singleton/N-1 uniques, and NEVER zips unequal or reordered arrays", () => {
    const intlItems: Trade2ItemsInput = {
      result: [
        {
          id: "wombgift",
          label: "Wombgifts",
          entries: [{ type: "Ornate Wombgift" }, { type: "Lavish Wombgift" }],
        },
        {
          id: "weapon",
          label: "Weapons",
          // Unequal lengths AND reversed order vs CN: must NEVER zip by index!
          entries: [
            { type: "Unanchored Sword A" },
            { type: "Unanchored Sword B" },
            { type: "Unanchored Sword C" },
            { type: "Charred Shortsword", name: "INCOMPLETE", flags: { unique: true } },
          ],
        },
        {
          id: "jewel",
          label: "Jewels",
          // Equal length but reordered without anchors: must NEVER zip by index!
          entries: [{ type: "Unknown Jewel Alpha" }, { type: "Unknown Jewel Beta" }],
        },
        {
          id: "armour",
          label: "Armour",
          entries: [
            { type: "Twig Focus" },
            { type: "Runeforged Twig Focus" },
            { type: "Runemastered Twig Focus" },
            { type: "Plated Buckler" },
            { type: "Runeforged Plated Buckler" },
            { type: "Plated Buckler", name: "Rondel de Ezo", flags: { unique: true } },
            { type: "Twig Focus", name: "Known Focus Unique", flags: { unique: true } },
            { type: "Twig Focus", name: "Eliminated Focus Unique", flags: { unique: true } },
          ],
        },
      ],
    };
    const cnItems: Trade2ItemsInput = {
      result: [
        {
          id: "wombgift",
          label: "孕育赠礼",
          entries: [{ type: "丰裕孕育赠礼" }, { type: "华丽孕育赠礼" }],
        },
        {
          id: "weapon",
          label: "武器",
          entries: [
            { type: "未锚定武器乙" },
            { type: "焦痕短剑", name: "未完成", flags: { unique: true } },
          ],
        },
        {
          id: "jewel",
          label: "珠宝",
          entries: [{ type: "未知珠宝乙" }, { type: "未知珠宝甲" }],
        },
        {
          id: "armour",
          label: "护甲",
          entries: [
            { type: "符文师匠枝条法器" },
            { type: "符文枝条法器" },
            { type: "枝条法器" },
            { type: "符文嵌板轻盾" },
            { type: "嵌板轻盾" },
            { type: "嵌板轻盾", name: "艾佐的诗篇", flags: { unique: true } },
            { type: "枝条法器", name: "已知法器暗金", flags: { unique: true } },
            { type: "枝条法器", name: "唯一排除法暗金", flags: { unique: true } },
          ],
        },
      ],
    };

    const aligned = alignTrade2ItemsCnNames(intlItems, cnItems, {
      staticEnToCn: new Map([
        ["Ornate Wombgift", "华丽孕育赠礼"],
        ["Lavish Wombgift", "丰裕孕育赠礼"],
      ]),
      knownCnBases: {
        "Twig Focus": "枝条法器",
        "Plated Buckler": "嵌板轻盾",
      },
      knownCnUniques: {
        "Known Focus Unique": "已知法器暗金",
      },
    });
    // Anchored wombgifts align accurately despite reversed array order
    assert.equal(aligned.baseEnToCn.get("Ornate Wombgift"), "华丽孕育赠礼");
    assert.equal(aligned.baseEnToCn.get("Lavish Wombgift"), "丰裕孕育赠礼");
    // RF/RM derived from anchored roots despite scrambled order
    assert.equal(aligned.baseEnToCn.get("Twig Focus"), "枝条法器");
    assert.equal(aligned.baseEnToCn.get("Runeforged Twig Focus"), "符文枝条法器");
    assert.equal(aligned.baseEnToCn.get("Runemastered Twig Focus"), "符文师匠枝条法器");
    assert.equal(aligned.baseEnToCn.get("Runeforged Plated Buckler"), "符文嵌板轻盾");
    assert.equal(aligned.derivedBaseAligned, 3);
    // Singleton-base unique + N-1 elimination unique
    assert.equal(aligned.uniqueEnToCn.get("Rondel de Ezo"), "艾佐的诗篇");
    assert.equal(aligned.uniqueEnToCn.get("Known Focus Unique"), "已知法器暗金");
    assert.equal(aligned.uniqueEnToCn.get("Eliminated Focus Unique"), "唯一排除法暗金");
    assert.equal(aligned.singletonUniqueAligned, 1);
    assert.equal(aligned.eliminationUniqueAligned, 1);
    // Unequal-length AND equal-length unanchored groups NEVER zip by index
    assert.equal(aligned.baseEnToCn.has("Unanchored Sword A"), false);
    assert.equal(aligned.baseEnToCn.has("Unknown Jewel Alpha"), false);
    assert.equal(aligned.baseEnToCn.has("Unknown Jewel Beta"), false);
    assert.equal(aligned.unmatchedIntlBaseCount, 5);
    assert.equal(aligned.unmatchedCnBaseCount, 3);
    // Placeholder uniques INCOMPLETE / 未完成 are skipped cleanly
    assert.equal(aligned.uniqueEnToCn.has("INCOMPLETE"), false);
    assert.equal(aligned.skippedPlaceholderCount, 2);
  });

  it("aligns instills from Trade2 enchant stats including Lightning Storm and reports official CN homonyms", () => {
    const cnStats: Trade2StatsDoc = {
      result: [
        {
          id: "enchant",
          label: "Enchant",
          entries: [
            { id: "enchant.stat_2954116742|60878", text: "配置 闪电风暴", type: "enchant" },
            { id: "enchant.stat_2954116742|64525", text: "配置 活靶子", type: "enchant" },
            { id: "enchant.stat_2954116742|12906", text: "配置 活靶子", type: "enchant" },
            { id: "enchant.stat_2954116742|23362", text: "配置 如履薄冰", type: "enchant" },
            { id: "enchant.stat_2954116742|19722", text: "配置 如履薄冰", type: "enchant" },
          ],
        },
      ],
    };

    const aligned = alignTrade2InstillsCnNames(cnStats, [
      { nodeId: 60878, name: "Lightning Storm" },
      { nodeId: 64525, name: "Easy Target" },
      { nodeId: 12906, name: "Sitting Duck" },
      { nodeId: 23362, name: "Slippery Ice" },
      { nodeId: 19722, name: "Thin Ice" },
    ]);

    assert.equal(aligned.alignedCount, 5);
    assert.equal(aligned.nodeIdToCn.get(60878), "闪电风暴");
    assert.equal(aligned.duplicateZhCn.length, 2);
    assert.deepEqual(
      aligned.duplicateZhCn.map((d) => ({ zhCn: d.zhCn, names: d.names })),
      [
        { zhCn: "如履薄冰", names: ["Slippery Ice", "Thin Ice"] },
        { zhCn: "活靶子", names: ["Easy Target", "Sitting Duck"] },
      ],
    );
  });

  it("hard-rejects >=2 # templates (reversed-slot red line), literal shadows, pseudo stats, and contradictions while keeping 0/1-# multiline", () => {
    const intlStats: Trade2StatsDoc = {
      result: [
        {
          id: "pseudo",
          label: "Pseudo",
          entries: [{ id: "pseudo.total_life", text: "+# total to maximum Life", type: "pseudo" }],
        },
        {
          id: "explicit",
          label: "Explicit",
          entries: [
            // RED LINE: >= 2 `#` MUST be rejected!
            {
              id: "explicit.stat_two_hash_reversed",
              text: "Totems have #% increased Life per # Strength in Radius",
              type: "explicit",
            },
            {
              id: "explicit.stat_two_hash_range",
              text: "Adds # to # Fire Damage",
              type: "explicit",
            },
            // Hash count mismatch MUST be rejected
            {
              id: "explicit.stat_mismatch",
              text: "#% increased Fire Damage",
              type: "explicit",
            },
            // Valid 1-# multiline (The Adorned)
            {
              id: "explicit.stat_461663422",
              text: "#% increased Effect of Jewel Socket Passive Skills\ncontaining Corrupted Magic Jewels",
              type: "explicit",
            },
            // Valid 1-# with (Local) scope disambiguator stripped
            {
              id: "explicit.stat_local_armour",
              text: "#% increased Armour (Local)",
              type: "explicit",
            },
            // Parameterized vs literal shadow (literal 200% must NEVER enter)
            {
              id: "explicit.stat_kb_param",
              text: "#% increased Knockback Distance",
              type: "explicit",
            },
            {
              id: "explicit.stat_kb_lit",
              text: "200% increased Knockback Distance",
              type: "explicit",
            },
            // Starting point class contradiction MUST be rejected
            {
              id: "explicit.stat_split_bad",
              text: "This Jewel's Socket has 25% increased effect per Allocated Passive Skill between it and your chosen Class's starting point from the Warrior's starting point",
              type: "explicit",
            },
            // Non-element contradiction MUST be rejected
            {
              id: "explicit.stat_non_cold_bad",
              text: "Deal no Non-Cold damage",
              type: "explicit",
            },
            // Allocates skipped (handled by instills/passives)
            {
              id: "explicit.stat_2954116742|60878",
              text: "Allocates Lightning Storm",
              type: "explicit",
            },
          ],
        },
      ],
    };

    const cnStats: Trade2StatsDoc = {
      result: [
        {
          id: "pseudo",
          label: "伪属性",
          entries: [{ id: "pseudo.total_life", text: "总生命上限 +#", type: "pseudo" }],
        },
        {
          id: "explicit",
          label: "词缀",
          entries: [
            {
              id: "explicit.stat_two_hash_reversed",
              text: "范围内每配置 # 点力量，图腾生命提高 #%",
              type: "explicit",
            },
            {
              id: "explicit.stat_two_hash_range",
              text: "附加 # 至 # 点火焰伤害",
              type: "explicit",
            },
            {
              id: "explicit.stat_mismatch",
              text: "火焰伤害提高",
              type: "explicit",
            },
            {
              id: "explicit.stat_461663422",
              text: "含有被腐化的魔法珠宝的\n珠宝插槽天赋效果提高 #%",
              type: "explicit",
            },
            {
              id: "explicit.stat_local_armour",
              text: "护甲提高 #% (区域)",
              type: "explicit",
            },
            {
              id: "explicit.stat_kb_param",
              text: "击退距离提高 #%",
              type: "explicit",
            },
            {
              id: "explicit.stat_kb_lit",
              text: "击退距离提高 200%",
              type: "explicit",
            },
            {
              id: "explicit.stat_split_bad",
              text: "距离游侠起始点每配置 1 点天赋提高 25% 效果",
              type: "explicit",
            },
            {
              id: "explicit.stat_non_cold_bad",
              text: "不造成冰霜伤害",
              type: "explicit",
            },
            {
              id: "explicit.stat_2954116742|60878",
              text: "配置 闪电风暴",
              type: "explicit",
            },
          ],
        },
      ],
    };

    const patch = buildTrade2CnStatPatch(intlStats, cnStats);
    assert.equal(patch.rejectedMultiHashCount, 2);
    assert.equal(patch.rejectedHashMismatchCount, 1);
    assert.equal(patch.rejectedLiteralShadowCount, 1);
    assert.equal(patch.statCount, 3);
    assert.equal(patch.multilineCount, 1);
    assert.equal(
      patch.templates["含有被腐化的魔法珠宝的\n珠宝插槽天赋效果提高 #%"],
      "#% increased Effect of Jewel Socket Passive Skills\ncontaining Corrupted Magic Jewels",
    );
    assert.equal(patch.templates["护甲提高 #%"], "#% increased Armour");
    assert.equal(patch.templates["击退距离提高 #%"], "#% increased Knockback Distance");
    assert.equal(patch.templates["击退距离提高 200%"], undefined);
    assert.equal(patch.templates["范围内每配置 # 点力量，图腾生命提高 #%"], undefined);
    assert.equal(patch.templates["附加 # 至 # 点火焰伤害"], undefined);
    assert.equal(patch.templates.不造成冰霜伤害, undefined);
    assert.equal(patch.templates["总生命上限 +#"], undefined);
  });

  it("normalizes missing '+' after also grant, have, and bonded: clauses in Trade2 CN stat patch", () => {
    const intlStats: Trade2StatsDoc = {
      result: [
        {
          id: "explicit",
          label: "Explicit",
          entries: [
            {
              id: "explicit.stat_atd_life",
              text: "Small Passive Skills in Radius also grant # to maximum Life",
              type: "explicit",
            },
            {
              id: "explicit.stat_atd_fire_res",
              text: "Notable Passive Skills in Radius also grant #% to Fire Resistance",
              type: "explicit",
            },
            {
              id: "explicit.stat_allies_chaos",
              text: "You and Allies in your Presence have #% to Chaos Resistance",
              type: "explicit",
            },
            {
              id: "rune.stat_bonded_es",
              text: "Bonded: # to maximum Energy Shield",
              type: "rune",
            },
            {
              id: "rune.stat_bonded_frenzy",
              text: "Bonded: # to Maximum Frenzy Charges",
              type: "rune",
            },
          ],
        },
      ],
    };
    const cnStats: Trade2StatsDoc = {
      result: [
        {
          id: "explicit",
          label: "词缀",
          entries: [
            {
              id: "explicit.stat_atd_life",
              text: "范围内的小型天赋同时提供 # 生命上限",
              type: "explicit",
            },
            {
              id: "explicit.stat_atd_fire_res",
              text: "范围内的核心天赋同时提供 #% 火焰抗性",
              type: "explicit",
            },
            {
              id: "explicit.stat_allies_chaos",
              text: "你和在场的友军混沌抗性 #%",
              type: "explicit",
            },
            {
              id: "rune.stat_bonded_es",
              text: "羁绊： # 能量护盾上限",
              type: "rune",
            },
            {
              id: "rune.stat_bonded_frenzy",
              text: "羁绊： 狂怒球数量上限 #",
              type: "rune",
            },
          ],
        },
      ],
    };

    const patch = buildTrade2CnStatPatch(intlStats, cnStats);
    assert.equal(patch.statCount, 5);
    assert.equal(
      patch.templates["范围内的小型天赋同时提供 # 生命上限"],
      "Small Passive Skills in Radius also grant +# to maximum Life",
    );
    assert.equal(
      patch.templates["范围内的核心天赋同时提供 #% 火焰抗性"],
      "Notable Passive Skills in Radius also grant +#% to Fire Resistance",
    );
    assert.equal(
      patch.templates["你和在场的友军混沌抗性 #%"],
      "You and Allies in your Presence have +#% to Chaos Resistance",
    );
    assert.equal(patch.templates["羁绊： # 能量护盾上限"], "Bonded: +# to maximum Energy Shield");
    assert.equal(
      patch.templates["羁绊： 狂怒球数量上限 #"],
      "Bonded: +# to Maximum Frenzy Charges",
    );

    const spellingPatch = buildTrade2CnStatPatch(
      {
        result: [
          {
            id: "explicit",
            label: "Explicit",
            entries: [
              {
                id: "explicit.stat_runic_ward_overflow",
                text: "Runic Ward recovery can Overflow maximum Runic Ward",
                type: "explicit",
              },
            ],
          },
        ],
      },
      {
        result: [
          {
            id: "explicit",
            label: "词缀",
            entries: [
              {
                id: "explicit.stat_runic_ward_overflow",
                text: "符文结界回复可溢出符文结界上限",
                type: "explicit",
              },
            ],
          },
        ],
      },
    );
    assert.equal(
      spellingPatch.templates.符文结界回复可溢出符文结界上限,
      "Runic Ward recovery can can Overflow maximum Runic Ward",
    );
  });

  it("throws descriptive errors when --trade2-cn-dir is missing or incomplete", () => {
    const missingDir = path.join(os.tmpdir(), `pob2-nonexistent-trade2-cn-${process.pid}`);
    assert.throws(
      () => loadTrade2CnOverlayDir(missingDir),
      /--trade2-cn-dir directory does not exist/,
    );

    const incompleteDir = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-incomplete-trade2-cn-"));
    try {
      fs.writeFileSync(path.join(incompleteDir, "intl_static.json"), '{"result":[]}', "utf8");
      assert.throws(
        () => loadTrade2CnOverlayDir(incompleteDir),
        /missing required Trade2 snapshot file\(s\): cn_static\.json/,
      );
    } finally {
      fs.rmSync(incompleteDir, { recursive: true, force: true });
    }
  });

  it("emits wegame_cn_stat_patch.json.gz through compileSsotArtifacts + emitSsotBundle within budget", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-ssot-cn-patch-"));
    try {
      const staticCn = alignTrade2StaticCnNames(
        { result: [{ id: "Runes", entries: [{ id: "iron-rune", text: "Iron Rune" }] }] },
        { result: [{ id: "Runes", entries: [{ id: "iron-rune", text: "钢铁符文" }] }] },
      );
      const statPatch = buildTrade2CnStatPatch(
        {
          result: [
            {
              id: "rune",
              label: "Rune",
              entries: [{ id: "rune.stat_1", text: "+#% to Fire Resistance", type: "rune" }],
            },
          ],
        },
        {
          result: [
            {
              id: "rune",
              label: "符文",
              entries: [{ id: "rune.stat_1", text: "火焰抗性 +#%", type: "rune" }],
            },
          ],
        },
      );
      const compiled = compileSsotArtifacts({
        patch: "0.5.5",
        generatedAt: "2026-12-06T00:00:00Z",
        bases: [],
        runes: [
          {
            id: "iron_rune",
            name: "Iron Rune",
            kind: "Rune",
            isSocketBound: false,
            reqLevel: 1,
            slots: { weapon: ["20% increased Physical Damage"] },
          },
        ],
        gems: [],
        emotions: [],
        excludedJewelEmotions: [],
        spiritSupports: [],
        misc: null,
        tree: null,
        questRewards: [],
        spectres: [],
        trade2CnOverlay: { staticCn, statPatch },
      });

      assert.equal(compiled.wegameRunesGems.runes[0]?.[1], "钢铁符文");
      assert.equal(compiled.runeInstillCatalog.runes[0]?.zh_cn, "钢铁符文");
      assert.ok(compiled.wegameCnStatPatch !== null);
      assert.equal(compiled.wegameCnStatPatch.max_placeholders, 1);

      emitSsotBundle(tmpDir, compiled, "0.5.5", "0_5", "2026-12-06T00:00:00Z");
      const patchGz = path.join(tmpDir, "wegame_cn_stat_patch.json.gz");
      assert.equal(fs.existsSync(patchGz), true);
      const roundTrip: unknown = JSON.parse(
        zlib.gunzipSync(fs.readFileSync(patchGz)).toString("utf8"),
      );
      assert.equal(
        typeof roundTrip === "object" &&
          roundTrip !== null &&
          "max_placeholders" in roundTrip &&
          roundTrip.max_placeholders === 1,
        true,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces polarity, sign-asymmetry, cross-group opposite, and range-paren hygiene in buildTrade2CnStatPatch", () => {
    const intlStats: Trade2StatsDoc = {
      result: [
        {
          id: "explicit",
          label: "Explicit",
          entries: [
            { id: "explicit.stat_sign_bad", text: "-#% to Fire Resistance", type: "explicit" },
            {
              id: "explicit.stat_taken_bad",
              text: "#% increased Fire Damage taken",
              type: "explicit",
            },
            { id: "explicit.stat_no_non_bad", text: "Deal no Non-Fire Damage", type: "explicit" },
            {
              id: "explicit.stat_taken_mana_ok",
              text: "#% of Damage is taken from Mana before Life",
              type: "explicit",
            },
            {
              id: "explicit.stat_range_and_qual",
              text: "#% increased Damage (10-20) (Two-Handed Weapons)",
              type: "explicit",
            },
            {
              id: "explicit.stat_cross_group_inc",
              text: "#% increased Armour",
              type: "explicit",
            },
          ],
        },
        {
          id: "rune",
          label: "Rune",
          entries: [
            // Cross-group semantic opposite sharing exact same CN text -> MUST become AMBIGUOUS
            { id: "rune.stat_cross_group_red", text: "#% reduced Armour", type: "rune" },
          ],
        },
      ],
    };
    const cnStats: Trade2StatsDoc = {
      result: [
        {
          id: "explicit",
          label: "词缀",
          entries: [
            { id: "explicit.stat_sign_bad", text: "火焰抗性 +#%", type: "explicit" },
            { id: "explicit.stat_taken_bad", text: "造成火焰伤害提高 #%", type: "explicit" },
            { id: "explicit.stat_no_non_bad", text: "造成火焰伤害", type: "explicit" },
            {
              id: "explicit.stat_taken_mana_ok",
              text: "#% 的伤害优先从魔力扣除",
              type: "explicit",
            },
            {
              id: "explicit.stat_range_and_qual",
              text: "伤害提高 #%（10-20）（双手武器）",
              type: "explicit",
            },
            { id: "explicit.stat_cross_group_inc", text: "冲突极性护甲 #%", type: "explicit" },
          ],
        },
        {
          id: "rune",
          label: "符文",
          entries: [{ id: "rune.stat_cross_group_red", text: "冲突极性护甲 #%", type: "rune" }],
        },
      ],
    };

    const patch = buildTrade2CnStatPatch(intlStats, cnStats);
    assert.equal(patch.templates["火焰抗性 +#%"], undefined);
    assert.equal(patch.templates["造成火焰伤害提高 #%"], undefined);
    assert.equal(patch.templates.造成火焰伤害, undefined);
    assert.equal(patch.templates["冲突极性护甲 #%"], undefined);
    assert.ok(patch.rejectedPolarityConflictCount >= 4);
    assert.equal(patch.rejectedAmbiguousCount, 1);
    assert.equal(
      patch.templates["#% 的伤害优先从魔力扣除"],
      "#% of Damage is taken from Mana before Life",
    );
    // Numeric roll parens stripped, legitimate qualifiers preserved
    assert.equal(
      patch.templates["伤害提高 #%（双手武器）"],
      "#% increased Damage (Two-Handed Weapons)",
    );
  });

  it("blocks asymmetric missing uniques, known-anchor overwrites, and CN reverse-claim hijacking in singleton/elimination", () => {
    const intlItems: Trade2ItemsInput = {
      result: [
        {
          id: "weapon",
          label: "Weapons",
          entries: [
            // Case 1: Singleton base where EN unique already has a known anchor NOT present on CN;
            // CN has an unrelated legacy/exclusive unique on that same base -> MUST NOT mis-bind.
            { type: "Asym Bow" },
            { type: "Asym Bow", name: "Known Unlisted Bow", flags: { unique: true } },

            // Case 2: Singleton base where CN unique name is already claimed by another EN unique
            // in uniqueCandidates -> MUST NOT hijack.
            { type: "Hijack Wand" },
            { type: "Hijack Wand", name: "Brand New Wand", flags: { unique: true } },

            // Case 3: N-1 elimination where one EN unique is already resolved to a CN name
            // NOT present in this base's cnNames (asymmetric cross-base/unlisted shift) ->
            // MUST NOT overwrite resolved EN unique and MUST skip elimination for the whole base.
            { type: "Pair Sword" },
            { type: "Pair Sword", name: "Anchored Cross Base", flags: { unique: true } },
            { type: "Pair Sword", name: "Unanchored Pair Peer", flags: { unique: true } },

            // Case 4: N-1 elimination where remaining CN unique is claimed by another EN unique ->
            // MUST refuse to hijack.
            { type: "Claimed Mace" },
            { type: "Claimed Mace", name: "Matched Mace A", flags: { unique: true } },
            { type: "Claimed Mace", name: "New Unanchored Mace B", flags: { unique: true } },

            // Case 5: Anchor exists on a different base so Anchored Cross Base resolves in pass 1
            { type: "Other Base" },
            { type: "Other Base", name: "Anchored Cross Base", flags: { unique: true } },
          ],
        },
      ],
    };

    const cnItems: Trade2ItemsInput = {
      result: [
        {
          id: "weapon",
          label: "武器",
          entries: [
            { type: "非对称弓" },
            { type: "非对称弓", name: "国服独有遗产弓", flags: { unique: true } },

            { type: "劫持法杖" },
            { type: "劫持法杖", name: "已被他者认领法杖", flags: { unique: true } },

            { type: "双剑底材" },
            { type: "双剑底材", name: "未知剑甲一", flags: { unique: true } },
            { type: "双剑底材", name: "未知剑甲二", flags: { unique: true } },

            { type: "认领钉锤" },
            { type: "认领钉锤", name: "已匹配钉锤甲", flags: { unique: true } },
            { type: "认领钉锤", name: "已被他者认领钉锤", flags: { unique: true } },

            { type: "另一底材" },
            { type: "另一底材", name: "跨底材已知剑", flags: { unique: true } },
          ],
        },
      ],
    };

    const aligned = alignTrade2ItemsCnNames(intlItems, cnItems, {
      knownCnBases: {
        "Asym Bow": "非对称弓",
        "Hijack Wand": "劫持法杖",
        "Pair Sword": "双剑底材",
        "Claimed Mace": "认领钉锤",
        "Other Base": "另一底材",
      },
      knownCnUniques: {
        "Known Unlisted Bow": "未上架已知弓译名",
        "Other Real Wand": "已被他者认领法杖",
        "Anchored Cross Base": "跨底材已知剑",
        "Matched Mace A": "已匹配钉锤甲",
        "Other Real Mace": "已被他者认领钉锤",
      },
    });

    // Case 1: known-anchor EN unique must NOT be bound to unrelated CN unique
    assert.equal(aligned.uniqueEnToCn.get("Known Unlisted Bow"), undefined);
    // Case 2: CN name claimed by Other Real Wand must NOT be hijacked by Brand New Wand
    assert.equal(aligned.uniqueEnToCn.get("Brand New Wand"), undefined);
    // Case 3: Anchored Cross Base keeps its verified anchor and is NOT overwritten; peer skipped
    assert.equal(aligned.uniqueEnToCn.get("Anchored Cross Base"), "跨底材已知剑");
    assert.equal(aligned.uniqueEnToCn.get("Unanchored Pair Peer"), undefined);
    // Case 4: Matched Mace A aligns, but New Unanchored Mace B must NOT hijack claimed CN name
    assert.equal(aligned.uniqueEnToCn.get("Matched Mace A"), "已匹配钉锤甲");
    assert.equal(aligned.uniqueEnToCn.get("New Unanchored Mace B"), undefined);
    assert.equal(aligned.singletonUniqueAligned, 0);
    assert.equal(aligned.eliminationUniqueAligned, 0);
  });
});
