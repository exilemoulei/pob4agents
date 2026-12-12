// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ActiveSkillDetail,
  type ActiveSkillDetailSchema,
  type AllocatedTreeNotableEntry,
  AllocatedTreeNotableEntrySchema,
  BuildAmplifierWarningCodeSchema,
  type BuildSetEntry,
  type BuildSetEntrySchema,
  type BuildSetsSummary,
  BuildSetsSummarySchema,
  CliErrorEnvelopeSchema,
  CraftL10nDocSchema,
  CraftPlanOutputSchema,
  checkJsonDepth,
  createEnvelopeSchema,
  DAEMON_PROTOCOL_VERSION,
  DAEMON_RPC_PARAMS,
  DaemonStatusOutputSchema,
  DataFingerprintSchema,
  DataManifestSchema,
  DepthGuardSchema,
  DiagnoseOutputSchema,
  EngineDiagnosticsSchema,
  ERROR_CATEGORIES,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  exportAllJsonSchemas,
  type JewelRadiusTier,
  JewelRadiusTierSchema,
  LoadOutputSchema,
  MechanicsFactsDocSchema,
  QuestSpectreCatalogSchema,
  RESISTANCE_POLICY,
  type RedTextGateSummary,
  RedTextGateSummarySchema,
  type RedTextModEntry,
  type RedTextModEntrySchema,
  type RedTextNativeConfigHint,
  type RedTextNativeConfigHintSchema,
  ResistanceAuditSchema,
  RuneInstillCatalogSchema,
  RunicWardDiagnosticSchema,
  SCHEMA_REGISTRY,
  SCHEMA_VERSION,
  SchemaDriftReportSchema,
  type SetSwitchAppliedEntry,
  type SetSwitchAppliedEntrySchema,
  SetSwitchOutputSchema,
  type SkillGemlingAltQualityStat,
  type SkillGemlingAltQualityStatSchema,
  type SkillInherentQualityStat,
  type SkillInherentQualityStatSchema,
  StaleBaseWarningSchema,
  StopOutputSchema,
  SummaryOutputSchema,
  TabletInspectOutputSchema,
  TabletPlanInputSchema,
  TabletPlanOutputSchema,
  TabletRegexOutputSchema,
  Trade2AuthContextSchema,
  Trade2QueryBodySchema,
  Trade2StatI18nDocSchema,
  type TreeSpecEntry,
  type TreeSpecEntrySchema,
  TreeTopologyPayloadSchema,
  toJsonSchema,
  type UnsupportedModsAudit,
  UnsupportedModsAuditSchema,
  WaystoneRegexOutputSchema,
  WegameRunesGemsSchema,
  WhatIfOutputSchema,
} from "@pob4agents/schema";
import { z } from "zod";
import type { TreeTopologyPayload } from "../src/tree_topology.js";

type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type SameKeys<A, B> =
  Mutual<keyof A, keyof B> extends true
    ? false extends {
        [K in keyof A & keyof B]-?: Same<NonNullable<A[K]>, NonNullable<B[K]>>;
      }[keyof A & keyof B]
      ? false
      : true
    : false;
type Same<A, B> =
  Mutual<A, B> extends true
    ? [A] extends [readonly (infer EA)[]]
      ? [B] extends [readonly (infer EB)[]]
        ? Same<NonNullable<EA>, NonNullable<EB>>
        : false
      : [A] extends [object]
        ? SameKeys<A, B>
        : true
    : false;

const redTextTypesMatch: readonly true[] = [
  true satisfies Same<RedTextNativeConfigHint, z.infer<typeof RedTextNativeConfigHintSchema>>,
  true satisfies Same<RedTextModEntry, z.infer<typeof RedTextModEntrySchema>>,
  true satisfies Same<RedTextGateSummary, z.infer<typeof RedTextGateSummarySchema>>,
  true satisfies Same<UnsupportedModsAudit, z.infer<typeof UnsupportedModsAuditSchema>>,
  true satisfies Same<AllocatedTreeNotableEntry, z.infer<typeof AllocatedTreeNotableEntrySchema>>,
  true satisfies Same<SkillInherentQualityStat, z.infer<typeof SkillInherentQualityStatSchema>>,
  true satisfies Same<SkillGemlingAltQualityStat, z.infer<typeof SkillGemlingAltQualityStatSchema>>,
  true satisfies Same<ActiveSkillDetail, z.infer<typeof ActiveSkillDetailSchema>>,
  true satisfies Same<BuildSetEntry, z.infer<typeof BuildSetEntrySchema>>,
  true satisfies Same<TreeSpecEntry, z.infer<typeof TreeSpecEntrySchema>>,
  true satisfies Same<BuildSetsSummary, z.infer<typeof BuildSetsSummarySchema>>,
  true satisfies Same<SetSwitchAppliedEntry, z.infer<typeof SetSwitchAppliedEntrySchema>>,
];

const treeTopologyTypesMatch: readonly true[] = [
  true satisfies Same<JewelRadiusTier, z.infer<typeof JewelRadiusTierSchema>>,
  true satisfies Same<TreeTopologyPayload, z.infer<typeof TreeTopologyPayloadSchema>>,
];

describe("@pob4agents/schema", () => {
  it("parses success and error envelopes with discriminated union", () => {
    const PingSchema = createEnvelopeSchema(z.object({ pong: z.literal(true) }));

    const okParsed = PingSchema.parse({
      ok: true,
      data: { pong: true },
      meta: {
        schemaVersion: SCHEMA_VERSION,
        tool: "pob2",
        command: "ping",
        durationMs: 1.5,
      },
    });
    assert.equal(okParsed.ok, true);
    assert.equal(okParsed.data.pong, true);

    const errParsed = PingSchema.parse({
      ok: false,
      error: {
        code: "POE2-INVALID-ARGS",
        category: "InvalidArgs",
        message: "Missing required flag",
        exitCode: 1,
        hint: "Run with --help",
      },
      meta: {
        schemaVersion: SCHEMA_VERSION,
        tool: "pob2",
        command: "ping",
      },
    });
    assert.equal(errParsed.ok, false);
    assert.equal(errParsed.error.code, "POE2-INVALID-ARGS");
  });

  it("includes full CLI contract and Token-Guard error codes and categories", () => {
    const requiredCodes = [
      "POE2-CROSS-GAME-BLOCK",
      "POE2-INVALID-FIELD",
      "POE2-UNKNOWN-BASE",
      "POE2-INPUT-TOO-LARGE",
      "POE2-INVALID-CLIPBOARD",
      "POE2-RUNTIME-DIR-PERMISSION",
      "POE2-BOOTSTRAP-PRECHECK-FAILED",
      "POE2-NO-OP",
      "POE2-NO-BUILD",
      "POE2-CLI-MIGRATION",
      "POE2-RATE-LIMITED",
      "POE2-OFFLINE-BLOCKED",
      "POE2-DRIFT-CIRCUIT-BREAKER",
      "POE2-ZIP-BOMB",
      "POE2-CROSS-GAME-HEADER",
      "POE2-COOKIE-LEAK-BLOCK",
    ];
    const codeSet: ReadonlySet<string> = new Set(ERROR_CODES);
    for (const code of requiredCodes) {
      assert.ok(codeSet.has(code), `missing ${code}`);
    }
    assert.ok(ERROR_CATEGORIES.length >= 20);

    const cliErr = CliErrorEnvelopeSchema.parse({
      ok: false,
      game: "poe2",
      errorKind: "InputTooLarge",
      code: "POE2-INPUT-TOO-LARGE",
      error: "Inline input exceeds 4,096 chars.",
      hint: "Pass --clipboard or @file instead.",
    });
    assert.equal(cliErr.code, "POE2-INPUT-TOO-LARGE");
  });

  it("validates core daemon, summary, resistance audit, diagnose, and stop DTOs", () => {
    const status = DaemonStatusOutputSchema.parse({
      ok: true,
      game: "poe2",
      pid: 4242,
      alive: true,
      winLuaHost: true,
      stateFile: "daemon_poe2.json",
      main: { alive: true, hasLoadedBuild: true },
    });
    assert.equal(status.alive, true);

    const load = LoadOutputSchema.parse({
      ok: true,
      game: "poe2",
      loaded: true,
      target: "main",
      sourceLabel: "sample.xml",
      buildInfo: {
        level: 92,
        classId: 9,
        className: "Mercenary",
        ascendClassName: "Gemling Legionnaire",
        treeVersion: "0_5",
      },
      engineWarnings: [
        {
          issue: "#tree-data-missing",
          code: "missing_tree_version_fallback",
          severity: "warning",
          requestedTreeVersion: "0_3",
          fallbackTreeVersion: "0_5",
          message:
            "TreeData/0_3/tree.lua is missing in this slim PoB2 engine; fell back to tree version '0_5'. Run `pob2 update` to install all passive tree versions.",
        },
      ],
    });
    assert.equal(load.buildInfo.level, 92);
    assert.equal(load.engineWarnings?.[0]?.code, "missing_tree_version_fallback");

    const summary = SummaryOutputSchema.parse({
      ok: true,
      game: "poe2",
      build: load.buildInfo,
      primaryDpsKey: "CombinedDPS",
      primaryDps: 123729.47,
      totalEhp: 10702.3,
      life: 2409,
      spirit: 160,
      offence: { CombinedDPS: 123729.47 },
      defence: { FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 50 },
      warnings: [],
      engineDiagnostics: EngineDiagnosticsSchema.parse({
        ok: true,
        game: "poe2",
        runicWardModel: { active: true, status: "unknown", method: "inconclusive" },
        engineWarnings: [
          {
            issue: "#2146",
            code: "runic_ward_model_unknown",
            severity: "warning",
            status: "unknown",
            message: "Unable to verify PoE2 Runic Ward hit model (#2146).",
          },
        ],
      }),
    });
    assert.equal(summary.life, 2409);
    assert.equal(summary.engineDiagnostics?.runicWardModel?.status, "unknown");
    assert.equal(
      RunicWardDiagnosticSchema.safeParse({
        active: true,
        status: "current",
        method: "probe",
        unexpectedKey: true,
      }).success,
      false,
    );

    const resAudit = ResistanceAuditSchema.parse({
      policy: RESISTANCE_POLICY,
      overcapTargetPct: 15,
      elements: {
        Fire: {
          final: 75,
          total: 95,
          cap: 75,
          overcapBuffer: 20,
          capped: true,
          status: "capped_with_buffer",
        },
        Cold: {
          final: 75,
          total: 92,
          cap: 75,
          overcapBuffer: 17,
          capped: true,
          status: "capped_with_buffer",
        },
        Lightning: {
          final: 75,
          total: 80,
          cap: 75,
          overcapBuffer: 5,
          capped: true,
          status: "capped_low_overcap",
        },
        Chaos: {
          final: 50,
          total: 50,
          cap: 75,
          overcapBuffer: -25,
          capped: true,
          status: "healthy",
        },
      },
      allElementalCapped: true,
      issues: [],
    });
    assert.equal(resAudit.policy, "cap_plus_overcap_buffer_no_equalization");

    assert.throws(() =>
      ResistanceAuditSchema.parse({
        ...resAudit,
        policy: "equalize_tri_res",
      }),
    );

    const diagnose = DiagnoseOutputSchema.parse({
      ok: true,
      game: "poe2",
      summary,
      audit: { resistances: resAudit, dehydration: { flagged: false } },
      findings: [],
    });
    assert.equal(diagnose.audit.resistances.allElementalCapped, true);

    const stop = StopOutputSchema.parse({ ok: true, game: "poe2", stopped: true });
    assert.equal(stop.stopped, true);
  });

  it("hard-locks Trade2 status to securable and validates auth tiers", () => {
    const validQuery = Trade2QueryBodySchema.parse({
      query: {
        status: { option: "securable" },
        type: "Breach Tablet",
        stats: [
          {
            type: "and",
            filters: [{ id: "pseudo.pseudo_number_of_uses_remaining", value: { min: 10 } }],
          },
        ],
      },
    });
    assert.equal(validQuery.query.status.option, "securable");

    for (const forbiddenStatus of ["online", "available", "onlineleague", "any"]) {
      assert.throws(() =>
        Trade2QueryBodySchema.parse({
          query: { status: { option: forbiddenStatus } },
        }),
      );
    }

    const authCtx = Trade2AuthContextSchema.parse({
      realm: "intl",
      authTier: "guest",
      complexityBudget: 45,
      host: "www.pathofexile.com",
      degradedReason: "intl_session_expired",
    });
    assert.equal(authCtx.authTier, "guest");
  });

  it("validates tablet plan/inspect/regex, waystone regex, craft, what-if, and stale-base DTOs", () => {
    const plan = TabletPlanOutputSchema.parse({
      ok: true,
      game: "poe2",
      realm: "intl",
      league: "Standard",
      strategy: "breach",
      budget: "mid",
      waystoneMods: 6,
      unlockedSlots: 3,
      canonicalBase: "Breach Tablet",
      minUsesApplied: 10,
      queryPayload: { query: { status: { option: "securable" } } },
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard",
      fallbackApplied: false,
      driftWarnings: [],
      candidateStats: [],
    });
    assert.equal(plan.minUsesApplied, 10);

    const inspect = TabletInspectOutputSchema.parse({
      ok: true,
      game: "poe2",
      realm: "intl",
      canonicalBase: "Breach Tablet",
      baseType: "Breach Tablet",
      rarity: "Magic",
      uniqueName: null,
      usesRemaining: 10,
      maxUses: 10,
      corrupted: false,
      prefixCount: 1,
      suffixCount: 0,
      openSlots: { openPrefix: 0, openSuffix: 1 },
      verdict: "UPGRADE_CANDIDATE",
      synergyTags: ["breach"],
      weightDisclosure: "R-10: DropChance=1 weights are undisclosed.",
    });
    assert.equal(inspect.verdict, "UPGRADE_CANDIDATE");

    const tRegex = TabletRegexOutputSchema.parse({
      ok: true,
      game: "poe2",
      realm: "cn",
      strategy: "breach",
      regex: '"裂隙"',
      charCount: 4,
      maxChars: 50,
      coveredTargets: ["breach_density"],
      omittedTargets: [],
      truncated: false,
    });
    assert.equal(tRegex.maxChars, 50);

    assert.throws(() =>
      WaystoneRegexOutputSchema.parse({
        ok: true,
        game: "poe2",
        realm: "intl",
        regex: "x".repeat(51),
        charCount: 51,
        maxChars: 50,
        coveredTargets: [],
        omittedTargets: [],
        truncated: false,
      }),
    );

    const stale = StaleBaseWarningSchema.parse({
      kind: "stale-base",
      code: "POE2-STALE-BASE",
      legacyPrefix: "Expert",
      rawBase: "Expert Hexer's Robe",
      canonicalBase: "Hexer's Robe",
      patchRemoved: "0.2.0",
      message: "Legacy 0.1 'Expert' base prefix was removed.",
      remediation: "Re-copy the item from PoE2 0.5.5+.",
    });
    assert.equal(stale.kind, "stale-base");

    const craftPlan = CraftPlanOutputSchema.parse({
      ok: true,
      game: "poe2",
      patch: "0.5.5",
      baseType: "Attuned Wand",
      baseSlug: "Wands",
      ilvl: 82,
      targets: ["T1 Spell Damage"],
      expectedCostEx: 626.0281,
      expectedCostDiv: 1.39,
      p50CostEx: 443.15,
      p80CostEx: 960.02,
      p95CostEx: 1751.49,
      restartRate: 0.9862,
      mdpStatesSolved: 684,
      mdpIterations: 11,
      recommendation: "craft",
      weightConfidence: "verified_community",
      policySteps: [
        {
          stepIndex: 1,
          stage: "magic",
          action: "Orb of Transmutation",
          omens: [],
          goal: "T1 Spell Damage",
          stepCostEx: 0.05,
          hitProbability: 0.12,
          onMiss: "restart",
          weightConfidence: "verified_community",
          notes: "",
        },
      ],
      candidateActions: [],
      warnings: [],
      usedFallbackPrices: true,
      buyPriceEx: null,
      buyVsCraft: null,
      cxSource: "offline_baseline",
    });
    assert.equal(craftPlan.mdpStatesSolved, 684);
    assert.equal(
      CraftPlanOutputSchema.safeParse({ ...craftPlan, weightConfidence: "verified" }).success,
      false,
    );

    const whatIf = WhatIfOutputSchema.parse({
      ok: true,
      game: "poe2",
      target: "main",
      applied: false,
      ops: [{ op: "config", applied: true }],
      delta: {
        primaryDps: { before: 100000, after: 105000, delta: 5000, deltaPct: 5 },
      },
      restoreFallback: null,
    });
    assert.equal(whatIf.applied, false);
  });

  it("validates fingerprint and drift schemas", () => {
    const fp = DataFingerprintSchema.parse({
      target: "trade2_meta/intl_stats",
      schemaHash: "a".repeat(64),
      fieldCount: 42,
      generatedAt: "2026-01-01T00:00:00Z",
    });
    assert.equal(fp.fieldCount, 42);

    const report = SchemaDriftReportSchema.parse({
      baselineFingerprint: "a".repeat(64),
      candidateFingerprint: "b".repeat(64),
      drifted: true,
      changes: [
        {
          path: "result[0].entries[0].id",
          kind: "type_changed",
          expected: "string",
          actual: "number",
        },
      ],
    });
    assert.equal(report.drifted, true);
    assert.equal(report.changes.length, 1);
  });

  it("exports draft-2020-12 JSON Schemas for all registered DTOs", () => {
    const jsonSchema = toJsonSchema(ErrorEnvelopeSchema);
    assert.equal(jsonSchema.type, "object");
    assert.equal(typeof jsonSchema.properties, "object");

    const all = exportAllJsonSchemas();
    assert.equal(Object.keys(all).length, Object.keys(SCHEMA_REGISTRY).length);
    for (const [name, exported] of Object.entries(all)) {
      assert.equal(exported.type, "object", `${name} JSON Schema should have type=object`);
    }
  });

  it("validates expanded tablet amplifier/guard schemas and isomorphic data-asset schemas", () => {
    for (const code of [
      "RANDOM_MODS_BRICK_RISK",
      "CI_MECHANICAL_CONFLICT",
      "EXPEDITION_IMMUNITY_RISK",
      "BOSS_DOUBLE_MOD_COMBO",
      "XP_UNSAFE_AMPLIFIERS",
    ]) {
      assert.equal(BuildAmplifierWarningCodeSchema.parse(code), code);
    }

    const planIn = TabletPlanInputSchema.parse({
      strategy: "breach",
      slots: 4,
    });
    assert.equal(planIn.slots, 4);

    const planOut = TabletPlanOutputSchema.parse({
      ok: true,
      game: "poe2",
      realm: "intl",
      league: "Standard",
      strategy: "breach",
      budget: "mid",
      waystoneMods: 6,
      unlockedSlots: 5,
      canonicalBase: "Breach Tablet",
      minUsesApplied: 10,
      queryPayload: { query: { status: { option: "securable" } } },
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard",
      fallbackApplied: false,
      driftWarnings: [],
      candidateStats: [],
      mapHints: ["The Grand Project applies only to Tower maps."],
    });
    assert.equal(planOut.unlockedSlots, 5);
    assert.equal(planOut.mapHints?.length, 1);

    // DepthGuard rejects >32 levels without stack overflow
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 40; i += 1) {
      deep = { nested: deep };
    }
    assert.equal(checkJsonDepth(deep), false);
    assert.equal(DepthGuardSchema.safeParse(deep).success, false);
    assert.equal(DepthGuardSchema.safeParse({ ok: [1, 2, 3] }).success, true);

    const l10n = CraftL10nDocSchema.parse({
      version: "0.5.5",
      source: "test",
      base_to_slug: { "Warmonger Bow": "Bows" },
      zh_to_base: { 驱灵仪式石板: "Ritual Tablet" },
      zh_stat_templates: {},
    });
    assert.equal(l10n.base_to_slug["Warmonger Bow"], "Bows");

    const catalog = RuneInstillCatalogSchema.parse({
      version: "0.5.5",
      source: "test",
      runes: [
        {
          name: "Abyssal Eye",
          zh_cn: "",
          zh_tw: "",
          kind: "AbyssalEye",
          is_socket_bound: false,
          req_level: 50,
          slots: {
            weapon: {
              kind: "AbyssalEye",
              req_level: 50,
              is_socket_bound: false,
              stats: ["+10% Crit"],
              bonded: [],
            },
          },
        },
      ],
      emotions: [],
      excluded_jewel_emotions: ["Ancient Diluted Liquid Ire"],
      instills: [
        { node_id: 1, name: "Abasement", zh_cn: "", recipe: ["Ire", "Guilt", "Greed"], stats: [] },
      ],
      gold_respec_prices: [15],
      spirit_supports: [
        {
          name: "Clarity I",
          skill_id: "SupportClarityPlayer",
          spirit_cost: 10,
          zh_cn: "",
          downgrade_to: null,
        },
      ],
    });
    assert.equal(catalog.runes[0]?.kind, "AbyssalEye");

    const wegame = WegameRunesGemsSchema.parse({
      version: "0.5.5",
      source: "test",
      bases: ["Warmonger Bow"],
      runes: [["Iron Rune", "铁符文", "铁符文"]],
      gems: [
        [
          "Ice Nova",
          0,
          "Metadata/Items/Gems/SkillGemIceNova",
          "IceNovaPlayer",
          "IceNova",
          0,
          "冰霜新星",
          "冰霜新星",
        ],
      ],
    });
    assert.equal(wegame.gems[0]?.length, 8);

    const i18n = Trade2StatI18nDocSchema.parse({
      schema_version: 1,
      patch: "0.5.5",
      generated_at: "2026-12-01T00:00:00Z",
      leagues: { intl: [{ id: "Standard" }], tw: [{ id: "標準模式" }], cn: [{ id: "永久" }] },
      tablet_bases: {},
      normative_bindings: {},
      stats: {
        "explicit.stat_1": {
          g: "explicit",
          en: ["#+% Gold in Area", "#+% Gold in Map"],
          tw_st: "english_verbatim",
          cn_st: "missing_id",
          better: 1,
          tier: "P0",
        },
      },
      realm_only_stats: { tw: {}, cn: {} },
      summary: {
        intl_unique_ids: 1,
        tw_translated: 0,
        tw_fallback_en: 1,
        cn_translated: 0,
        cn_fallback_en: 1,
      },
    });
    assert.equal(i18n.stats["explicit.stat_1"]?.en.length, 2);

    const qs = QuestSpectreCatalogSchema.parse({
      schema_version: 1,
      patch: "0.5.5",
      tree_version: "0_5",
      generated_at: "2026-12-01T00:00:00Z",
      classes: [{ name: "Ranger", ascendancies: ["Deadeye", "Pathfinder"] }],
      jewel_slots: [100],
      quest_rewards: [],
      spectres: [],
    });
    assert.equal(qs.tree_version, "0_5");

    const manifest = DataManifestSchema.parse({
      schema_version: 1,
      patch: "0.5.5",
      tree_version: "0_5",
      generated_at: "2026-12-01T00:00:00Z",
      total_disk_bytes: 1024,
      budget_bytes: 2_097_152,
      within_budget: true,
      files: {
        "poe2_en_bases.json.gz": {
          sha256: "a".repeat(64),
          disk_bytes: 1024,
          uncompressed_bytes: 4096,
        },
      },
    });
    assert.equal(manifest.within_budget, true);

    assert.equal(
      MechanicsFactsDocSchema.safeParse([
        {
          slug: "bad_card",
          title: "Unsourced",
          category: "combat",
          tags: ["test"],
          poe1_or_stale_trap: "trap",
          poe2_live_rule: "rule",
          formula_expr: "x",
          source_ref: "trust me bro",
          patch_verified: "0.5.5",
        },
      ]).success,
      false,
    );
  });

  it("enforces strict RedText schemas, Same<> type equality, round-trip, and WhatIf hypothetical fields", () => {
    assert.equal(redTextTypesMatch.length, 12);

    const sampleAudit: UnsupportedModsAudit = {
      totalRawCount: 5,
      filteredLowNoiseCount: 2,
      filteredByRule: { qol: 1, comment: 1, zero: 0, duplicate: 0, comboConsumed: 0 },
      lowRelevanceCount: 1,
      coreSuspects: [
        {
          kind: "unparsed_red_text",
          tier: "core_suspect",
          sourceKind: "unique_item",
          slot: "Body Armour",
          sourceName: "Sample Unique",
          weaponSet: null,
          inWeaponSetActive: true,
          line: "Damage is taken from Mana before Life",
          lines: ["Damage is taken from Mana before Life"],
          parseFailure: "extra",
          extraFragment: "Damage is taken from Mana before Life",
          affectedDimensions: ["ehp", "mechanics"],
          directionHint: "uncertain",
          impactSummary: "Qualitative EHP/mechanics impact not modeled by PoB2.",
          nativeConfigHints: [
            {
              var: "conditionEnemyHasOpenWeakness",
              label: "Does enemy have Open Weakness?",
              type: "check",
              note: "PoB2 ConfigOptions.lua native toggle.",
            },
          ],
        },
      ],
      impactful: [
        {
          kind: "untranslated_item",
          tier: "impactful",
          sourceKind: "rare_or_magic_item",
          slot: "Ring 1",
          sourceName: "未翻译戒指",
          inWeaponSetActive: true,
          line: "Untranslated CJK item text (3 line(s))",
          untranslatedLineCount: 3,
          affectedDimensions: ["dps", "ehp", "mechanics"],
          directionHint: "likely_understated",
          impactSummary: "Untranslated item text was ignored by PoB2.",
        },
      ],
      gate: { required: true, coreCount: 1, gateKey: "abcdef012345" },
      confirmPrompts: ["Confirm how core red-text mechanics behave in combat."],
      guardrailNotice: "Keep PoB2 red text strictly isolated from native panel calculations.",
    };

    const parsed = UnsupportedModsAuditSchema.parse(sampleAudit);
    assert.deepEqual(parsed, sampleAudit);
    assert.equal(
      UnsupportedModsAuditSchema.safeParse({ ...sampleAudit, extraUnknownKey: 1 }).success,
      false,
    );
    assert.equal(
      RedTextGateSummarySchema.safeParse({
        required: true,
        coreCount: 1,
        gateKey: "abcdef012345",
        rogue: true,
      }).success,
      false,
    );

    const hypoWhatIf = WhatIfOutputSchema.parse({
      ok: true,
      game: "poe2",
      target: "main",
      applied: false,
      ops: [{ op: "set_custom_mods", applied: true }],
      delta: {},
      hypothetical: true,
      label: "[用户假设推演，非 PoB2 原生实算]",
    });
    assert.equal(hypoWhatIf.hypothetical, true);
    assert.equal(hypoWhatIf.label, "[用户假设推演，非 PoB2 原生实算]");

    const treeNotable = AllocatedTreeNotableEntrySchema.parse({
      nodeId: 55796,
      kind: "ascendancy_notable",
      name: "Predatory Instinct",
      nameZh: "掠食本能",
      ascendancyName: "Amazon",
      ascendancyNameZh: "亚马逊",
      stats: ["Reveal Weaknesses against Rare and Unique enemies"],
    });
    assert.equal(treeNotable.nodeId, 55796);
    assert.equal(
      AllocatedTreeNotableEntrySchema.safeParse({ ...treeNotable, extra: 1 }).success,
      false,
    );

    const buildSets = BuildSetsSummarySchema.parse({
      activeItemSetId: 1,
      itemSets: [
        { id: 1, title: "Mapping", active: true },
        { id: 2, title: "Bossing", active: false },
      ],
      activeSkillSetId: 1,
      skillSets: [{ id: 1, title: "Default", active: true }],
      activeSpecId: 1,
      specs: [{ id: 1, title: "Endgame", active: true, treeVersion: "0_5", points: 112 }],
      activeConfigSetId: 1,
      configSets: [{ id: 1, title: "Default", active: true }],
    });
    assert.equal(buildSets.itemSets.length, 2);
  });

  it("validates strict SetSwitchOutputSchema and daemon RPC v3 set/spec ID params", () => {
    const switchOut = SetSwitchOutputSchema.parse({
      ok: true,
      game: "poe2",
      target: "main",
      committed: false,
      restored: true,
      switches: [
        { domain: "item_set", fromId: 1, toId: 2, fromTitle: "Mapping", toTitle: "Bossing" },
      ],
      delta: {
        CombinedDPS: { before: 100000, after: 145000, delta: 45000, deltaPct: 45 },
      },
      before: {
        primaryDpsKey: "CombinedDPS",
        primaryDps: 100000,
        totalEhp: 25000,
        life: 2400,
        spirit: 160,
        points: { used: 112 },
      },
      after: {
        primaryDpsKey: "CombinedDPS",
        primaryDps: 145000,
        totalEhp: 24000,
        life: 2400,
        spirit: 160,
        points: { used: 112 },
      },
      diff: {
        deltas: [
          {
            stat: "CombinedDPS",
            label: "Combined DPS",
            unit: "",
            before: 100000,
            after: 145000,
            delta: 45000,
            pct: 45,
            beforeStr: "100,000",
            afterStr: "145,000",
            deltaStr: "+45,000 (+45.0%)",
          },
        ],
        newWarnings: [],
        resolvedWarnings: [],
        allWarningsAfter: [],
        pointsBefore: { used: 112 },
        pointsAfter: { used: 112 },
      },
      pob2Version: "0.23.1",
      gamePatch: "0.5.5",
      versionStamp: {
        pob2Version: "0.23.1",
        gamePatch: "0.5.5",
        targetGamePatch: "0.5.5",
        treeVersion: "0_5",
        patchMismatch: false,
        reviewStatus: "ok",
      },
    });
    assert.equal(switchOut.restored, true);
    assert.equal(
      SetSwitchOutputSchema.safeParse({ ...switchOut, unknownKey: true }).success,
      false,
    );

    // Daemon protocol version reflects sets / switch_set RPC additions and strict ID validation.
    assert.equal(DAEMON_PROTOCOL_VERSION, 3);
    assert.equal(DAEMON_RPC_PARAMS.sets.safeParse({ target: "main" }).success, true);
    assert.equal(
      DAEMON_RPC_PARAMS.switch_set.safeParse({ item_set_id: 2, spec_id: 1, config_set_id: "boss" })
        .success,
      true,
    );
    for (const invalid of [
      { spec_id: 0 },
      { spec_id: -1 },
      { spec_id: 1.5 },
      { item_set_id: "" },
      { item_set_id: "   " },
      { item_set_id: 0 },
      { item_set_id: 1.5 },
      { item_set_id: "1.5" },
      { item_set_id: "9007199254740993" },
    ]) {
      assert.equal(
        DAEMON_RPC_PARAMS.switch_set.safeParse(invalid).success,
        false,
        `Expected switch_set rejection for ${JSON.stringify(invalid)}`,
      );
    }
  });

  it("validates strict TreeTopologyPayloadSchema with runtime jewelRadii and maxJewelRadius", () => {
    assert.equal(treeTopologyTypesMatch.length, 2);
    const samplePayload: TreeTopologyPayload = {
      game: "poe2",
      treeVersion: "0_5",
      nodeCount: 1,
      nodes: [
        {
          id: 46882,
          name: "Jewel Socket",
          type: "Socket",
          x: 100,
          y: -200,
          isJewelSocket: true,
          isKeystone: false,
          isNotable: false,
          isClassStart: false,
          isAscendancyStart: false,
          isAscendancy: false,
          group: 12,
          stats: [],
          neighbors: [101],
        },
      ],
      jewelRadii: [
        {
          index: 1,
          label: "Small",
          inner: 0,
          outer: 1000,
          effectiveInner: 0,
          effectiveOuter: 1200,
        },
      ],
      maxJewelRadius: 1200,
    };

    const parsed = TreeTopologyPayloadSchema.parse(samplePayload);
    assert.deepEqual(parsed, samplePayload);
    assert.equal(
      TreeTopologyPayloadSchema.safeParse({ ...samplePayload, rogueField: true }).success,
      false,
    );
    assert.equal(
      JewelRadiusTierSchema.safeParse({
        index: 1,
        label: "Small",
        inner: 0,
        outer: 1000,
        effectiveInner: 0,
        effectiveOuter: 1200,
        unexpected: 1,
      }).success,
      false,
    );
  });
});
