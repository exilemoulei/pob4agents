// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import zlib from "node:zlib";
import {
  applyCnTrade2L10nRefresh,
  fetchJson,
  fetchLiveCnDualSourceSnapshots,
  loadRawDualSourceTrade2Dir,
  runRefreshCnTrade2Cli,
} from "../src/index.js";

function seedBaselineAssets(dataDir: string, assetsDir: string): void {
  const writeGz = (name: string, obj: unknown): void => {
    fs.writeFileSync(path.join(dataDir, name), zlib.gzipSync(Buffer.from(JSON.stringify(obj))));
  };
  writeGz("poe2_craft_l10n.json.gz", {
    version: "1.0.0",
    source: "test",
    base_to_slug: {
      "Ornate Wombgift": "Ornate_Wombgift",
      "Alloy Crossbow": "Alloy_Crossbow",
      "Gold Circlet": "Gold_Circlet",
      "Pronged Spear": "Pronged_Spear",
    },
    zh_to_base: {
      合金十字弓: "Alloy Crossbow",
      合金战弩: "Alloy Crossbow",
      烁金头冠: "Gold Circlet",
      叉尖战矛: "Pronged Spear",
    },
    zh_stat_templates: {},
  });
  writeGz("rune_instill_catalog.json.gz", {
    version: "1.0.0",
    source: "test",
    runes: [
      {
        name: "Ancient Rune of Blades",
        zh_cn: "",
        zh_tw: "",
        kind: "Rune",
        is_socket_bound: false,
        req_level: 1,
        slots: {},
      },
    ],
    emotions: [],
    excluded_jewel_emotions: [],
    instills: [
      {
        node_id: 28963,
        name: "Chakra of Rhythm",
        zh_cn: "",
        recipe: ["A", "B", "C"],
        stats: [],
      },
    ],
    gold_respec_prices: [],
    spirit_supports: [],
  });
  writeGz("wegame_runes_gems.json.gz", {
    version: "1.0.0",
    source: "test",
    bases: ["Alloy Crossbow", "Ornate Wombgift"],
    runes: [["Ancient Rune of Blades", "", ""]],
    gems: [],
  });
  writeGz("wegame_cn_stat_patch.json.gz", {
    schema_version: 1,
    patch: "1.0.0",
    source: "test",
    max_placeholders: 1,
    stat_count: 1,
    multiline_count: 0,
    rejected_multi_hash_count: 0,
    templates: { "旧版词缀提高 #%": "#% increased Legacy Stat" },
    zh_to_unique: { 阿兹里的蔑视: "Atziri's Contempt" },
  });
  fs.writeFileSync(
    path.join(assetsDir, "manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      game: "poe2",
      counts: { lua: 0, data: 0, total: 0 },
      files: [],
    }),
    "utf8",
  );
}

function buildDualSourceFixtures(): ReadonlyMap<string, unknown> {
  return new Map<string, unknown>([
    ["intl_leagues", { result: [{ id: "Conquerors of Wraeclast", realm: "poe2" }] }],
    [
      "cn_leagues",
      {
        result: [
          { id: "瓦尔克拉斯征服者", realm: "poe2" },
          { id: "永久", realm: "poe2" },
        ],
      },
    ],
    [
      "intl_static",
      {
        result: [
          {
            id: "Forgemarks",
            entries: [
              { id: "crimson-iron", text: "Crimson Iron" },
              { id: "verisium", text: "Verisium" },
              { id: "ornate-wombgift", text: "Ornate Wombgift" },
              { id: "ancient-rune-of-blades", text: "Ancient Rune of Blades" },
            ],
          },
        ],
      },
    ],
    [
      "cn_static",
      {
        result: [
          {
            id: "Forgemarks",
            entries: [
              { id: "crimson-iron", text: "赤红之铁" },
              { id: "verisium", text: "维金" },
              { id: "ornate-wombgift", text: "华丽孕育赠礼" },
              { id: "ancient-rune-of-blades", text: "利刃之远古符文" },
            ],
          },
        ],
      },
    ],
    [
      "intl_items",
      {
        result: [
          { id: "wombgift", label: "Wombgifts", entries: [{ type: "Ornate Wombgift" }] },
          {
            id: "armour",
            label: "Armour",
            entries: [
              { type: "Gold Circlet" },
              { type: "Gold Circlet", name: "Atziri's Disdain", flags: { unique: true } },
            ],
          },
          {
            id: "weapon",
            label: "Weapons",
            entries: [
              { type: "Alloy Crossbow" },
              { type: "Alloy Crossbow", name: "Test Singleton Unique", flags: { unique: true } },
              { type: "Pronged Spear" },
              { type: "Pronged Spear", name: "Atziri's Contempt", flags: { unique: true } },
            ],
          },
        ],
      },
    ],
    [
      "cn_items",
      {
        result: [
          { id: "wombgift", label: "孕育赠礼", entries: [{ type: "华丽孕育赠礼" }] },
          {
            id: "armour",
            label: "护甲",
            entries: [
              { type: "烁金头冠" },
              { type: "烁金头冠", name: "阿兹里的蔑视", flags: { unique: true } },
            ],
          },
          {
            id: "weapon",
            label: "武器",
            entries: [
              { type: "合金战弩" },
              { type: "合金战弩", name: "测试唯一暗金", flags: { unique: true } },
              { type: "叉尖战矛" },
              { type: "叉尖战矛", name: "阿兹里的蔑视", flags: { unique: true } },
            ],
          },
        ],
      },
    ],
    [
      "intl_stats",
      {
        result: [
          {
            id: "explicit",
            label: "Explicit",
            entries: [
              {
                id: "explicit.stat_774059442",
                text: "# to maximum Runic Ward",
                type: "explicit",
              },
              {
                id: "explicit.stat_2954116742|28963",
                text: "Allocates Chakra of Rhythm",
                type: "explicit",
              },
            ],
          },
        ],
      },
    ],
    [
      "cn_stats",
      {
        result: [
          {
            id: "explicit",
            label: "词缀",
            entries: [
              { id: "explicit.stat_774059442", text: "# 符文结界上限", type: "explicit" },
              { id: "explicit.stat_2954116742|28963", text: "配置 韵律脉轮", type: "explicit" },
            ],
          },
        ],
      },
    ],
  ]);
}

function seedCnRefreshSandbox(tmpRoot: string): {
  readonly dataDir: string;
  readonly rawDir: string;
  readonly fixtures: ReadonlyMap<string, unknown>;
} {
  const assetsDir = path.join(tmpRoot, "assets");
  const dataDir = path.join(assetsDir, "data");
  const rawDir = path.join(tmpRoot, "raw");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(rawDir, { recursive: true });
  seedBaselineAssets(dataDir, assetsDir);
  return { dataDir, rawDir, fixtures: buildDualSourceFixtures() };
}

describe("CN Trade2 1.0 dual-source refresh pipeline", () => {
  it("runs deterministic offline CN 1.0 dual-source refresh with byte-for-byte idempotency and mock live fetch", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-cn-refresh-test-"));
    try {
      const { dataDir, rawDir, fixtures } = seedCnRefreshSandbox(tmpRoot);

      const fetchedDocs = await fetchLiveCnDualSourceSnapshots({
        saveRawDir: rawDir,
        fetcher: async (url) => {
          const realm = url.includes("qq.com") ? "cn" : "intl";
          const ep = url.split("/").pop() ?? "";
          return {
            ok: true,
            status: 200,
            bytes: 10,
            data: fixtures.get(`${realm}_${ep}`),
            error: null,
          };
        },
      });
      assert.deepEqual(
        fetchedDocs.cnLeagues.result.map((l) => l.id),
        ["瓦尔克拉斯征服者", "永久"],
      );

      const loadedDocs = loadRawDualSourceTrade2Dir(rawDir);
      const rep1 = applyCnTrade2L10nRefresh({
        docs: loadedDocs,
        assetsDataDir: dataDir,
        write: true,
      });
      assert.equal(rep1.static.alignedCount, 4);
      assert.equal(rep1.static.prunedCatalogCount, 1);
      assert.equal(rep1.stats.addedTemplatesVsBaseline, 1);
      assert.equal(rep1.stats.preservedLegacyTemplates, 1);
      assert.equal(rep1.instills.addedVsBaseline, 1);
      assert.equal(rep1.runes.addedVsBaseline, 1);
      assert.equal(rep1.budgetBytes, 2_097_152);
      assert.deepEqual(rep1.items.singletonAlignedPairs, [
        { en: "Test Singleton Unique", cn: "测试唯一暗金", base: "Alloy Crossbow" },
      ]);

      const bytesAfter1 = fs.readFileSync(path.join(dataDir, "wegame_cn_stat_patch.json.gz"));
      const exitCode = await runRefreshCnTrade2Cli([
        "--from-dir",
        rawDir,
        "--assets-dir",
        dataDir,
        "--no-meta",
        "--write",
        "--json",
      ]);
      assert.equal(exitCode, 0);
      const bytesAfter2 = fs.readFileSync(path.join(dataDir, "wegame_cn_stat_patch.json.gz"));
      assert.equal(Buffer.compare(bytesAfter1, bytesAfter2), 0);

      const parsedPatch: unknown = JSON.parse(zlib.gunzipSync(bytesAfter2).toString("utf8"));
      assert.ok(typeof parsedPatch === "object" && parsedPatch !== null);
      assert.equal(
        Reflect.get(Reflect.get(parsedPatch, "static_en_to_cn"), "Crimson Iron"),
        "赤红之铁",
      );
      assert.equal(Reflect.get(Reflect.get(parsedPatch, "static_en_to_cn"), "Verisium"), "维金");
      // Rune already stored in rune_instill_catalog + wegame_runes_gems is pruned from static_en_to_cn
      assert.equal(
        Reflect.get(Reflect.get(parsedPatch, "static_en_to_cn"), "Ancient Rune of Blades"),
        undefined,
      );
      assert.equal(
        Reflect.get(Reflect.get(parsedPatch, "base_en_to_cn"), "Alloy Crossbow"),
        "合金战弩",
      );
      assert.equal(
        Reflect.get(Reflect.get(parsedPatch, "templates"), "# 符文结界上限"),
        "# to maximum Runic Ward",
      );
      assert.equal(
        Reflect.get(Reflect.get(parsedPatch, "zh_to_unique"), "测试唯一暗金"),
        "Test Singleton Unique",
      );
      // Colliding CN unique name shared by Atziri's Contempt + Atziri's Disdain must not clobber curated baseline
      assert.equal(
        Reflect.get(Reflect.get(parsedPatch, "zh_to_unique"), "阿兹里的蔑视"),
        "Atziri's Contempt",
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("fails immediately on non-retryable HTTP 4xx, retries 429/503 with backoff spy, and preserves HTTP 200 invalid JSON status", async () => {
    let calls403 = 0;
    const sleep403: number[] = [];
    await assert.rejects(
      fetchLiveCnDualSourceSnapshots({
        retries: 3,
        backoffMs: 100,
        sleep: async (ms) => {
          sleep403.push(ms);
        },
        fetcher: async () => {
          calls403 += 1;
          return { ok: false, status: 403, bytes: 0, data: null, error: "HTTP 403" };
        },
      }),
      /non-retryable HTTP 403/,
    );
    assert.equal(calls403, 1);
    assert.deepEqual(sleep403, []);

    const fixtures = buildDualSourceFixtures();
    const attemptCounts = new Map<string, number>();
    const sleepRetry: number[] = [];
    const recovered = await fetchLiveCnDualSourceSnapshots({
      retries: 2,
      backoffMs: 50,
      sleep: async (ms) => {
        sleepRetry.push(ms);
      },
      fetcher: async (url) => {
        const realm = url.includes("qq.com") ? "cn" : "intl";
        const ep = url.split("/").pop() ?? "";
        const key = `${realm}_${ep}`;
        const n = (attemptCounts.get(key) ?? 0) + 1;
        attemptCounts.set(key, n);
        if (key === "intl_leagues" && n === 1) {
          return { ok: false, status: 429, bytes: 0, data: null, error: "HTTP 429" };
        }
        if (key === "cn_stats" && n === 1) {
          return { ok: false, status: 503, bytes: 0, data: null, error: "HTTP 503" };
        }
        return { ok: true, status: 200, bytes: 10, data: fixtures.get(key), error: null };
      },
    });
    assert.equal(recovered.cnLeagues.result[0]?.id, "瓦尔克拉斯征服者");
    assert.deepEqual(sleepRetry, [50, 50]);

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<html><body>WAF challenge</body></html>");
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    try {
      const addr = server.address();
      assert.ok(addr !== null && typeof addr === "object");
      const res = await fetchJson(`http://127.0.0.1:${addr.port}/api/trade2/data/stats`, 5_000);
      assert.equal(res.ok, false);
      assert.equal(res.status, 200);
      assert.match(res.error ?? "", /HTTP 200 invalid JSON/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("throws BLOCK_FATAL and writes zero files when refreshed bundle exceeds TOTAL_BUNDLE_BUDGET_BYTES", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pob2-cn-budget-test-"));
    try {
      const { dataDir, rawDir, fixtures } = seedCnRefreshSandbox(tmpRoot);
      for (const [k, v] of fixtures) {
        fs.writeFileSync(path.join(rawDir, `${k}.json`), JSON.stringify(v), "utf8");
      }
      const patchPath = path.join(dataDir, "wegame_cn_stat_patch.json.gz");
      const beforeBytes = fs.readFileSync(patchPath);
      const docs = loadRawDualSourceTrade2Dir(rawDir);

      assert.throws(
        () =>
          applyCnTrade2L10nRefresh({
            docs,
            assetsDataDir: dataDir,
            write: true,
            bundleBudgetBytes: 64,
          }),
        /BLOCK_FATAL:.*exceeds 2\.00 MiB SEA budget/,
      );
      assert.equal(Buffer.compare(beforeBytes, fs.readFileSync(patchPath)), 0);

      // Default TOTAL_BUNDLE_BUDGET_BYTES (2.00 MiB) fail-closed check with zero writes on overflow
      const fillerPath = path.join(dataDir, "budget_filler.bin");
      fs.writeFileSync(fillerPath, Buffer.alloc(2_097_152, 0x41));
      try {
        assert.throws(
          () => applyCnTrade2L10nRefresh({ docs, assetsDataDir: dataDir, write: true }),
          /BLOCK_FATAL:.*exceeds 2\.00 MiB SEA budget \(2097152 B\)/,
        );
        assert.equal(Buffer.compare(beforeBytes, fs.readFileSync(patchPath)), 0);
      } finally {
        fs.unlinkSync(fillerPath);
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
