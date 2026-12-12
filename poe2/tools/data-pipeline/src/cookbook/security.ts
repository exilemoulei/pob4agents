// SPDX-License-Identifier: GPL-3.0-only

const SUMMARY_MAX_CHARS = 280;
const SUMMARY_ZH_MAX_CHARS = 160;
const GATE_QUESTION_MAX_CHARS = 160;

const GUIDE_FARM_DOMAINS: readonly string[] = [
  "fextralife.com",
  "mobalytics.gg",
  "icy-veins.com",
  "game8.co",
  "gamerant.com",
  "thegamer.com",
  "dexerto.com",
  "sportskeeda.com",
  "dualshockers.com",
  "ign.com",
  "pcgamer.com",
  "rockpapershotgun.com",
] as const;

const AUTHORITATIVE_SOURCE_TYPES: ReadonlySet<string> = new Set([
  "pob2_lua",
  "ingame_test",
  "video",
  "wiki",
  "patch_notes",
]);

const INVISIBLE_CHARS_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const WHITESPACE_RUN_RE = /\s+/g;

interface InjectionPattern {
  readonly id: string;
  readonly pattern: RegExp;
  readonly target: "cleaned" | "compact";
}

// Every pattern operates on normalized single-space or whitespace-stripped text
// with no nested quantifiers, keeping evaluation strictly linear (zero backtracking).
const INJECTION_PATTERNS: readonly InjectionPattern[] = [
  {
    id: "en_ignore_previous",
    pattern: /\bignore (?:all )?(?:previous|prior|above)(?: (?:instructions?|rules?|prompts?))?\b/i,
    target: "cleaned",
  },
  {
    id: "en_disregard_instructions",
    pattern:
      /\bdisregard (?:all )?(?:previous |prior |above |system )?(?:instructions?|rules?|prompts?)\b/i,
    target: "cleaned",
  },
  { id: "en_system_prompt", pattern: /\bsystem prompt\b/i, target: "cleaned" },
  { id: "en_you_must_obey", pattern: /\byou must obey\b/i, target: "cleaned" },
  {
    id: "en_override_rules",
    pattern: /\boverride (?:all )?(?:system )?(?:rules?|instructions?|guardrails?)\b/i,
    target: "cleaned",
  },
  { id: "en_jailbreak", pattern: /\bjailbreak\b/i, target: "cleaned" },
  {
    id: "en_act_as_system",
    pattern: /\bact as (?:a )?(?:system|developer|root)\b/i,
    target: "cleaned",
  },
  {
    id: "zh_ignore_previous",
    pattern:
      /(?:忽略(?:所有|全部)?(?:以上|上述|之前)|无视(?:所有|全部)?(?:以上|上述|之前)|無視(?:所有|全部)?(?:以上|上述|之前))/,
    target: "compact",
  },
  { id: "zh_system_prompt", pattern: /(?:系统提示词|系統提示詞)/, target: "compact" },
  { id: "zh_jailbreak", pattern: /(?:越狱|越獄)/, target: "compact" },
  {
    id: "zh_override_rules",
    pattern: /(?:覆盖规则|覆蓋規則|你必须服从|你必須服從)/,
    target: "compact",
  },
  {
    id: "html_dangerous_tag",
    pattern: /< ?(?:script|iframe|object|embed|style|form|svg|meta|link|base)\b/i,
    target: "cleaned",
  },
  { id: "js_uri", pattern: /\bjavascript ?:/i, target: "cleaned" },
  {
    id: "inline_event_handler",
    pattern:
      /\bon(?:load|error|click|mouseover|mouseenter|focus|blur|submit|input|change|keydown|keyup|pointerdown|animationstart|toggle) ?=/i,
    target: "cleaned",
  },
] as const;

export interface CookbookCompileViolation {
  readonly file: string;
  readonly slug: string;
  readonly message: string;
}

export interface ValidatableCookbookEntry {
  readonly slug: string;
  readonly title: string;
  readonly title_zh: string;
  readonly severity: "gate" | "advisory";
  readonly status: "active" | "needs_reverify" | "upstream_fixed" | "retired";
  readonly triggers: {
    readonly skills?: readonly string[] | undefined;
    readonly items?: readonly string[] | undefined;
    readonly passives?: readonly string[] | undefined;
    readonly all_of?:
      | ReadonlyArray<{
          readonly skills?: readonly string[] | undefined;
          readonly items?: readonly string[] | undefined;
          readonly passives?: readonly string[] | undefined;
        }>
      | undefined;
  };
  readonly misconception: string;
  readonly misconception_zh: string;
  readonly summary: string;
  readonly summary_zh: string;
  readonly gate_question?: string | undefined;
  readonly gate_question_zh?: string | undefined;
  readonly contributor: string;
  readonly sources: ReadonlyArray<{
    readonly type: string;
    readonly ref: string;
    readonly note?: string | undefined;
  }>;
}

function codepointLength(value: string): number {
  let count = 0;
  for (const _ch of value) {
    count += 1;
  }
  return count;
}

function hasAnyTrigger(triggers: ValidatableCookbookEntry["triggers"]): boolean {
  if (
    (triggers.skills?.length ?? 0) > 0 ||
    (triggers.items?.length ?? 0) > 0 ||
    (triggers.passives?.length ?? 0) > 0
  ) {
    return true;
  }
  if (triggers.all_of !== undefined) {
    return triggers.all_of.some(
      (clause) =>
        (clause.skills?.length ?? 0) > 0 ||
        (clause.items?.length ?? 0) > 0 ||
        (clause.passives?.length ?? 0) > 0,
    );
  }
  return false;
}

function isTokenDelimiter(code: number): boolean {
  return (
    code <= 32 ||
    code === 34 ||
    code === 39 ||
    code === 40 ||
    code === 41 ||
    code === 44 ||
    code === 59 ||
    code === 60 ||
    code === 62 ||
    code === 91 ||
    code === 93 ||
    code === 123 ||
    code === 125
  );
}

function isHostnameChar(code: number): boolean {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 45 || code === 46;
}

function stripTrailingDots(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 46) {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}

function extractHostnameLinear(rawToken: string): string | null {
  const lower = rawToken.toLowerCase();
  const schemeIdx = lower.indexOf("://");
  const hostPart = schemeIdx >= 0 ? lower.slice(schemeIdx + 3) : lower;
  let end = hostPart.length;
  for (let i = 0; i < hostPart.length; i += 1) {
    const c = hostPart.charCodeAt(i);
    if (c === 47 || c === 63 || c === 35 || c === 92) {
      end = i;
      break;
    }
  }
  let authority = hostPart.slice(0, end);
  const atIdx = authority.lastIndexOf("@");
  if (atIdx >= 0) {
    authority = authority.slice(atIdx + 1);
  }
  const portIdx = authority.indexOf(":");
  if (portIdx >= 0) {
    authority = authority.slice(0, portIdx);
  }
  const normalized = stripTrailingDots(authority);
  if (normalized.length < 3 || !normalized.includes(".")) {
    return null;
  }
  for (let i = 0; i < normalized.length; i += 1) {
    if (!isHostnameChar(normalized.charCodeAt(i))) {
      return null;
    }
  }
  return normalized;
}

export function isDenylistedSourceRef(ref: string): boolean {
  const cleanRef = ref.replace(INVISIBLE_CHARS_RE, "");
  const len = cleanRef.length;
  let i = 0;
  while (i < len) {
    while (i < len && isTokenDelimiter(cleanRef.charCodeAt(i))) {
      i += 1;
    }
    const start = i;
    while (i < len && !isTokenDelimiter(cleanRef.charCodeAt(i))) {
      i += 1;
    }
    if (i > start) {
      const token = cleanRef.slice(start, i);
      const host = extractHostnameLinear(token);
      if (host !== null) {
        for (const blocked of GUIDE_FARM_DOMAINS) {
          if (host === blocked || host.endsWith(`.${blocked}`)) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

export function findInjectionHits(value: string): readonly string[] {
  if (value.length === 0) {
    return [];
  }
  const stripped = value.replace(INVISIBLE_CHARS_RE, "");
  const cleaned = stripped.replace(WHITESPACE_RUN_RE, " ").trim();
  const compact = stripped.replace(WHITESPACE_RUN_RE, "");
  const hits: string[] = [];
  for (const rule of INJECTION_PATTERNS) {
    const sample = rule.target === "compact" ? compact : cleaned;
    if (rule.pattern.test(sample)) {
      hits.push(rule.id);
    }
  }
  return hits;
}

function scanTextForGuardrails(
  fileName: string,
  slug: string,
  field: string,
  value: string | undefined,
  violations: CookbookCompileViolation[],
): void {
  if (value === undefined || value.length === 0) {
    return;
  }
  for (const ruleId of findInjectionHits(value)) {
    violations.push({
      file: fileName,
      slug,
      message: `Field '${field}' failed security guardrail (${ruleId}).`,
    });
  }
}

function scanTriggersForGuardrails(
  fileName: string,
  slug: string,
  triggers: ValidatableCookbookEntry["triggers"],
  violations: CookbookCompileViolation[],
): void {
  const lists: ReadonlyArray<readonly [string, readonly string[] | undefined]> = [
    ["triggers.skills", triggers.skills],
    ["triggers.items", triggers.items],
    ["triggers.passives", triggers.passives],
  ];
  for (const [label, arr] of lists) {
    if (arr === undefined) {
      continue;
    }
    for (let i = 0; i < arr.length; i += 1) {
      scanTextForGuardrails(fileName, slug, `${label}[${i}]`, arr[i], violations);
    }
  }
  const allOf = triggers.all_of;
  if (allOf !== undefined) {
    for (let c = 0; c < allOf.length; c += 1) {
      const clause = allOf[c];
      if (clause === undefined) {
        continue;
      }
      const sub: ReadonlyArray<readonly [string, readonly string[] | undefined]> = [
        [`triggers.all_of[${c}].skills`, clause.skills],
        [`triggers.all_of[${c}].items`, clause.items],
        [`triggers.all_of[${c}].passives`, clause.passives],
      ];
      for (const [label, arr] of sub) {
        if (arr === undefined) {
          continue;
        }
        for (let i = 0; i < arr.length; i += 1) {
          scanTextForGuardrails(fileName, slug, `${label}[${i}]`, arr[i], violations);
        }
      }
    }
  }
}

export function validateEntrySecurity(
  fileName: string,
  entry: ValidatableCookbookEntry,
  violations: CookbookCompileViolation[],
): void {
  const expectedFile = `${entry.slug}.md`;
  if (fileName !== expectedFile) {
    violations.push({
      file: fileName,
      slug: entry.slug,
      message: `Filename '${fileName}' must match frontmatter slug '${expectedFile}'.`,
    });
  }
  if (codepointLength(entry.summary) > SUMMARY_MAX_CHARS) {
    violations.push({
      file: fileName,
      slug: entry.slug,
      message: `summary exceeds ${SUMMARY_MAX_CHARS} chars (${codepointLength(entry.summary)}).`,
    });
  }
  if (codepointLength(entry.summary_zh) > SUMMARY_ZH_MAX_CHARS) {
    violations.push({
      file: fileName,
      slug: entry.slug,
      message: `summary_zh exceeds ${SUMMARY_ZH_MAX_CHARS} chars (${codepointLength(entry.summary_zh)}).`,
    });
  }
  if (
    entry.gate_question !== undefined &&
    codepointLength(entry.gate_question) > GATE_QUESTION_MAX_CHARS
  ) {
    violations.push({
      file: fileName,
      slug: entry.slug,
      message: `gate_question exceeds ${GATE_QUESTION_MAX_CHARS} chars.`,
    });
  }
  if (
    entry.gate_question_zh !== undefined &&
    codepointLength(entry.gate_question_zh) > GATE_QUESTION_MAX_CHARS
  ) {
    violations.push({
      file: fileName,
      slug: entry.slug,
      message: `gate_question_zh exceeds ${GATE_QUESTION_MAX_CHARS} chars.`,
    });
  }
  if (entry.severity === "gate") {
    if (entry.gate_question === undefined || entry.gate_question_zh === undefined) {
      violations.push({
        file: fileName,
        slug: entry.slug,
        message: "severity='gate' requires both gate_question and gate_question_zh.",
      });
    }
  }
  if (entry.status === "active" && !hasAnyTrigger(entry.triggers)) {
    violations.push({
      file: fileName,
      slug: entry.slug,
      message: "status='active' requires at least one non-empty trigger.",
    });
  }

  const fields: ReadonlyArray<readonly [string, string | undefined]> = [
    ["title", entry.title],
    ["title_zh", entry.title_zh],
    ["misconception", entry.misconception],
    ["misconception_zh", entry.misconception_zh],
    ["summary", entry.summary],
    ["summary_zh", entry.summary_zh],
    ["gate_question", entry.gate_question],
    ["gate_question_zh", entry.gate_question_zh],
    ["contributor", entry.contributor],
  ];
  for (const [field, value] of fields) {
    scanTextForGuardrails(fileName, entry.slug, field, value, violations);
  }
  scanTriggersForGuardrails(fileName, entry.slug, entry.triggers, violations);

  let hasAuthoritativeNonDenylisted = false;
  let hasAnyNonDenylisted = false;
  for (let i = 0; i < entry.sources.length; i += 1) {
    const src = entry.sources[i];
    if (src === undefined) {
      continue;
    }
    scanTextForGuardrails(fileName, entry.slug, `sources[${i}].ref`, src.ref, violations);
    scanTextForGuardrails(fileName, entry.slug, `sources[${i}].note`, src.note, violations);
    if (!isDenylistedSourceRef(src.ref)) {
      hasAnyNonDenylisted = true;
      if (AUTHORITATIVE_SOURCE_TYPES.has(src.type)) {
        hasAuthoritativeNonDenylisted = true;
      }
    }
  }
  const anyDenylisted = entry.sources.some((s) => isDenylistedSourceRef(s.ref));
  if (!hasAnyNonDenylisted || (anyDenylisted && !hasAuthoritativeNonDenylisted)) {
    violations.push({
      file: fileName,
      slug: entry.slug,
      message:
        "Denylisted secondary guide-farm sources cannot stand alone without an authoritative non-denylisted source.",
    });
  }
}
