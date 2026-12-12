// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildBasicSecurableQuery,
  GameDataStore,
  localizeTrade2QueryForRealm,
} from "@pob4agents/importers";
import { alignTrade2MetaItems } from "@pob4agents/importers/pure";
import { createWeGameTranslatorFromStore } from "../src/build_import/wegame/fetch.js";
import { pickCurrentSoftcoreLeague } from "../src/trade/meta_store.js";

describe("Trade2 CN 1.0 and WeGame 1.0 dual-source l10n runtime consumers", () => {
  it("selects 瓦尔克拉斯征服者 over permanent/HC CN and TW leagues in pickCurrentSoftcoreLeague", () => {
    const cnLeaguesScrambled = {
      result: [
        { id: "永久", realm: "poe2", text: "永久" },
        { id: "永久（专家）", realm: "poe2", text: "永久（专家）" },
        { id: "瓦尔克拉斯征服者（专家）", realm: "poe2", text: "瓦尔克拉斯征服者（专家）" },
        { id: "瓦尔克拉斯征服者", realm: "poe2", text: "瓦尔克拉斯征服者" },
      ],
    };
    assert.equal(pickCurrentSoftcoreLeague(cnLeaguesScrambled), "瓦尔克拉斯征服者");

    const twLeaguesScrambled = {
      result: [
        { id: "標準模式", realm: "poe2", text: "標準模式" },
        { id: "專家模式 瓦爾克拉斯征服者", realm: "poe2", text: "專家模式 瓦爾克拉斯征服者" },
        { id: "瓦爾克拉斯征服者", realm: "poe2", text: "瓦爾克拉斯征服者" },
      ],
    };
    assert.equal(pickCurrentSoftcoreLeague(twLeaguesScrambled), "瓦爾克拉斯征服者");

    // Permanent-only list falls back cleanly to first entry without crashing
    assert.equal(
      pickCurrentSoftcoreLeague({
        result: [{ id: "永久", realm: "poe2", text: "永久" }],
      }),
      "永久",
    );
  });

  it("localizes real 1.0 Forgemarks, Verisium, Wombgifts, and CN bases bidirectionally while keeping securable lock and TW purity", async () => {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      ["Crimson Iron", "赤红之铁"],
      ["Verisium", "维金"],
      ["Ornate Wombgift", "华丽孕育赠礼"],
      ["Alloy Crossbow", "合金战弩"],
      ["Bladed Trap", "利刃陷阱"],
    ];

    for (const [en, cn] of pairs) {
      const toCn = await localizeTrade2QueryForRealm(buildBasicSecurableQuery({ type: en }), {
        realm: "cn",
        offline: true,
      });
      assert.equal(toCn.query.query.type, cn, `Expected CN localization for ${en}`);
      assert.equal(toCn.query.query.status.option, "securable");
      assert.deepEqual(toCn.warnings, []);

      const toIntl = await localizeTrade2QueryForRealm(buildBasicSecurableQuery({ type: cn }), {
        realm: "intl",
        offline: true,
      });
      assert.equal(toIntl.query.query.type, en, `Expected INTL reverse localization for ${cn}`);
      assert.equal(toIntl.query.query.status.option, "securable");
      assert.deepEqual(toIntl.warnings, []);
    }

    // TW stays strictly unpolluted by CN-only disambiguation overlay
    const twAlloy = await localizeTrade2QueryForRealm(
      buildBasicSecurableQuery({ type: "Alloy Crossbow" }),
      { realm: "tw", offline: true },
    );
    assert.equal(twAlloy.query.query.type, "Alloy Crossbow");
    assert.equal(twAlloy.needsLiveMeta, true);
  });

  it("prevents duplicate-name unique rows like Grand Spectrum from corrupting base mappings in alignTrade2MetaItems", () => {
    const intlItems = {
      result: [
        {
          id: "jewel",
          entries: [
            { type: "Ruby", name: "Grand Spectrum", flags: { unique: true } },
            { type: "Emerald", name: "Grand Spectrum", flags: { unique: true } },
            { type: "Sapphire", name: "Grand Spectrum", flags: { unique: true } },
            { type: "Diamond", name: "From Nothing", flags: { unique: true } },
          ],
        },
      ],
    };
    const cnItems = {
      result: [
        {
          id: "jewel",
          entries: [
            { type: "蓝玉", name: "聚光之石", flags: { unique: true } },
            { type: "红玉", name: "聚光之石", flags: { unique: true } },
            { type: "翡翠", name: "聚光之石", flags: { unique: true } },
            { type: "宝钻", name: "无根之源", flags: { unique: true } },
          ],
        },
      ],
    };

    const aligned = alignTrade2MetaItems(intlItems, cnItems);
    assert.equal(aligned.uniqueEnToLocal.get("Grand Spectrum"), "聚光之石");
    assert.equal(aligned.uniqueEnToLocal.get("From Nothing"), "无根之源");
    assert.equal(aligned.baseEnToLocal.get("Diamond"), "宝钻");
    // Reordered Grand Spectrum rows must NEVER bind Ruby -> 蓝玉 or Emerald -> 红玉
    assert.equal(aligned.baseEnToLocal.has("Ruby"), false);
    assert.equal(aligned.baseEnToLocal.has("Emerald"), false);
    assert.equal(aligned.baseEnToLocal.has("Sapphire"), false);
  });

  it("resolves 1.0 Runic Ward, Chakra instills, Wombgift bases, new 1.0 runes/uniques, and 1.0 + legacy stats in WeGameTranslator", () => {
    const store = new GameDataStore();
    const patch = store.getWegameCnStatPatch();
    assert.ok(patch.cnLeagues.includes("瓦尔克拉斯征服者"));
    assert.equal(patch.staticEnToCn["Crimson Iron"], "赤红之铁");
    assert.equal(patch.staticEnToCn.Verisium, "维金");
    assert.equal(patch.staticEnToCn["Ornate Wombgift"], "华丽孕育赠礼");

    const tr = createWeGameTranslatorFromStore(store, undefined, {});

    // 1.0 Runic Ward stats
    assert.equal(tr.translateStatLine("120 符文结界上限").translated, "+120 to maximum Runic Ward");
    assert.equal(tr.translateStatLine("符文结界提高 45%").translated, "45% increased Runic Ward");
    assert.equal(
      tr.translateStatLine("符文结界回复可溢出符文结界上限").translated,
      "Runic Ward recovery can can Overflow maximum Runic Ward",
    );

    // 1.0 Chakra instills
    assert.equal(tr.translateStatLine("配置 韵律脉轮").translated, "Allocates Chakra of Rhythm");
    assert.equal(tr.translateStatLine("配置 灵视脉轮").translated, "Allocates Chakra of Sight");

    // 1.0 CN equippable bases & 1.0 new runes/soul cores & 1.0 uniques
    assert.equal(tr.translateItemName("合金战弩", false).translated, "Alloy Crossbow");
    assert.equal(tr.translateItemName("利刃陷阱", false).translated, "Bladed Trap");
    assert.equal(tr.translateRune("利刃之远古符文").translated, "Ancient Rune of Blades");
    assert.equal(tr.translateRune("阿兹里的活力灵核").translated, "Atziri's Soul Core of Vitality");
    assert.equal(tr.translateItemName("净罪誓约", true).translated, "Pledge of Absolution");
    assert.equal(tr.translateItemName("刺骨狂风", true).translated, "The Biting Gale");

    // 1.0 revised stat templates AND preserved 0.5.5 legacy phrasing both resolve cleanly
    assert.equal(
      tr.translateStatLine("中毒持续时间延长 25%").translated,
      "25% increased Poison Duration",
    );
    assert.equal(
      tr.translateStatLine("中毒持续时间提高 25%").translated,
      "25% increased Poison Duration",
    );
    assert.equal(
      tr.translateStatLine("低血时全局闪避值提高 40%").translated,
      "40% increased Global Evasion Rating when on Low Life",
    );

    // Existing BUILTIN_PATTERNS & zh-rTW priority remain intact
    assert.equal(tr.translateStatLine("生命上限 +88").translated, "+88 to maximum Life");
    assert.equal(tr.translateItemName("阿茲里的蔑視", true).translated, "Atziri's Disdain");
    assert.equal(tr.translateItemName("阿兹里的蔑视", true).translated, "Atziri's Contempt");
  });
});
