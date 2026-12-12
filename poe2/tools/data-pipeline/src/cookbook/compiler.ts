// SPDX-License-Identifier: GPL-3.0-only
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { syncAssetsManifestForDataDir } from "../assets/assets_manifest.js";
import { deterministicGzip, writeGzipAtomic } from "../assets/gzip_io.js";
import { TOTAL_BUNDLE_BUDGET_BYTES } from "../guards.js";
import { parseCookbookMarkdown } from "./frontmatter.js";
import { type CookbookCompileViolation, validateEntrySecurity } from "./security.js";

export type { CookbookCompileViolation } from "./security.js";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PATCH_RE = /^\d+\.\d+(?:\.\d+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const SourceSchema = z
  .object({
    type: z.enum(["pob2_lua", "ingame_test", "video", "wiki", "reddit", "patch_notes"]),
    ref: z.string().trim().min(1),
    note: z.string().trim().min(1).exactOptional(),
  })
  .strict();

const CompoundTriggerSchema = z
  .object({
    skills: z.array(z.string().trim().min(1)).readonly().exactOptional(),
    items: z.array(z.string().trim().min(1)).readonly().exactOptional(),
    passives: z.array(z.string().trim().min(1)).readonly().exactOptional(),
  })
  .strict()
  .refine(
    (c) =>
      (c.skills?.length ?? 0) > 0 || (c.items?.length ?? 0) > 0 || (c.passives?.length ?? 0) > 0,
    { message: "all_of clause must specify at least one skill, item, or passive" },
  );

const TriggersSchema = z
  .object({
    skills: z.array(z.string().trim().min(1)).readonly().exactOptional(),
    items: z.array(z.string().trim().min(1)).readonly().exactOptional(),
    passives: z.array(z.string().trim().min(1)).readonly().exactOptional(),
    all_of: z.array(CompoundTriggerSchema).readonly().exactOptional(),
  })
  .strict();

const EntryFrontmatterSchema = z
  .object({
    slug: z.string().regex(SLUG_RE, "slug must be kebab-case"),
    title: z.string().trim().min(1),
    title_zh: z.string().trim().min(1),
    category: z.enum([
      "skill",
      "support",
      "unique",
      "ascendancy",
      "keystone",
      "interaction",
      "defence",
      "combat",
    ]),
    severity: z.enum(["gate", "advisory"]),
    status: z.enum(["active", "needs_reverify", "upstream_fixed", "retired"]),
    triggers: TriggersSchema,
    misconception: z.string().trim().min(1),
    misconception_zh: z.string().trim().min(1),
    summary: z.string().trim().min(1),
    summary_zh: z.string().trim().min(1),
    gate_question: z.string().trim().min(1).exactOptional(),
    gate_question_zh: z.string().trim().min(1).exactOptional(),
    evidence_tier: z.enum(["engine_verified", "empirical_verified", "wiki_cross_checked"]),
    patch_verified: z.string().regex(PATCH_RE, "patch_verified must be major.minor[.patch]"),
    verified_at: z.string().regex(DATE_RE, "verified_at must be YYYY-MM-DD"),
    contributor: z.string().trim().min(1),
    sources: z.array(SourceSchema).min(1).readonly(),
  })
  .strict();

export type ParsedFrontmatterEntry = z.infer<typeof EntryFrontmatterSchema>;

export interface CompiledCookbookRuntimeBundle {
  readonly schemaVersion: 1;
  readonly generatedFrom: string;
  readonly counts: {
    readonly total: number;
    readonly active: number;
    readonly needsReverify: number;
    readonly upstreamFixed: number;
    readonly retired: number;
  };
  readonly entries: readonly ParsedFrontmatterEntry[];
  readonly archived: ReadonlyArray<{
    readonly slug: string;
    readonly title: string;
    readonly title_zh: string;
    readonly category: ParsedFrontmatterEntry["category"];
    readonly severity: ParsedFrontmatterEntry["severity"];
    readonly status: "upstream_fixed" | "retired";
    readonly evidence_tier: ParsedFrontmatterEntry["evidence_tier"];
    readonly patch_verified: string;
    readonly verified_at: string;
    readonly contributor: string;
    readonly sources: ParsedFrontmatterEntry["sources"];
  }>;
}

export interface CookbookCompileResult {
  readonly ok: boolean;
  readonly fileCount: number;
  readonly bundle: CompiledCookbookRuntimeBundle;
  readonly violations: readonly CookbookCompileViolation[];
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeTriggerList(
  values: readonly string[] | undefined,
): readonly string[] | undefined {
  if (values === undefined || values.length === 0) {
    return undefined;
  }
  const unique = [...new Set(values.map((v) => v.trim().replace(/\s+/g, " ").toLowerCase()))]
    .filter((v) => v.length > 0)
    .sort(compareCodeUnits);
  return unique.length > 0 ? unique : undefined;
}

function normalizeTriggers(
  triggers: ParsedFrontmatterEntry["triggers"],
): ParsedFrontmatterEntry["triggers"] {
  const skills = normalizeTriggerList(triggers.skills);
  const items = normalizeTriggerList(triggers.items);
  const passives = normalizeTriggerList(triggers.passives);
  const allOf =
    triggers.all_of !== undefined && triggers.all_of.length > 0
      ? triggers.all_of.map((clause) => {
          const cs = normalizeTriggerList(clause.skills);
          const ci = normalizeTriggerList(clause.items);
          const cp = normalizeTriggerList(clause.passives);
          return {
            ...(cs !== undefined ? { skills: cs } : {}),
            ...(ci !== undefined ? { items: ci } : {}),
            ...(cp !== undefined ? { passives: cp } : {}),
          };
        })
      : undefined;
  return {
    ...(skills !== undefined ? { skills } : {}),
    ...(items !== undefined ? { items } : {}),
    ...(passives !== undefined ? { passives } : {}),
    ...(allOf !== undefined ? { all_of: allOf } : {}),
  };
}

export function resolvePoe2WorkspaceRoot(): string {
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (fs.existsSync(path.join(cursor, "pnpm-workspace.yaml"))) {
      return cursor;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      throw new Error("Could not locate poe2/ pnpm-workspace.yaml above cookbook compiler.");
    }
    cursor = parent;
  }
}

export function compileCookbookEntriesDir(entriesDir: string): CookbookCompileResult {
  const absDir = path.resolve(entriesDir);
  const violations: CookbookCompileViolation[] = [];
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    throw new Error(`Cookbook entries directory does not exist: '${absDir}'`);
  }

  const mdFiles = fs
    .readdirSync(absDir, { withFileTypes: true })
    .filter(
      (d) =>
        d.isFile() && d.name.toLowerCase().endsWith(".md") && d.name.toLowerCase() !== "readme.md",
    )
    .map((d) => d.name)
    .sort(compareCodeUnits);

  const seenSlugs = new Map<string, string>();
  const runtimeEntries: ParsedFrontmatterEntry[] = [];
  const archivedEntries: Array<{
    readonly slug: string;
    readonly title: string;
    readonly title_zh: string;
    readonly category: ParsedFrontmatterEntry["category"];
    readonly severity: ParsedFrontmatterEntry["severity"];
    readonly status: "upstream_fixed" | "retired";
    readonly evidence_tier: ParsedFrontmatterEntry["evidence_tier"];
    readonly patch_verified: string;
    readonly verified_at: string;
    readonly contributor: string;
    readonly sources: ParsedFrontmatterEntry["sources"];
  }> = [];

  let active = 0;
  let needsReverify = 0;
  let upstreamFixed = 0;
  let retired = 0;

  for (const fileName of mdFiles) {
    const absFile = path.join(absDir, fileName);
    const rawText = fs.readFileSync(absFile, "utf8");
    let parsedFrontmatter: Record<string, unknown>;
    try {
      // Markdown body is intentionally discarded from runtime bundle.
      parsedFrontmatter = parseCookbookMarkdown(rawText).frontmatter;
    } catch (err) {
      violations.push({
        file: fileName,
        slug: fileName.replace(/\.md$/i, ""),
        message: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    const res = EntryFrontmatterSchema.safeParse(parsedFrontmatter);
    if (!res.success) {
      for (const issue of res.error.issues) {
        violations.push({
          file: fileName,
          slug: typeof parsedFrontmatter.slug === "string" ? parsedFrontmatter.slug : fileName,
          message: `${issue.path.join(".") || "frontmatter"}: ${issue.message}`,
        });
      }
      continue;
    }

    const entry: ParsedFrontmatterEntry = {
      ...res.data,
      triggers: normalizeTriggers(res.data.triggers),
    };
    const prevFile = seenSlugs.get(entry.slug);
    if (prevFile !== undefined) {
      violations.push({
        file: fileName,
        slug: entry.slug,
        message: `Duplicate slug '${entry.slug}' (already defined in '${prevFile}').`,
      });
      continue;
    }
    seenSlugs.set(entry.slug, fileName);

    const beforeViolations = violations.length;
    validateEntrySecurity(fileName, entry, violations);
    if (violations.length > beforeViolations) {
      continue;
    }

    if (entry.status === "upstream_fixed" || entry.status === "retired") {
      if (entry.status === "upstream_fixed") {
        upstreamFixed += 1;
      } else {
        retired += 1;
      }
      archivedEntries.push({
        slug: entry.slug,
        title: entry.title,
        title_zh: entry.title_zh,
        category: entry.category,
        severity: entry.severity,
        status: entry.status,
        evidence_tier: entry.evidence_tier,
        patch_verified: entry.patch_verified,
        verified_at: entry.verified_at,
        contributor: entry.contributor,
        sources: entry.sources,
      });
    } else {
      if (entry.status === "active") {
        active += 1;
      } else {
        needsReverify += 1;
      }
      runtimeEntries.push(entry);
    }
  }

  runtimeEntries.sort((a, b) => compareCodeUnits(a.slug, b.slug));
  archivedEntries.sort((a, b) => compareCodeUnits(a.slug, b.slug));

  const bundle: CompiledCookbookRuntimeBundle = {
    schemaVersion: 1,
    generatedFrom: "poe2/cookbook/entries",
    counts: {
      total: runtimeEntries.length + archivedEntries.length,
      active,
      needsReverify,
      upstreamFixed,
      retired,
    },
    entries: runtimeEntries,
    archived: archivedEntries,
  };

  return {
    ok: violations.length === 0,
    fileCount: mdFiles.length,
    bundle,
    violations,
  };
}

export interface CookbookBuildOptions {
  readonly entriesDir?: string | undefined;
  readonly outPath?: string | undefined;
  readonly syncManifest?: boolean | undefined;
}

export interface CookbookBuildOutput {
  readonly outPath: string;
  readonly fileCount: number;
  readonly diskBytes: number;
  readonly uncompressedBytes: number;
  readonly sha256: string;
  readonly counts: CompiledCookbookRuntimeBundle["counts"];
}

function computeDataDirBundleBytes(outPath: string, candidateDiskBytes: number): number {
  const dataDir = path.dirname(outPath);
  const targetBase = path.basename(outPath).toLowerCase();
  let total = candidateDiskBytes;
  if (!fs.existsSync(dataDir) || !fs.statSync(dataDir).isDirectory()) {
    return total;
  }
  for (const dirent of fs.readdirSync(dataDir, { withFileTypes: true })) {
    if (!dirent.isFile() || dirent.name.toLowerCase() === targetBase) {
      continue;
    }
    total += fs.statSync(path.join(dataDir, dirent.name)).size;
  }
  return total;
}

export function buildCookbookAsset(options: CookbookBuildOptions = {}): CookbookBuildOutput {
  const workspaceRoot = resolvePoe2WorkspaceRoot();
  const entriesDir = options.entriesDir ?? path.join(workspaceRoot, "cookbook", "entries");
  const outPath =
    options.outPath ?? path.join(workspaceRoot, "assets", "data", "mechanics_cookbook.json.gz");

  const compiled = compileCookbookEntriesDir(entriesDir);
  if (!compiled.ok) {
    const details = compiled.violations
      .map((v) => `${v.file} [${v.slug}]: ${v.message}`)
      .join("\n");
    throw new Error(
      `Cookbook validation failed (${compiled.violations.length} issue(s)):\n${details}`,
    );
  }

  const staged = deterministicGzip(compiled.bundle);
  const totalDataDirBytes = computeDataDirBundleBytes(outPath, staged.gzBuffer.byteLength);
  if (totalDataDirBytes > TOTAL_BUNDLE_BUDGET_BYTES) {
    throw new Error(
      `BLOCK_FATAL: Total SSOT assets/data bundle size ${totalDataDirBytes} bytes exceeds hard budget ${TOTAL_BUNDLE_BUDGET_BYTES} bytes (2.00 MiB).`,
    );
  }

  const written = writeGzipAtomic(outPath, compiled.bundle);
  if (options.syncManifest !== false) {
    syncAssetsManifestForDataDir(path.dirname(outPath));
  }

  return {
    outPath,
    fileCount: compiled.fileCount,
    diskBytes: written.diskBytes,
    uncompressedBytes: written.uncompressedBytes,
    sha256: written.sha256,
    counts: compiled.bundle.counts,
  };
}

export interface CookbookDriftCheckResult {
  readonly ok: boolean;
  readonly drifted: boolean;
  readonly missingOutput: boolean;
  readonly expectedSha256: string;
  readonly actualSha256: string | null;
  readonly diskBytes: number;
  readonly uncompressedBytes: number;
  readonly totalDataDirBytes: number;
  readonly budgetBytes: number;
  readonly fileCount: number;
  readonly counts: CompiledCookbookRuntimeBundle["counts"];
  readonly violations: readonly CookbookCompileViolation[];
}

export function checkCookbookDrift(
  options: { readonly entriesDir?: string | undefined; readonly outPath?: string | undefined } = {},
): CookbookDriftCheckResult {
  const workspaceRoot = resolvePoe2WorkspaceRoot();
  const entriesDir = options.entriesDir ?? path.join(workspaceRoot, "cookbook", "entries");
  const outPath =
    options.outPath ?? path.join(workspaceRoot, "assets", "data", "mechanics_cookbook.json.gz");

  const compiled = compileCookbookEntriesDir(entriesDir);
  const {
    gzBuffer,
    uncompressedBytes,
    sha256: expectedSha256,
  } = deterministicGzip(compiled.bundle);
  const totalDataDirBytes = computeDataDirBundleBytes(outPath, gzBuffer.byteLength);
  const violations: CookbookCompileViolation[] = [...compiled.violations];
  if (totalDataDirBytes > TOTAL_BUNDLE_BUDGET_BYTES) {
    violations.push({
      file: path.basename(outPath),
      slug: "bundle-budget",
      message: `Total SSOT assets/data bundle size ${totalDataDirBytes} bytes exceeds hard budget ${TOTAL_BUNDLE_BUDGET_BYTES} bytes (2.00 MiB).`,
    });
  }

  if (!fs.existsSync(outPath)) {
    return {
      ok: false,
      drifted: true,
      missingOutput: true,
      expectedSha256,
      actualSha256: null,
      diskBytes: gzBuffer.byteLength,
      uncompressedBytes,
      totalDataDirBytes,
      budgetBytes: TOTAL_BUNDLE_BUDGET_BYTES,
      fileCount: compiled.fileCount,
      counts: compiled.bundle.counts,
      violations,
    };
  }

  const onDisk = fs.readFileSync(outPath);
  const drifted = !onDisk.equals(gzBuffer);
  return {
    ok: violations.length === 0 && !drifted,
    drifted,
    missingOutput: false,
    expectedSha256,
    actualSha256: drifted ? "mismatch" : expectedSha256,
    diskBytes: gzBuffer.byteLength,
    uncompressedBytes,
    totalDataDirBytes,
    budgetBytes: TOTAL_BUNDLE_BUDGET_BYTES,
    fileCount: compiled.fileCount,
    counts: compiled.bundle.counts,
    violations,
  };
}
