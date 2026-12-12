# `@pob4agents/data-pipeline`

Zod v4-validated PoE2 `1.0` data regeneration pipeline, PoB2 `Data/*.lua` parsers, fail-closed `schema_fingerprints.json` checker, tri-realm localization & `#34-B6` tablet/relic dictionary, and Trade2 schema-drift detector (`intl`, `tw`, `cn`).

## Contents

- `src/schemas.ts`: Zod v4 runtime validation schemas (`parseWithSchema` fail-closed boundary) for Trade2 metadata, extracted PoB2 Lua tables, `#34-B6` tablet/relic dictionary, cross-realm `stat_id` maps, `schema_fingerprints.json`, and version diff reports.
- `src/lua/` (`reader`, `parsers*`): Pure TypeScript PoB2 `Data/*.lua` parsers for `Bases/*.lua`, `Uniques/*.lua`, `Gems.lua`, `Essences.lua` (with PoE1 dormant currency blacklist and reverse `display_tier` ordering), `ModRunes.lua`, `QuestRewards.lua` (legacy + `1.0` Acts 5-6 `Act+Type+Area` format), and `Spectres.lua` (`#20` Tame Beast / Bind Spectre spirit cost & area sources).
- `src/common/tablet_relic_dict.ts`: `#34-B6` native tri-realm dictionary covering all 8 Map Device Tablet bases (`INTL: Tablet` / `TW: 碑牌` / `CN: 石板`), 10 Tablet uniques (flagging the 4 native 1-use full-charge uniques), and 7 Sekhema Relic bases.
- `src/trade2/localization.ts`: Cross-realm `stat_id` alignment (`intl`/`tw`/`cn`) with automatic English fallback and `1.0` launch-week missing-translation reports, plus bilingual base index overlay builder.
- `src/trade2/schema_fingerprints.ts`: `schema_fingerprints.json` row-count/column/key-shape fingerprinter that fails closed on `1.0` structural breaks (`MISSING_TABLE`, `ROW_COUNT_DROP`, `REMOVED_COLUMN`, `COLUMN_TYPE_CHANGED`, `REQUIRED_FIELD_BROKE`), plus JSON & Markdown version diff reports.
- `src/trade2/snapshot.ts`, `src/fetch_trade2_snapshot.ts`, `src/trade2/fingerprint.ts`, `src/check_drift.ts`, `src/regenerate.ts`: Offline Trade2 snapshot fetcher, drift checker, and regeneration CLI.
- `fixtures/trade2_meta/` & `fixtures/schema_fingerprints.json`: Trimmed tri-realm Trade2 metadata snapshots (`drifted_1_0/` included) and baseline structural schema fingerprints.

## Usage

```bash
# Inspect baseline Trade2 snapshot fingerprint & verify zero broken semantic intents
pnpm data-pipeline

# Verify deterministic drift detection against drifted_1_0 fixtures
node tools/data-pipeline/dist/src/check_drift.js \
  --baseline tools/data-pipeline/fixtures/trade2_meta \
  --candidate tools/data-pipeline/fixtures/trade2_meta/drifted_1_0 \
  --expect-drift

# Run Zod-validated extraction + fail-closed schema_fingerprints.json verification
node tools/data-pipeline/dist/src/regenerate.js \
  --baseline-fp tools/data-pipeline/fixtures/schema_fingerprints.json \
  --json

# Refresh CN 1.0 dual-source Trade2 l10n overlay (online opt-in; use --from-dir <dir> offline)
pnpm trade2:refresh-cn -- --live --write
```

## Asset Bundle Budget (`TOTAL_BUNDLE_BUDGET_BYTES`)

- The fail-closed SSOT `poe2/assets/data/` bundle budget (`TOTAL_BUNDLE_BUDGET_BYTES` / `TOTAL_DATA_BUNDLE_BUDGET_BYTES`) was raised from `1,572,864` B (`1.50 MiB`) to `2,097,152` B (`2.00 MiB`) to provide sustainable headroom (`~519 KiB` at PoE2 `1.0.0` launch) for ongoing PoE2 `1.0` passive tree, reference, and CN Trade2 dual-source localization refreshes while keeping single-file SEA packaging bounded.

