#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyCnTrade2L10nRefresh } from "./assets/cn_refresh.js";
import { resolveDefaultSsotDataDir } from "./assets/emit_ssot.js";
import {
  fetchLiveCnDualSourceSnapshots,
  loadRawDualSourceTrade2Dir,
} from "./trade2/cn_refresh_io.js";

interface RefreshCliArgs {
  readonly help: boolean;
  readonly live: boolean;
  readonly fromDir: string | undefined;
  readonly saveRawDir: string | undefined;
  readonly assetsDataDir: string;
  readonly trade2MetaDir: string | undefined;
  readonly zhDir: string | undefined;
  readonly patch: string;
  readonly write: boolean;
  readonly json: boolean;
}

function defaultMetaDir(): string {
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 4; i += 1) {
    const candidate = path.join(cursor, "fixtures", "trade2_meta");
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../fixtures/trade2_meta");
}

function parseRefreshArgs(argv: readonly string[]): RefreshCliArgs {
  let help = false;
  let live = false;
  let fromDir: string | undefined;
  let saveRawDir: string | undefined;
  let assetsDataDir = resolveDefaultSsotDataDir();
  let trade2MetaDir: string | undefined = defaultMetaDir();
  let zhDir: string | undefined;
  let patch = "1.0.0";
  let write = false;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      help = true;
      break;
    }
    if (arg === "--live") live = true;
    else if (arg === "--write") write = true;
    else if (arg === "--dry-run") write = false;
    else if (arg === "--json") json = true;
    else if (arg === "--no-meta") trade2MetaDir = undefined;
    else if (arg === "--from-dir" && argv[i + 1] !== undefined) {
      fromDir = argv[i + 1];
      i += 1;
    } else if (arg === "--save-raw-dir" && argv[i + 1] !== undefined) {
      saveRawDir = argv[i + 1];
      i += 1;
    } else if (arg === "--assets-dir" && argv[i + 1] !== undefined) {
      assetsDataDir = path.resolve(argv[i + 1] ?? assetsDataDir);
      i += 1;
    } else if (arg === "--meta-dir" && argv[i + 1] !== undefined) {
      trade2MetaDir = path.resolve(argv[i + 1] ?? "");
      i += 1;
    } else if (arg === "--zh-dir" && argv[i + 1] !== undefined) {
      zhDir = argv[i + 1];
      i += 1;
    } else if (arg === "--patch" && argv[i + 1] !== undefined) {
      patch = argv[i + 1] ?? patch;
      i += 1;
    } else if (arg !== undefined) {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return {
    help,
    live,
    fromDir,
    saveRawDir,
    assetsDataDir,
    trade2MetaDir,
    zhDir,
    patch,
    write,
    json,
  };
}

export async function runRefreshCnTrade2Cli(argv: readonly string[]): Promise<number> {
  let args: RefreshCliArgs;
  try {
    args = parseRefreshArgs(argv);
  } catch (err) {
    console.error(
      `refresh-cn-l10n argument error: ${err instanceof Error ? err.message : String(err)}`,
    );
    return 1;
  }

  if (args.help) {
    console.log(
      [
        "Usage: refresh-cn-l10n (--live | --from-dir <dir>) [options]",
        "  --live                 Fetch live intl + cn /api/trade2/data/{leagues,static,items,stats}",
        "  --from-dir <dir>       Load saved {intl,cn}_{leagues,static,items,stats}.json offline",
        "  --save-raw-dir <dir>   Optional directory to save raw fetched JSON files (with --live)",
        "  --assets-dir <dir>     Target SSOT assets/data directory (default: poe2/assets/data)",
        "  --meta-dir <dir>       Target trade2_meta fixtures directory (default: fixtures/trade2_meta)",
        "  --no-meta              Skip updating trade2_meta CN fixtures",
        "  --zh-dir <dir>         Optional PobTools-zh Data/poe2 dir for extra anchor enrichment",
        "  --patch <ver>          PoE2 patch stamp (default: 1.0.0)",
        "  --write / --dry-run    Persist updated SSOT assets + manifest (default: --dry-run)",
        "  --json                 Print full structured alignment report as JSON",
      ].join("\n"),
    );
    return 0;
  }

  if (args.live === (args.fromDir !== undefined)) {
    console.error("refresh-cn-l10n requires exactly one of --live or --from-dir <dir>.");
    return 1;
  }

  try {
    const docs = args.live
      ? await fetchLiveCnDualSourceSnapshots({ saveRawDir: args.saveRawDir })
      : loadRawDualSourceTrade2Dir(args.fromDir ?? "");
    const report = applyCnTrade2L10nRefresh({
      docs,
      assetsDataDir: args.assetsDataDir,
      trade2MetaDir: args.trade2MetaDir,
      zhDir: args.zhDir,
      patch: args.patch,
      write: args.write,
    });

    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        [
          `CN TRADE2 1.0 L10N REFRESH [${report.wroteFiles ? "WRITE" : "DRY-RUN"}] patch=${report.patch}`,
          `  leagues: cn=[${report.leagues.cn.join(", ")}]`,
          `  static:  aligned=${report.static.alignedCount}/${report.static.intlCount} (prunedCatalog=${report.static.prunedCatalogCount}, unmatched intl=${report.static.unmatchedIntlCount}, cn=${report.static.unmatchedCnCount}, collisions=${report.static.cnCollisionCount})`,
          `  stats:   overlap=${report.stats.idOverlapCount}/${report.stats.intlUniqueIds} aligned=${report.stats.alignedTemplates} merged=${report.stats.mergedTemplatesTotal} (+${report.stats.addedTemplatesVsBaseline} new, rejected multi#=${report.stats.rejectedMultiHashCount} mismatch=${report.stats.rejectedHashMismatchCount} polarity=${report.stats.rejectedPolarityConflictCount} ambiguous=${report.stats.rejectedAmbiguousCount})`,
          `  items:   bases=${report.items.alignedBaseCount}/${report.items.cnBaseCount} (+${report.items.addedBasesVsBaseline} craft) uniques=${report.items.alignedUniqueCount}/${report.items.cnUniqueCount} (+${report.items.addedUniquesVsBaseline} patch) placeholders=${report.items.skippedPlaceholderCount}`,
          `  instills:${report.instills.cnCoveredBefore}->${report.instills.cnCoveredAfter}/${report.instills.totalCatalogInstills} (+${report.instills.addedVsBaseline}) | runes: ${report.runes.cnCoveredBefore}->${report.runes.cnCoveredAfter}/${report.runes.totalRunes} (+${report.runes.addedVsBaseline})`,
          `  bundle:  ${report.totalAssetsDataBytes}/${report.budgetBytes} B`,
        ].join("\n"),
      );
    }
    return 0;
  } catch (err) {
    console.error(`refresh-cn-l10n error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

const isMainEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  runRefreshCnTrade2Cli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    },
  );
}
