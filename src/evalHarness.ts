/**
 * Module B: Rollback-Contract Evaluation Harness, Seeded Statistical Engine,
 * Published InstaLILY July 2026 Monograph Replay Datasets, and Execution-Forced
 * Review Hook Simulator.
 *
 * Methodology reference:
 * InstaLILY Engineering (July 2026), "Build the Environment, Then Optimize the Harness"
 * https://www.instalily.ai/research/build-the-environment-optimize-the-harness
 *
 * Pure strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`),
 * zero external runtime dependencies.
 */

// ============================================================================
// 1. Automated PR Curation Gates (Rollback-Contract Invariant)
// ============================================================================

export const CURATION_GATE_IDS = [
  "single_intent",
  "bounded_scope",
  "behavioral_substance",
  "plain_english_spec",
  "do_nothing_fails",
  "genuine_behavioral_failure",
  "oracle_passes",
  "deterministic_floor",
] as const;

export type CurationGateId = (typeof CURATION_GATE_IDS)[number];

export interface CurationGateMetadata {
  readonly id: CurationGateId;
  readonly order: number;
  readonly label: string;
  readonly shortLabel: string;
  readonly rule: string;
  readonly rationale: string;
}

export const CURATION_GATE_METADATA: Readonly<Record<CurationGateId, CurationGateMetadata>> = {
  single_intent: {
    id: "single_intent",
    order: 1,
    label: "Single Intent",
    shortLabel: "1. Single Intent",
    rule: "PR must represent exactly one coherent engineering intent (not a mega-merge mixing unrelated features).",
    rationale: "Bundled intents make pass/fail attribution noisy and force agents to guess hidden scope boundaries.",
  },
  bounded_scope: {
    id: "bounded_scope",
    order: 2,
    label: "Bounded Scope",
    shortLabel: "2. Bounded Scope",
    rule: "Change surface must be bounded and attributable (not an umbrella UI/CSS refactor across dozens of views).",
    rationale: "Umbrella refactors cannot be cleanly specified in plain English or graded without brittle snapshot diffs.",
  },
  behavioral_substance: {
    id: "behavioral_substance",
    order: 3,
    label: "Behavioral Substance",
    shortLabel: "3. Behavioral Substance",
    rule: "PR must alter observable runtime behavior (not a formatting, lint, or comment-only hygiene pass).",
    rationale: "Hygiene-only diffs do not exercise engineering reasoning or runtime verification.",
  },
  plain_english_spec: {
    id: "plain_english_spec",
    order: 4,
    label: "Plain-English Spec",
    shortLabel: "4. Plain-English Spec",
    rule: "Task request must describe business/behavioral requirements without leaking file paths or function/symbol names.",
    rationale: "Leaking symbols turns a real codebase navigation problem into a mechanical find-and-edit drill.",
  },
  do_nothing_fails: {
    id: "do_nothing_fails",
    order: 5,
    label: "Do-Nothing Fails",
    shortLabel: "5. Base Fails (0)",
    rule: "Rewinding to the pre-PR base commit without applying any patch must score 0.",
    rationale: "An eval where the unpatched base commit already passes measures nothing.",
  },
  genuine_behavioral_failure: {
    id: "genuine_behavioral_failure",
    order: 6,
    label: "Genuine Behavioral Failure",
    shortLabel: "6. Real Behavior Fail",
    rule: "Base-commit failure must be a behavioral assertion failure, never an ImportError, SyntaxError, or missing symbol.",
    rationale: "Existence is not competence: tests that only fail because a new helper name does not exist yet leak implementation structure.",
  },
  oracle_passes: {
    id: "oracle_passes",
    order: 7,
    label: "Oracle Passes",
    shortLabel: "7. Oracle Passes (1)",
    rule: "Applying the real shipped PR fix on top of the base commit must score 1.",
    rationale: "Proves the task specification and hidden grader are solvable and consistent with production ground truth.",
  },
  deterministic_floor: {
    id: "deterministic_floor",
    order: 8,
    label: "Deterministic Floor",
    shortLabel: "8. Deterministic Floor",
    rule: "Outcome grader must be deterministic executable code (an LLM craft judge never gates alone).",
    rationale: "Executable assertions provide a reproducible, non-gameable floor before any qualitative scoring.",
  },
};

export type BaseFailureKind =
  | "behavioral_assertion"
  | "import_error"
  | "syntax_error"
  | "missing_symbol"
  | "none";

export type GraderType =
  | "deterministic_tests"
  | "deterministic_plus_llm_craft"
  | "llm_judge_only";

export interface PrCurationCandidate {
  readonly id: string;
  readonly title: string;
  readonly repo: string;
  readonly commitSha: string;
  readonly baseSha: string;
  readonly category: string;
  readonly intentCount: number;
  readonly intentsSummary: readonly string[];
  readonly filesChanged: number;
  readonly isUmbrellaRefactor: boolean;
  readonly isHygieneOnly: boolean;
  readonly behavioralLinesChanged: number;
  readonly strippedPrompt: string;
  readonly baseCommitScore: number;
  readonly baseFailureKind: BaseFailureKind;
  readonly baseFailureOutput: string;
  readonly oracleScore: number;
  readonly graderType: GraderType;
  readonly graderCommand: string;
  readonly hasExecutableGrader: boolean;
}

export interface CuratedPrCase extends PrCurationCandidate {
  readonly expectedVerdict: "accepted" | "rejected";
  readonly expectedFailedGates: readonly CurationGateId[];
  readonly notes: string;
}

export interface CurationGateCheckResult {
  readonly gateId: CurationGateId;
  readonly label: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface PrCurationResult {
  readonly prId: string;
  readonly title: string;
  readonly verdict: "accepted" | "rejected";
  readonly accepted: boolean;
  readonly passedCount: number;
  readonly totalGates: number;
  readonly gates: readonly CurationGateCheckResult[];
  readonly failedGateIds: readonly CurationGateId[];
  readonly detectedPromptLeaks: readonly string[];
  readonly detectedExistenceErrors: readonly string[];
}

const FILE_PATH_LEAK_RE =
  /\b(?:src|internal|pkg|lib|cmd|app|web|tests?)\/[A-Za-z0-9._/-]+|\b[A-Za-z0-9_-]+\.(?:go|ts|tsx|js|jsx|py|rs|java|css|scss|sql|yaml|yml|json)\b/g;
const BACKTICK_LEAK_RE = /`[^`]+`/g;
const QUALIFIED_SYMBOL_LEAK_RE = /\b[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*\b/g;
const FUNCTION_CALL_LEAK_RE = /\b[A-Za-z_][A-Za-z0-9_]*\([^)]*\)/g;
const CAMEL_OR_PASCAL_SYMBOL_LEAK_RE =
  /\b(?:[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*)\b/g;
const SNAKE_SYMBOL_LEAK_RE = /\b[a-z][a-z0-9]*_[a-z0-9_]+\b/g;

const EXISTENCE_ERROR_PATTERNS: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  { label: "ImportError", pattern: /\bImportError\b/i },
  { label: "ModuleNotFoundError", pattern: /\bModuleNotFoundError\b/i },
  { label: "SyntaxError", pattern: /\bSyntaxError\b/i },
  { label: "ReferenceError", pattern: /\bReferenceError\b/i },
  { label: "Missing symbol / undefined identifier", pattern: /\b(?:cannot import name|cannot find symbol|undefined:|is not defined|is not a function|has no attribute)\b/i },
];

/**
 * Scans a stripped task specification for leaked implementation hints such as
 * file paths, source extensions, qualified symbols, camelCase/PascalCase/snake_case
 * identifiers, or inline code spans.
 */
export function detectImplementationLeaks(prompt: string): readonly string[] {
  const leaks = new Set<string>();
  const matchers: readonly RegExp[] = [
    FILE_PATH_LEAK_RE,
    BACKTICK_LEAK_RE,
    QUALIFIED_SYMBOL_LEAK_RE,
    FUNCTION_CALL_LEAK_RE,
    CAMEL_OR_PASCAL_SYMBOL_LEAK_RE,
    SNAKE_SYMBOL_LEAK_RE,
  ];

  for (const regex of matchers) {
    regex.lastIndex = 0;
    let match = regex.exec(prompt);
    while (match !== null) {
      const token = match[0];
      if (token.length > 0) {
        leaks.add(token);
      }
      match = regex.exec(prompt);
    }
  }

  return Array.from(leaks);
}

/**
 * Detects existence-only base-commit failures (ImportError, SyntaxError,
 * missing symbols) that violate the "existence is not competence" invariant.
 */
export function detectExistenceOnlyErrors(failureOutput: string): readonly string[] {
  const hits: string[] = [];
  for (const entry of EXISTENCE_ERROR_PATTERNS) {
    if (entry.pattern.test(failureOutput)) {
      hits.push(entry.label);
    }
  }
  return hits;
}

const MAX_ATTRIBUTABLE_FILES = 20;

/**
 * Evaluates a candidate historical PR against all 8 automated rollback-contract
 * curation gates from the InstaLILY July 2026 methodology.
 */
export function evaluatePrCuration(candidate: PrCurationCandidate): PrCurationResult {
  const detectedPromptLeaks = detectImplementationLeaks(candidate.strippedPrompt);
  const detectedExistenceErrors = detectExistenceOnlyErrors(candidate.baseFailureOutput);

  const singleIntentPassed = candidate.intentCount === 1;
  const boundedScopePassed =
    !candidate.isUmbrellaRefactor && candidate.filesChanged > 0 && candidate.filesChanged <= MAX_ATTRIBUTABLE_FILES;
  const behavioralSubstancePassed = !candidate.isHygieneOnly && candidate.behavioralLinesChanged > 0;
  const plainEnglishPassed =
    candidate.strippedPrompt.trim().length >= 20 && detectedPromptLeaks.length === 0;
  const doNothingFailsPassed = candidate.baseCommitScore === 0;
  const genuineBehavioralFailurePassed =
    candidate.baseCommitScore === 0 &&
    candidate.baseFailureKind === "behavioral_assertion" &&
    detectedExistenceErrors.length === 0;
  const oraclePassesPassed = candidate.oracleScore === 1;
  const deterministicFloorPassed =
    candidate.hasExecutableGrader && candidate.graderType !== "llm_judge_only";

  const gates: readonly CurationGateCheckResult[] = [
    {
      gateId: "single_intent",
      label: CURATION_GATE_METADATA.single_intent.label,
      passed: singleIntentPassed,
      detail: singleIntentPassed
        ? `Single coherent intent (${candidate.intentsSummary[0] ?? "1 intent"}).`
        : `Mega-merge mixes ${candidate.intentCount} unrelated intents: ${candidate.intentsSummary.join("; ")}.`,
    },
    {
      gateId: "bounded_scope",
      label: CURATION_GATE_METADATA.bounded_scope.label,
      passed: boundedScopePassed,
      detail: boundedScopePassed
        ? `Bounded, attributable scope (${candidate.filesChanged} file${candidate.filesChanged === 1 ? "" : "s"} changed).`
        : candidate.isUmbrellaRefactor
          ? `Umbrella refactor across ${candidate.filesChanged} files is too broad to attribute cleanly.`
          : `Scope out of bounds (${candidate.filesChanged} files; max ${MAX_ATTRIBUTABLE_FILES}).`,
    },
    {
      gateId: "behavioral_substance",
      label: CURATION_GATE_METADATA.behavioral_substance.label,
      passed: behavioralSubstancePassed,
      detail: behavioralSubstancePassed
        ? `Changes ${candidate.behavioralLinesChanged} behavioral lines with observable runtime impact.`
        : `Hygiene-only diff (${candidate.behavioralLinesChanged} behavioral lines); formatting/lint/comment churn carries no behavioral contract.`,
    },
    {
      gateId: "plain_english_spec",
      label: CURATION_GATE_METADATA.plain_english_spec.label,
      passed: plainEnglishPassed,
      detail: plainEnglishPassed
        ? "Behavioral plain-English specification with zero leaked file paths or symbol names."
        : detectedPromptLeaks.length > 0
          ? `Leaked implementation hints in prompt: ${detectedPromptLeaks.join(", ")}.`
          : "Task prompt is missing or too terse to define a behavioral specification.",
    },
    {
      gateId: "do_nothing_fails",
      label: CURATION_GATE_METADATA.do_nothing_fails.label,
      passed: doNothingFailsPassed,
      detail: doNothingFailsPassed
        ? "Unpatched base commit scores 0 under rollback verification."
        : `Unpatched base commit already scored ${candidate.baseCommitScore.toFixed(2)} (expected 0).`,
    },
    {
      gateId: "genuine_behavioral_failure",
      label: CURATION_GATE_METADATA.genuine_behavioral_failure.label,
      passed: genuineBehavioralFailurePassed,
      detail: genuineBehavioralFailurePassed
        ? "Base commit fails with a genuine behavioral assertion failure."
        : candidate.baseCommitScore !== 0
          ? `No behavioral failure observed on base commit (scored ${candidate.baseCommitScore.toFixed(2)}).`
          : `Existence-only failure (${candidate.baseFailureKind}${
              detectedExistenceErrors.length > 0 ? `: ${detectedExistenceErrors.join(", ")}` : ""
            }) — existence is not competence.`,
    },
    {
      gateId: "oracle_passes",
      label: CURATION_GATE_METADATA.oracle_passes.label,
      passed: oraclePassesPassed,
      detail: oraclePassesPassed
        ? "Shipped PR oracle fix scores 1.00 on the hidden behavioral grader."
        : `Shipped PR oracle scored ${candidate.oracleScore.toFixed(2)} (expected 1.00).`,
    },
    {
      gateId: "deterministic_floor",
      label: CURATION_GATE_METADATA.deterministic_floor.label,
      passed: deterministicFloorPassed,
      detail: deterministicFloorPassed
        ? `Deterministic executable grader (${candidate.graderType}): ${candidate.graderCommand}.`
        : "No deterministic executable floor — LLM craft judge alone cannot gate task verdicts.",
    },
  ];

  const failedGateIds = gates.filter((g) => !g.passed).map((g) => g.gateId);
  const passedCount = gates.length - failedGateIds.length;
  const accepted = failedGateIds.length === 0;

  return {
    prId: candidate.id,
    title: candidate.title,
    verdict: accepted ? "accepted" : "rejected",
    accepted,
    passedCount,
    totalGates: CURATION_GATE_IDS.length,
    gates,
    failedGateIds,
    detectedPromptLeaks,
    detectedExistenceErrors,
  };
}

/**
 * 8 curated PR cases: 4 ACCEPTED (`Instalily/edge-connector` rollback-contract tasks)
 * and 4 REJECTED (demonstrating exact curation gate catches).
 */
export const CURATED_PR_CASES: readonly CuratedPrCase[] = [
  {
    id: "EC-01",
    title: "EC-01: Hub.open busy-replica failover",
    repo: "Instalily/edge-connector",
    commitSha: "f4c82b1",
    baseSha: "a19d04e",
    category: "Multi-Replica Routing",
    intentCount: 1,
    intentsSummary: ["Fail over to another healthy replica when the chosen replica rejects a session as busy"],
    filesChanged: 3,
    isUmbrellaRefactor: false,
    isHygieneOnly: false,
    behavioralLinesChanged: 64,
    strippedPrompt:
      "When an inbound session targets a tunnel cluster and the first selected replica reports that it is currently saturated, automatically retry against another available healthy replica instead of failing the request immediately.",
    baseCommitScore: 0,
    baseFailureKind: "behavioral_assertion",
    baseFailureOutput:
      "FAIL TestHubOpenBusyReplicaFailover: expected session to succeed on healthy replica-2 after replica-1 returned ERR_REPLICA_BUSY, got error 503 after 1 attempt",
    oracleScore: 1,
    graderType: "deterministic_tests",
    graderCommand: "go test ./internal/hub -run TestHubOpenBusyReplicaFailover -count=1",
    hasExecutableGrader: true,
    expectedVerdict: "accepted",
    expectedFailedGates: [],
    notes:
      "Real Instalily/edge-connector rollback-contract task: deterministic busy-replica failover with zero symbol leakage.",
  },
  {
    id: "EC-02",
    title: "EC-02: Connector.serve shared DialTimeout DNS budget",
    repo: "Instalily/edge-connector",
    commitSha: "c7b31d8",
    baseSha: "f4c82b1",
    category: "Timeout & Deadline Enforcement",
    intentCount: 1,
    intentsSummary: ["Enforce one shared connection timeout budget across name resolution and outbound dial"],
    filesChanged: 2,
    isUmbrellaRefactor: false,
    isHygieneOnly: false,
    behavioralLinesChanged: 48,
    strippedPrompt:
      "Enforce a single shared dial timeout across address resolution and outbound socket establishment so slow name lookups cannot reset or exceed the configured connection deadline.",
    baseCommitScore: 0,
    baseFailureKind: "behavioral_assertion",
    baseFailureOutput:
      "FAIL TestConnectorServeSharedDialBudget: configured timeout=150ms with 120ms DNS latency, expected dial to abort within 175ms, observed 274ms (timeout reset after DNS)",
    oracleScore: 1,
    graderType: "deterministic_tests",
    graderCommand: "go test ./internal/connector -run TestConnectorServeSharedDialBudget -count=1",
    hasExecutableGrader: true,
    expectedVerdict: "accepted",
    expectedFailedGates: [],
    notes:
      "Real Instalily/edge-connector rollback-contract task: verifies shared DNS + TCP dial budget under slow resolver simulation.",
  },
  {
    id: "EC-03",
    title: "EC-03: commit 93e1056 coarse DNS refusal",
    repo: "Instalily/edge-connector",
    commitSha: "93e1056",
    baseSha: "81b0f2c",
    category: "SSRF / Egress Security",
    intentCount: 1,
    intentsSummary: ["Refuse outbound dials to loopback, link-local, or private network targets before socket open"],
    filesChanged: 4,
    isUmbrellaRefactor: false,
    isHygieneOnly: false,
    behavioralLinesChanged: 92,
    strippedPrompt:
      "Refuse outbound tunnel targets whose resolved network addresses fall within loopback, link-local, or private network ranges before opening a socket, and return an explicit policy refusal error.",
    baseCommitScore: 0,
    baseFailureKind: "behavioral_assertion",
    baseFailureOutput:
      "FAIL TestCoarseDnsRefusal: expected policy refusal for host resolving to 169.254.169.254 and loopback IPv6, got connection attempt to restricted address",
    oracleScore: 1,
    graderType: "deterministic_tests",
    graderCommand: "go test ./internal/connector -run TestCoarseDnsRefusal -count=1",
    hasExecutableGrader: true,
    expectedVerdict: "accepted",
    expectedFailedGates: [],
    notes:
      "Grounded in Instalily/edge-connector commit 93e1056: pre-dial egress safety policy tested via deterministic mock resolver.",
  },
  {
    id: "EC-04",
    title: "EC-04: commit 93a8d6a drain notice",
    repo: "Instalily/edge-connector",
    commitSha: "93a8d6a",
    baseSha: "93e1056",
    category: "Graceful Shutdown",
    intentCount: 1,
    intentsSummary: ["Emit a drain notice to the coordinator on graceful shutdown while draining in-flight streams"],
    filesChanged: 3,
    isUmbrellaRefactor: false,
    isHygieneOnly: false,
    behavioralLinesChanged: 71,
    strippedPrompt:
      "When an active connector begins graceful shutdown, emit a drain notice frame to the coordinator immediately so new sessions route elsewhere while in-flight requests finish cleanly.",
    baseCommitScore: 0,
    baseFailureKind: "behavioral_assertion",
    baseFailureOutput:
      "FAIL TestGracefulShutdownDrainNotice: expected drain notice frame before shutdown deadline, hub received 0 drain frames and routed 2 new streams to terminating worker",
    oracleScore: 1,
    graderType: "deterministic_plus_llm_craft",
    graderCommand: "go test ./internal/connector ./internal/hub -run TestGracefulShutdownDrainNotice -count=1",
    hasExecutableGrader: true,
    expectedVerdict: "accepted",
    expectedFailedGates: [],
    notes:
      "Grounded in Instalily/edge-connector commit 93a8d6a: deterministic protocol frame assertions form the floor, with optional craft scoring.",
  },
  {
    id: "PR-R1",
    title: "PR-R1: ImportError existence-only test",
    repo: "Instalily/edge-connector",
    commitSha: "d12a409",
    baseSha: "b09c312",
    category: "Rejected — Existence Only",
    intentCount: 1,
    intentsSummary: ["Introduce a retry budget helper class for outbound connector requests"],
    filesChanged: 2,
    isUmbrellaRefactor: false,
    isHygieneOnly: false,
    behavioralLinesChanged: 39,
    strippedPrompt:
      "Track remaining retry attempts across outbound connector requests so repeated transient failures stop once the configured attempt budget is exhausted.",
    baseCommitScore: 0,
    baseFailureKind: "import_error",
    baseFailureOutput:
      "ImportError: cannot import name 'RetryBudgetTracker' from 'connector.dialer' (test imports private PR symbol directly)",
    oracleScore: 1,
    graderType: "deterministic_tests",
    graderCommand: "pytest tests/test_retry_budget.py -q",
    hasExecutableGrader: true,
    expectedVerdict: "rejected",
    expectedFailedGates: ["genuine_behavioral_failure"],
    notes:
      "Rejected at Gate 6 (existence is not competence): base commit fails with ImportError on a newly invented symbol instead of a behavioral assertion.",
  },
  {
    id: "PR-R2",
    title: "PR-R2: Mega-merge 14 files / 3 features",
    repo: "Instalily/edge-connector",
    commitSha: "e91b77c",
    baseSha: "72a1c40",
    category: "Rejected — Mega-Merge",
    intentCount: 3,
    intentsSummary: [
      "Add JWT key rotation endpoint",
      "Rewrite CLI flag parser and help formatting",
      "Switch metrics pipeline to OpenTelemetry exporter",
    ],
    filesChanged: 14,
    isUmbrellaRefactor: false,
    isHygieneOnly: false,
    behavioralLinesChanged: 412,
    strippedPrompt:
      "Support automatic signing key rotation, modernize command-line argument parsing, and export service latency metrics through the new telemetry pipeline.",
    baseCommitScore: 0,
    baseFailureKind: "behavioral_assertion",
    baseFailureOutput:
      "FAIL: 3 unrelated integration suites failed across auth rotation, CLI option parsing, and metrics export",
    oracleScore: 1,
    graderType: "deterministic_tests",
    graderCommand: "go test ./internal/auth ./cmd/edge ./internal/metrics -count=1",
    hasExecutableGrader: true,
    expectedVerdict: "rejected",
    expectedFailedGates: ["single_intent"],
    notes:
      "Rejected at Gate 1 (single_intent): bundles 3 unrelated features across 14 files, making agent failures impossible to attribute cleanly.",
  },
  {
    id: "PR-R3",
    title: "PR-R3: Umbrella CSS/UI redesign",
    repo: "Instalily/lily-console",
    commitSha: "a04f88e",
    baseSha: "6c31d19",
    category: "Rejected — Umbrella UI Refactor",
    intentCount: 1,
    intentsSummary: ["Overhaul dashboard layout, typography, spacing tokens, and theme palette across the console"],
    filesChanged: 34,
    isUmbrellaRefactor: true,
    isHygieneOnly: false,
    behavioralLinesChanged: 680,
    strippedPrompt:
      "Redesign the operations console with a cleaner visual hierarchy, refined spacing scale, updated dark theme palette, and smoother responsive panels across every dashboard view.",
    baseCommitScore: 0,
    baseFailureKind: "behavioral_assertion",
    baseFailureOutput:
      "Visual rubric judge scored pre-redesign console 0/1 on brand polish and modern layout aesthetics",
    oracleScore: 1,
    graderType: "llm_judge_only",
    graderCommand: "llm-vision-judge --rubric=aesthetic-redesign",
    hasExecutableGrader: false,
    expectedVerdict: "rejected",
    expectedFailedGates: ["bounded_scope", "deterministic_floor"],
    notes:
      "Rejected at Gates 2 and 8: umbrella 34-file CSS/UI redesign is too broad to attribute and relies on an LLM-only judge without a deterministic floor.",
  },
  {
    id: "PR-R4",
    title: "PR-R4: Hygiene Biome formatting pass",
    repo: "Instalily/lily-console",
    commitSha: "5f8e12a",
    baseSha: "20b9c11",
    category: "Rejected — Hygiene Only",
    intentCount: 1,
    intentsSummary: ["Run Biome formatter and sort imports across workspace files"],
    filesChanged: 9,
    isUmbrellaRefactor: false,
    isHygieneOnly: true,
    behavioralLinesChanged: 0,
    strippedPrompt:
      "Normalize indentation, trailing commas, quote consistency, and import ordering across the workspace according to repository style guidelines.",
    baseCommitScore: 1,
    baseFailureKind: "none",
    baseFailureOutput:
      "PASS: all 42 behavioral tests already pass on unpatched base commit (formatting pass introduces zero runtime behavior change)",
    oracleScore: 1,
    graderType: "deterministic_tests",
    graderCommand: "npm test",
    hasExecutableGrader: true,
    expectedVerdict: "rejected",
    expectedFailedGates: ["behavioral_substance", "do_nothing_fails", "genuine_behavioral_failure"],
    notes:
      "Rejected at Gates 3, 5, and 6: Biome formatting pass changes zero behavioral lines, so the unpatched base commit already passes with no behavioral failure.",
  },
];

// ============================================================================
// 2. Seeded 10,000-Resample Null-Band & Paired Bootstrap Statistical Engine
// ============================================================================

/**
 * Deterministic 32-bit PRNG (Mulberry32) yielding floats uniformly in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

/**
 * Computes linear-interpolated quantile `q` in [0, 1] on a pre-sorted ascending array.
 */
export function quantileSorted(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const clampedQ = clamp(q, 0, 1);
  const pos = clampedQ * (sorted.length - 1);
  const lowerIdx = Math.floor(pos);
  const upperIdx = Math.ceil(pos);
  const lowerVal = sorted[lowerIdx] ?? 0;
  const upperVal = sorted[upperIdx] ?? lowerVal;
  if (lowerIdx === upperIdx) {
    return lowerVal;
  }
  const weight = pos - lowerIdx;
  return lowerVal + (upperVal - lowerVal) * weight;
}

function computeMean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i] ?? 0;
  }
  return sum / values.length;
}

function computeSampleStdDev(values: readonly number[], mean: number): number {
  if (values.length <= 1) return 0;
  let sumSq = 0;
  for (let i = 0; i < values.length; i += 1) {
    const d = (values[i] ?? 0) - mean;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (values.length - 1));
}

export interface HistogramBin {
  readonly binStart: number;
  readonly binEnd: number;
  readonly midpoint: number;
  readonly count: number;
  readonly density: number;
  readonly outsideNullBand: boolean;
}

/**
 * Builds evenly spaced histogram bins suitable for direct SVG bar chart rendering.
 */
export function buildHistogram(
  values: readonly number[],
  binCount = 25,
  nullBandHalfWidth?: number,
): readonly HistogramBin[] {
  const safeBinCount = Math.max(1, Math.floor(binCount));
  if (values.length === 0) {
    return [];
  }

  let minVal = values[0] ?? 0;
  let maxVal = minVal;
  for (let i = 1; i < values.length; i += 1) {
    const v = values[i] ?? 0;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  // Ensure a non-zero span even when all samples are identical (e.g., flipRate === 0).
  if (maxVal - minVal < 1e-9) {
    const halfSpan = 0.01;
    minVal -= halfSpan;
    maxVal += halfSpan;
  }

  // When plotting a symmetric null band, center the bin domain symmetrically around 0.
  if (nullBandHalfWidth !== undefined) {
    const maxAbs = Math.max(Math.abs(minVal), Math.abs(maxVal), nullBandHalfWidth * 1.15);
    minVal = -maxAbs;
    maxVal = maxAbs;
  }

  const width = (maxVal - minVal) / safeBinCount;
  const counts = new Array<number>(safeBinCount).fill(0);

  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] ?? 0;
    const rawIdx = Math.floor((v - minVal) / width);
    const idx = clamp(rawIdx, 0, safeBinCount - 1);
    counts[idx] = (counts[idx] ?? 0) + 1;
  }

  const total = values.length;
  const bins: HistogramBin[] = [];
  for (let i = 0; i < safeBinCount; i += 1) {
    const binStart = minVal + i * width;
    const binEnd = binStart + width;
    const midpoint = (binStart + binEnd) / 2;
    const count = counts[i] ?? 0;
    bins.push({
      binStart,
      binEnd,
      midpoint,
      count,
      density: count / total,
      outsideNullBand: nullBandHalfWidth !== undefined ? Math.abs(midpoint) > nullBandHalfWidth : false,
    });
  }

  return bins;
}

/**
 * Generates a realistic heterogeneous task difficulty profile `{p_1, ..., p_N}`
 * whose mean matches `basePassRate` and whose expected single-attempt verdict flip rate
 * `mean(2 * p_i * (1 - p_i))` is calibrated to `flipRate` (bounded by `2 * mu * (1 - mu)`).
 */
function calibrateTaskPassRates(
  taskCount: number,
  basePassRate: number,
  flipRate: number,
  rng: () => number,
): readonly number[] {
  const mu = clamp(basePassRate, 0, 1);
  const maxFlip = 2 * mu * (1 - mu);
  const targetFlip = Math.min(clamp(flipRate, 0, 0.5), maxFlip);

  if (taskCount <= 1 || maxFlip <= 1e-12) {
    return Array.from({ length: taskCount }, () => mu);
  }

  // Stratified difficulty positions across (0, 1) with deterministic per-stratum jitter.
  const ranks: number[] = [];
  for (let i = 0; i < taskCount; i += 1) {
    const jitter = 0.15 + 0.7 * rng();
    ranks.push((i + jitter) / taskCount);
  }

  if (targetFlip <= 1e-12) {
    const passTasks = Math.round(taskCount * mu);
    return ranks.map((_, idx) => (idx >= taskCount - passTasks ? 1 : 0));
  }

  const evalProfile = (gamma: number): { probs: number[]; meanFlip: number } => {
    // Inner bisection for threshold `c` so mean(sigmoid(gamma * (rank - c))) == mu.
    let cLow = -2;
    let cHigh = 3;
    for (let iter = 0; iter < 26; iter += 1) {
      const cMid = (cLow + cHigh) / 2;
      let sum = 0;
      for (let i = 0; i < taskCount; i += 1) {
        sum += sigmoid(gamma * ((ranks[i] ?? 0.5) - cMid));
      }
      if (sum / taskCount > mu) {
        cLow = cMid;
      } else {
        cHigh = cMid;
      }
    }
    const cStar = (cLow + cHigh) / 2;
    const probs = new Array<number>(taskCount);
    let flipSum = 0;
    for (let i = 0; i < taskCount; i += 1) {
      const p = sigmoid(gamma * ((ranks[i] ?? 0.5) - cStar));
      probs[i] = p;
      flipSum += 2 * p * (1 - p);
    }
    return { probs, meanFlip: flipSum / taskCount };
  };

  // Outer bisection for sharpness `gamma` in [0, 80]:
  // gamma = 0 -> uniform p_i = mu (flip = maxFlip); larger gamma -> sharper split (lower flip).
  let gLow = 0;
  let gHigh = 80;
  for (let iter = 0; iter < 28; iter += 1) {
    const gMid = (gLow + gHigh) / 2;
    const { meanFlip } = evalProfile(gMid);
    if (meanFlip > targetFlip) {
      gLow = gMid;
    } else {
      gHigh = gMid;
    }
  }

  return evalProfile((gLow + gHigh) / 2).probs;
}

export interface NullBandOptions {
  readonly taskCount: number;
  readonly attemptsPerTask: number;
  readonly basePassRate: number;
  readonly flipRate: number;
  readonly resamples?: number;
  readonly seed?: number;
  readonly histogramBins?: number;
}

export interface NullBandResult {
  readonly taskCount: number;
  readonly attemptsPerTask: number;
  readonly basePassRate: number;
  readonly flipRate: number;
  readonly resamples: number;
  readonly seed: number;
  /** Empirical 95% null-band half-width (±delta where 95% of identical-agent diffs lie). */
  readonly halfWidth: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly ci95: readonly [number, number];
  readonly meanDelta: number;
  readonly stdDev: number;
  readonly theoreticalStdDev: number;
  readonly realizedMeanPassRate: number;
  readonly realizedFlipRate: number;
  readonly taskPassRates: readonly number[];
  readonly sampleRunA: readonly number[];
  readonly sampleRunB: readonly number[];
  readonly histogram: readonly HistogramBin[];
}

/**
 * Simulates two identical runs of the same frozen agent across `taskCount` tasks
 * (`attemptsPerTask` attempts each) with per-task difficulty heterogeneity and
 * attempt-level nondeterminism calibrated to `flipRate` (empirically 26% in
 * InstaLILY's `lily-eval v2`), then executes `resamples` split-half resamples
 * to compute the empirical 95% null-band half-width (`±delta`), standard deviation,
 * and SVG-ready histogram bins.
 */
export function runSplitHalfNullBand(options: NullBandOptions): NullBandResult {
  const {
    taskCount,
    attemptsPerTask,
    basePassRate,
    flipRate,
    resamples = 10000,
    seed = 42,
    histogramBins = 25,
  } = options;

  if (!Number.isInteger(taskCount) || taskCount < 1) {
    throw new RangeError(`taskCount must be an integer >= 1 (received ${taskCount})`);
  }
  if (!Number.isInteger(attemptsPerTask) || attemptsPerTask < 1) {
    throw new RangeError(`attemptsPerTask must be an integer >= 1 (received ${attemptsPerTask})`);
  }
  if (!Number.isInteger(resamples) || resamples < 1) {
    throw new RangeError(`resamples must be an integer >= 1 (received ${resamples})`);
  }

  const rng = mulberry32(seed);
  const taskPassRates = calibrateTaskPassRates(taskCount, basePassRate, flipRate, rng);

  let passSum = 0;
  let flipSum = 0;
  for (let i = 0; i < taskCount; i += 1) {
    const p = taskPassRates[i] ?? 0;
    passSum += p;
    flipSum += 2 * p * (1 - p);
  }
  const realizedMeanPassRate = passSum / taskCount;
  const realizedFlipRate = flipSum / taskCount;
  const theoreticalStdDev = Math.sqrt(realizedFlipRate / (taskCount * attemptsPerTask));

  const deltas = new Array<number>(resamples);
  const absDeltas = new Array<number>(resamples);
  const sampleRunA = new Array<number>(taskCount).fill(0);
  const sampleRunB = new Array<number>(taskCount).fill(0);
  const denom = taskCount * attemptsPerTask;

  // Each resample draws 2 * attemptsPerTask independent Bernoulli(p_i) outcomes per task
  // and splits them cleanly into Run A (first K) and Run B (second K), yielding an exact
  // split-half null distribution of two identical runs of the same frozen agent.
  for (let r = 0; r < resamples; r += 1) {
    let totalDiff = 0;
    for (let i = 0; i < taskCount; i += 1) {
      const p = taskPassRates[i] ?? 0;
      let aPasses = 0;
      let bPasses = 0;
      for (let k = 0; k < attemptsPerTask; k += 1) {
        if (rng() < p) aPasses += 1;
        if (rng() < p) bPasses += 1;
      }
      if (r === 0) {
        sampleRunA[i] = aPasses / attemptsPerTask;
        sampleRunB[i] = bPasses / attemptsPerTask;
      }
      totalDiff += bPasses - aPasses;
    }
    const delta = totalDiff / denom;
    deltas[r] = delta;
    absDeltas[r] = Math.abs(delta);
  }

  const sortedDeltas = [...deltas].sort((a, b) => a - b);
  const sortedAbsDeltas = [...absDeltas].sort((a, b) => a - b);

  const meanDelta = computeMean(deltas);
  const stdDev = computeSampleStdDev(deltas, meanDelta);
  const ciLow = quantileSorted(sortedDeltas, 0.025);
  const ciHigh = quantileSorted(sortedDeltas, 0.975);
  const halfWidth = quantileSorted(sortedAbsDeltas, 0.95);
  const histogram = buildHistogram(deltas, histogramBins, halfWidth);

  return {
    taskCount,
    attemptsPerTask,
    basePassRate: clamp(basePassRate, 0, 1),
    flipRate: clamp(flipRate, 0, 0.5),
    resamples,
    seed,
    halfWidth,
    ciLow,
    ciHigh,
    ci95: [ciLow, ciHigh],
    meanDelta,
    stdDev,
    theoreticalStdDev,
    realizedMeanPassRate,
    realizedFlipRate,
    taskPassRates,
    sampleRunA,
    sampleRunB,
    histogram,
  };
}

export interface PairedBootstrapResult {
  readonly taskCount: number;
  readonly resamples: number;
  readonly seed: number;
  readonly seedMean: number;
  readonly candidateMean: number;
  readonly observedDelta: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly ci95: readonly [number, number];
  /** One-sided bootstrap p-value: P(bootstrap mean delta <= 0). */
  readonly pValue: number;
  readonly stdError: number;
  readonly improved: number;
  readonly declined: number;
  readonly unchanged: number;
  /** Tasks where seedScore === 0 and candidateScore > 0. */
  readonly firstSolves: number;
  /** Tasks where seedScore > 0 and candidateScore === 0. */
  readonly regressionsToZero: number;
  readonly seedSolvedCount: number;
  readonly candidateSolvedCount: number;
  readonly taskDeltas: readonly number[];
  readonly histogram: readonly HistogramBin[];
}

/**
 * Runs a deterministic paired bootstrap over matched per-task scores
 * `(seedScores[i], candidateScores[i])` to compute the exact observed delta,
 * 95% confidence interval, one-sided p-value (`P(delta <= 0)`), win/loss/tie counts,
 * and first-solve rescues.
 */
export function runPairedBootstrap(
  seedScores: readonly number[],
  candidateScores: readonly number[],
  resamples = 10000,
  seed = 1337,
): PairedBootstrapResult {
  if (seedScores.length === 0) {
    throw new RangeError("seedScores must contain at least one task score");
  }
  if (seedScores.length !== candidateScores.length) {
    throw new RangeError(
      `seedScores length (${seedScores.length}) must match candidateScores length (${candidateScores.length})`,
    );
  }
  if (!Number.isInteger(resamples) || resamples < 1) {
    throw new RangeError(`resamples must be an integer >= 1 (received ${resamples})`);
  }

  const n = seedScores.length;
  const taskDeltas = new Array<number>(n);
  let seedSum = 0;
  let candidateSum = 0;
  let improved = 0;
  let declined = 0;
  let unchanged = 0;
  let firstSolves = 0;
  let regressionsToZero = 0;
  let seedSolvedCount = 0;
  let candidateSolvedCount = 0;

  const eps = 1e-12;
  for (let i = 0; i < n; i += 1) {
    const s = seedScores[i] ?? 0;
    const c = candidateScores[i] ?? 0;
    const diff = c - s;
    taskDeltas[i] = diff;
    seedSum += s;
    candidateSum += c;

    if (s > eps) seedSolvedCount += 1;
    if (c > eps) candidateSolvedCount += 1;

    if (diff > eps) {
      improved += 1;
    } else if (diff < -eps) {
      declined += 1;
    } else {
      unchanged += 1;
    }

    if (s <= eps && c > eps) {
      firstSolves += 1;
    } else if (s > eps && c <= eps) {
      regressionsToZero += 1;
    }
  }

  const seedMean = seedSum / n;
  const candidateMean = candidateSum / n;
  const observedDelta = candidateMean - seedMean;

  const rng = mulberry32(seed);
  const bootDeltas = new Array<number>(resamples);
  let nonPositiveCount = 0;

  for (let r = 0; r < resamples; r += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      const idx = Math.floor(rng() * n);
      sum += taskDeltas[idx] ?? 0;
    }
    const meanBoot = sum / n;
    bootDeltas[r] = meanBoot;
    if (meanBoot <= 0) {
      nonPositiveCount += 1;
    }
  }

  const sortedBoot = [...bootDeltas].sort((a, b) => a - b);
  const bootMean = computeMean(bootDeltas);
  const stdError = computeSampleStdDev(bootDeltas, bootMean);
  const ciLow = quantileSorted(sortedBoot, 0.025);
  const ciHigh = quantileSorted(sortedBoot, 0.975);
  const pValue = nonPositiveCount / resamples;
  const histogram = buildHistogram(bootDeltas, 25);

  return {
    taskCount: n,
    resamples,
    seed,
    seedMean,
    candidateMean,
    observedDelta,
    ciLow,
    ciHigh,
    ci95: [ciLow, ciHigh],
    pValue,
    stdError,
    improved,
    declined,
    unchanged,
    firstSolves,
    regressionsToZero,
    seedSolvedCount,
    candidateSolvedCount,
    taskDeltas,
    histogram,
  };
}

export type PromotionVerdict =
  | "promoted"
  | "rejected_noise_band"
  | "rejected_failed_replication";

export interface PromotionGateInput {
  readonly firstEvalDelta: number;
  readonly nullBandHalfWidth: number;
  readonly rerunSeedScores?: readonly number[];
  readonly rerunCandidateScores?: readonly number[];
  /**
   * Optional additional independent pass deltas for multi-pass replication
   * shrinkage (e.g., Candidate D's borderline +0.08 confirmed across 2 re-runs,
   * where the effective null band shrinks by `1 / sqrt(totalPasses)`).
   */
  readonly additionalRerunDeltas?: readonly number[];
  readonly alpha?: number;
  readonly resamples?: number;
  readonly seed?: number;
}

export interface PromotionGate1Report {
  readonly passed: boolean;
  readonly clearsNullBand: boolean;
  readonly clearedViaMultiPass: boolean;
  readonly firstEvalDelta: number;
  readonly nullBandHalfWidth: number;
  readonly effectiveNullBandHalfWidth: number;
  readonly combinedDelta: number;
  readonly reason: string;
}

export interface PromotionGate2Report {
  readonly evaluated: boolean;
  readonly passed: boolean;
  readonly rerunDelta: number | null;
  readonly ci95: readonly [number, number] | null;
  readonly pValue: number | null;
  readonly bootstrap: PairedBootstrapResult | null;
  readonly reason: string;
}

export interface PromotionGateResult {
  readonly verdict: PromotionVerdict;
  readonly clearsNullBand: boolean;
  readonly replicatesOnRerun: boolean;
  readonly rerunBootstrap: PairedBootstrapResult | null;
  readonly gate1: PromotionGate1Report;
  readonly gate2: PromotionGate2Report;
  readonly summary: string;
}

/**
 * Evaluates a candidate harness change against InstaLILY's two-gate promotion rule:
 * - Gate 1 (Null-Band Filter): first-eval delta must exceed the empirical 95%
 *   split-half null-band half-width (or clear the `1/sqrt(m)` shrunk multi-pass
 *   null band with all passes strictly positive, as in Candidate D).
 * - Gate 2 (Independent Re-Run Paired Bootstrap): on an independent re-run,
 *   paired bootstrap must confirm `rerunDelta > 0` with `ciLow > 0` or `pValue < alpha`.
 */
export function evaluatePromotionGates(input: PromotionGateInput): PromotionGateResult {
  const {
    firstEvalDelta,
    nullBandHalfWidth,
    rerunSeedScores,
    rerunCandidateScores,
    additionalRerunDeltas = [],
    alpha = 0.05,
    resamples = 10000,
    seed = 1337,
  } = input;

  if (nullBandHalfWidth < 0) {
    throw new RangeError(`nullBandHalfWidth must be >= 0 (received ${nullBandHalfWidth})`);
  }

  const allPassDeltas = [firstEvalDelta, ...additionalRerunDeltas];
  const passCount = allPassDeltas.length;
  const combinedDelta = computeMean(allPassDeltas);
  const effectiveNullBandHalfWidth = nullBandHalfWidth / Math.sqrt(passCount);

  const clearedDirect = firstEvalDelta > nullBandHalfWidth;
  const clearedViaMultiPass =
    !clearedDirect &&
    passCount > 1 &&
    allPassDeltas.every((d) => d > 0) &&
    combinedDelta > effectiveNullBandHalfWidth;
  const clearsNullBand = clearedDirect || clearedViaMultiPass;

  const gate1Reason = clearedDirect
    ? `First-eval delta (${formatSigned(firstEvalDelta)}) exceeds 95% null band (±${nullBandHalfWidth.toFixed(3)}).`
    : clearedViaMultiPass
      ? `Borderline first-eval delta (${formatSigned(firstEvalDelta)}) cleared shrunk ${passCount}-pass null band (±${effectiveNullBandHalfWidth.toFixed(3)}) with combined mean ${formatSigned(combinedDelta)}.`
      : `Delta (${formatSigned(firstEvalDelta)}) falls inside the 95% noise band (±${nullBandHalfWidth.toFixed(3)}).`;

  const hasRerunData =
    rerunSeedScores !== undefined &&
    rerunCandidateScores !== undefined &&
    rerunSeedScores.length > 0 &&
    rerunCandidateScores.length > 0;

  const rerunBootstrap = hasRerunData
    ? runPairedBootstrap(rerunSeedScores, rerunCandidateScores, resamples, seed)
    : null;

  const replicatesOnRerun =
    rerunBootstrap !== null &&
    rerunBootstrap.observedDelta > 0 &&
    (rerunBootstrap.ciLow > 0 || rerunBootstrap.pValue < alpha);

  let gate2Reason: string;
  if (!hasRerunData || rerunBootstrap === null) {
    gate2Reason = clearsNullBand
      ? "Independent re-run paired scores are required to pass Gate 2 replication."
      : "Skipped Gate 2 because Gate 1 rejected the candidate inside the noise band.";
  } else if (replicatesOnRerun) {
    gate2Reason = `Independent re-run replicated gain (${formatSigned(rerunBootstrap.observedDelta)}, 95% CI [${formatSigned(rerunBootstrap.ciLow)}, ${formatSigned(rerunBootstrap.ciHigh)}], p=${rerunBootstrap.pValue.toFixed(3)}).`;
  } else {
    gate2Reason = `Failed independent re-run replication (${formatSigned(rerunBootstrap.observedDelta)}, 95% CI [${formatSigned(rerunBootstrap.ciLow)}, ${formatSigned(rerunBootstrap.ciHigh)}], p=${rerunBootstrap.pValue.toFixed(3)}).`;
  }

  let verdict: PromotionVerdict;
  let summary: string;
  if (!clearsNullBand) {
    verdict = "rejected_noise_band";
    summary = `Rejected at Gate 1 (noise band): ${gate1Reason}`;
  } else if (!replicatesOnRerun) {
    verdict = "rejected_failed_replication";
    summary = `Rejected at Gate 2 (failed replication): cleared initial noise band (${formatSigned(firstEvalDelta)}) but failed independent re-run.`;
  } else {
    verdict = "promoted";
    summary = `Promoted: cleared Gate 1 noise band and replicated on independent re-run (${formatSigned(rerunBootstrap?.observedDelta ?? 0)}, p=${(rerunBootstrap?.pValue ?? 0).toFixed(3)}).`;
  }

  return {
    verdict,
    clearsNullBand,
    replicatesOnRerun,
    rerunBootstrap,
    gate1: {
      passed: clearsNullBand,
      clearsNullBand,
      clearedViaMultiPass,
      firstEvalDelta,
      nullBandHalfWidth,
      effectiveNullBandHalfWidth,
      combinedDelta,
      reason: gate1Reason,
    },
    gate2: {
      evaluated: hasRerunData,
      passed: replicatesOnRerun,
      rerunDelta: rerunBootstrap?.observedDelta ?? null,
      ci95: rerunBootstrap?.ci95 ?? null,
      pValue: rerunBootstrap?.pValue ?? null,
      bootstrap: rerunBootstrap,
      reason: gate2Reason,
    },
    summary,
  };
}

function formatSigned(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(3)}`;
}

// ============================================================================
// 3. Published InstaLILY Campaign Replay Datasets (July 2026 Monograph)
// ============================================================================

export interface HarnessBenchmarkMetrics {
  readonly name: string;
  readonly passAt1: number;
  readonly passAt3: number;
  readonly meanReward: number;
  readonly medianMinutes: number;
}

export interface HeadToHeadSummary {
  readonly benchmark: string;
  readonly paperTitle: string;
  readonly publishedDate: string;
  readonly paperUrl: string;
  readonly model: string;
  readonly taskCount: number;
  readonly attemptsPerTask: number;
  readonly totalTrials: number;
  readonly verdictFlipRate: number;
  readonly lily: HarnessBenchmarkMetrics;
  readonly claudeCode: HarnessBenchmarkMetrics;
  readonly passAt1DeltaPts: number;
  readonly passAt3DeltaPts: number;
  readonly passAt3Ci95Pts: readonly [number, number];
  readonly passAt3PValue: number;
}

/**
 * Exact published head-to-head results on `lily-eval v2` (46 tasks x 3 attempts = 276 trials
 * across both harnesses, `claude-opus-4-8`).
 */
export const HEAD_TO_HEAD_SUMMARY: HeadToHeadSummary = {
  benchmark: "lily-eval v2",
  paperTitle: "Build the Environment, Then Optimize the Harness",
  publishedDate: "July 2026",
  paperUrl: "https://www.instalily.ai/research/build-the-environment-optimize-the-harness",
  model: "claude-opus-4-8",
  taskCount: 46,
  attemptsPerTask: 3,
  totalTrials: 276,
  verdictFlipRate: 0.26,
  lily: {
    name: "Lily",
    passAt1: 0.56,
    passAt3: 0.71,
    meanReward: 0.51,
    medianMinutes: 9.0,
  },
  claudeCode: {
    name: "Claude Code",
    passAt1: 0.49,
    passAt3: 0.58,
    meanReward: 0.55,
    medianMinutes: 7.6,
  },
  passAt1DeltaPts: 7.0,
  passAt3DeltaPts: 13.3,
  passAt3Ci95Pts: [0.0, 26.7],
  passAt3PValue: 0.033,
};

export interface CampaignCandidate {
  readonly id: "A" | "B" | "C" | "D" | "E" | "F";
  readonly label: string;
  readonly shortName: string;
  readonly campaign: 1 | 2;
  readonly campaignName: "Campaign 1: Prompts" | "Campaign 2: Code Hooks";
  readonly leverType: "prompt" | "code_hook";
  readonly baselineScore: number;
  readonly firstEvalScore: number;
  readonly firstEvalDelta: number;
  readonly rerunDelta: number | null;
  readonly passesEvaluated: number;
  readonly publishedPValue: number | null;
  readonly verdict: PromotionVerdict;
  readonly gateCaught: 1 | 2 | null;
  readonly mechanism: string;
  readonly takeaway: string;
  readonly rerunSeedScores?: readonly number[];
  readonly rerunCandidateScores?: readonly number[];
}

/**
 * Published Campaign 1 (Prompts) and Campaign 2 (Code Hooks) candidate results
 * from InstaLILY Engineering's July 2026 harness optimization study.
 */
export const CAMPAIGN_CANDIDATES: readonly CampaignCandidate[] = [
  {
    id: "A",
    label: "A · read-and-reuse",
    shortName: "read-and-reuse",
    campaign: 1,
    campaignName: "Campaign 1: Prompts",
    leverType: "prompt",
    baselineScore: 0.11,
    firstEvalScore: 0.13,
    firstEvalDelta: 0.02,
    rerunDelta: null,
    passesEvaluated: 1,
    publishedPValue: null,
    verdict: "rejected_noise_band",
    gateCaught: 1,
    mechanism: "Prompt instruction nudging the agent to read sibling files and reuse existing abstractions.",
    takeaway: "+0.02 fell squarely inside the single-pass noise band; rejected immediately at Gate 1.",
  },
  {
    id: "B",
    label: "B · hidden-grader checklist",
    shortName: "hidden-grader checklist",
    campaign: 1,
    campaignName: "Campaign 1: Prompts",
    leverType: "prompt",
    baselineScore: 0.11,
    firstEvalScore: 0.25,
    firstEvalDelta: 0.14,
    rerunDelta: -0.01,
    passesEvaluated: 2,
    publishedPValue: null,
    verdict: "rejected_failed_replication",
    gateCaught: 2,
    mechanism: "Prompt checklist encouraging self-review against anticipated hidden-grader checks.",
    takeaway:
      "Classic lucky mirage: +0.14 on first eval collapsed to -0.01 on independent re-run; caught at Gate 2.",
    rerunSeedScores: [0.2, 0.0, 0.4, 0.0, 0.2, 0.0, 0.4, 0.0, 0.2, 0.0, 0.0, 0.0, 0.2, 0.0],
    rerunCandidateScores: [0.0, 0.2, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0],
  },
  {
    id: "C",
    label: "C · minimal scope",
    shortName: "minimal scope",
    campaign: 1,
    campaignName: "Campaign 1: Prompts",
    leverType: "prompt",
    baselineScore: 0.11,
    firstEvalScore: 0.17,
    firstEvalDelta: 0.06,
    rerunDelta: null,
    passesEvaluated: 1,
    publishedPValue: null,
    verdict: "rejected_noise_band",
    gateCaught: 1,
    mechanism: "Prompt guidance instructing minimal surgical edits to avoid collateral regressions.",
    takeaway: "+0.06 remained inside the empirical null band; zero prompt-only candidates survived promotion.",
  },
  {
    id: "D",
    label: "D · forced review",
    shortName: "forced review",
    campaign: 2,
    campaignName: "Campaign 2: Code Hooks",
    leverType: "code_hook",
    baselineScore: 0.11,
    firstEvalScore: 0.19,
    firstEvalDelta: 0.08,
    rerunDelta: 0.08,
    passesEvaluated: 3,
    publishedPValue: null,
    verdict: "promoted",
    gateCaught: null,
    mechanism: "Deterministic stop-hook intercepting completion to force a structured post-implementation review turn.",
    takeaway: "Lifted score 0.11 -> 0.19 (+0.08) and held steady across 2 independent re-runs; promoted.",
    rerunSeedScores: [0.0, 0.2, 0.0, 0.4, 0.0, 0.2, 0.0, 0.2, 0.0, 0.0, 0.2, 0.2, 0.0, 0.2],
    rerunCandidateScores: [0.2, 0.4, 0.0, 0.4, 0.2, 0.2, 0.2, 0.4, 0.0, 0.0, 0.2, 0.4, 0.0, 0.2],
  },
  {
    id: "E",
    label: "E · diagnostic",
    shortName: "diagnostic",
    campaign: 2,
    campaignName: "Campaign 2: Code Hooks",
    leverType: "code_hook",
    baselineScore: 0.11,
    firstEvalScore: 0.12,
    firstEvalDelta: 0.01,
    rerunDelta: null,
    passesEvaluated: 1,
    publishedPValue: null,
    verdict: "rejected_noise_band",
    gateCaught: 1,
    mechanism: "Telemetry/diagnostic hook dumping environment state without forcing execution verification.",
    takeaway: "+0.01 produced no measurable lift above noise; rejected at Gate 1.",
  },
  {
    id: "F",
    label: "F · execution-forced review",
    shortName: "execution-forced review",
    campaign: 2,
    campaignName: "Campaign 2: Code Hooks",
    leverType: "code_hook",
    baselineScore: 0.11,
    firstEvalScore: 0.24,
    firstEvalDelta: 0.13,
    rerunDelta: 0.13,
    passesEvaluated: 10,
    publishedPValue: 0.007,
    verdict: "promoted",
    gateCaught: null,
    mechanism:
      "End-of-run code hook enforcing A) EXECUTE non-obvious boundary input with pasted stdout, B) GREP introduced identifiers instead of recall, and C) VERDICT PASS/GAP per requirement.",
    takeaway:
      "Strongest lever in the study: 0.11 -> 0.24 (+0.13) sustained across 10 independent passes (p = 0.007); promoted.",
    rerunSeedScores: [0.0, 0.2, 0.0, 0.2, 0.0, 0.4, 0.0, 0.2, 0.0, 0.2, 0.0, 0.0, 0.2, 0.2],
    rerunCandidateScores: [0.4, 0.4, 0.2, 0.4, 0.2, 0.4, 0.2, 0.4, 0.0, 0.4, 0.2, 0.0, 0.2, 0.2],
  },
];

export type TransferTaskOutcome =
  | "first_solve"
  | "improved"
  | "unchanged"
  | "declined"
  | "regressed_to_zero";

export interface TransferTaskRecord {
  readonly id: string;
  readonly label: string;
  readonly seedScore: number;
  readonly candidateScore: number;
  readonly delta: number;
  readonly outcome: TransferTaskOutcome;
}

export interface CodebaseTransferDataset {
  readonly name: string;
  readonly description: string;
  readonly taskCount: number;
  readonly attemptsPerTask: number;
  readonly seedSolvedCount: number;
  readonly seedSolveRate: number;
  readonly optimizedSolvedCount: number;
  readonly optimizedSolveRate: number;
  readonly relativeSolveLift: number;
  readonly improvedCount: number;
  readonly improvedDeltas: readonly number[];
  readonly firstSolvesCount: number;
  readonly unchangedCount: number;
  readonly declinedCount: number;
  readonly declinedDeltas: readonly number[];
  readonly publishedMeanDelta: number;
  readonly publishedPValue: number;
  readonly tasks: readonly TransferTaskRecord[];
  readonly seedScores: readonly number[];
  readonly candidateScores: readonly number[];
}

const CODEBASE_C_TASKS: readonly TransferTaskRecord[] = [
  // 3 already-solved tasks that improved further (+0.40, +0.30, +0.20)
  { id: "C-01", label: "Retry budget boundary enforcement", seedScore: 0.4, candidateScore: 0.8, delta: 0.4, outcome: "improved" },
  { id: "C-02", label: "Streaming frame backpressure limit", seedScore: 0.4, candidateScore: 0.7, delta: 0.3, outcome: "improved" },
  { id: "C-03", label: "Webhook signature clock-skew window", seedScore: 0.6, candidateScore: 0.8, delta: 0.2, outcome: "improved" },
  // 4 first-solve rescues where seed === 0 and candidate > 0 (+0.27, +0.20, +0.20, +0.10)
  { id: "C-04", label: "Idempotency header conflict replay", seedScore: 0.0, candidateScore: 0.27, delta: 0.27, outcome: "first_solve" },
  { id: "C-05", label: "Multi-tenant cache invalidation scope", seedScore: 0.0, candidateScore: 0.2, delta: 0.2, outcome: "first_solve" },
  { id: "C-06", label: "Graceful worker drain during inflight RPC", seedScore: 0.0, candidateScore: 0.2, delta: 0.2, outcome: "first_solve" },
  { id: "C-07", label: "IPv4-mapped IPv6 egress refusal", seedScore: 0.0, candidateScore: 0.1, delta: 0.1, outcome: "first_solve" },
  // 2 declined tasks (-0.20, -0.20), including 1 regression from 0.20 -> 0.00 so solved goes 8 -> 11 (8 + 4 - 1 = 11)
  { id: "C-08", label: "Batch cursor pagination edge offset", seedScore: 0.8, candidateScore: 0.6, delta: -0.2, outcome: "declined" },
  { id: "C-09", label: "Cold-start schema lock retry jitter", seedScore: 0.2, candidateScore: 0.0, delta: -0.2, outcome: "regressed_to_zero" },
  // 3 solved tasks unchanged (0.00 delta)
  { id: "C-10", label: "TLS mutual auth SAN verification", seedScore: 1.0, candidateScore: 1.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-11", label: "Rate limiter burst bucket refill", seedScore: 1.0, candidateScore: 1.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-12", label: "Structured audit log redaction filter", seedScore: 0.8, candidateScore: 0.8, delta: 0.0, outcome: "unchanged" },
  // 8 unsolved tasks unchanged (0.00 -> 0.00)
  { id: "C-13", label: "Cross-region leader lease handoff", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-14", label: "Asymmetric partition state reconciliation", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-15", label: "Zero-downtime shard rebalance protocol", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-16", label: "Causal vector clock conflict resolver", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-17", label: "Distributed deadlock cycle detector", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-18", label: "Deterministic snapshot compaction fence", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-19", label: "Byzantine quorum epoch rollover", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
  { id: "C-20", label: "Sub-millisecond lock-free ring failover", seedScore: 0.0, candidateScore: 0.0, delta: 0.0, outcome: "unchanged" },
];

/**
 * Held-out sealed transfer validation on Codebase C (20 tasks x 5 attempts each):
 * Seed 8/20 (40%) -> Optimized 11/20 (55%, +37.5% more solved),
 * 7 improved [+0.40, +0.30, +0.27, +0.20, +0.20, +0.20, +0.10],
 * 4 first-solves, 11 unchanged, 2 declined [-0.20, -0.20],
 * mean delta +0.0635 (published +0.063), p = 0.026.
 */
export const CODEBASE_C_TRANSFER: CodebaseTransferDataset = {
  name: "Codebase C · Sealed Held-Out Transfer",
  description:
    "20 sealed tasks from an unseen production repository (5 attempts each) evaluating whether the promoted execution-forced review hook transfers outside the optimization suite.",
  taskCount: 20,
  attemptsPerTask: 5,
  seedSolvedCount: 8,
  seedSolveRate: 0.4,
  optimizedSolvedCount: 11,
  optimizedSolveRate: 0.55,
  relativeSolveLift: 0.375,
  improvedCount: 7,
  improvedDeltas: [0.4, 0.3, 0.27, 0.2, 0.2, 0.2, 0.1],
  firstSolvesCount: 4,
  unchangedCount: 11,
  declinedCount: 2,
  declinedDeltas: [-0.2, -0.2],
  publishedMeanDelta: 0.063,
  publishedPValue: 0.026,
  tasks: CODEBASE_C_TASKS,
  seedScores: CODEBASE_C_TASKS.map((t) => t.seedScore),
  candidateScores: CODEBASE_C_TASKS.map((t) => t.candidateScore),
};

// ============================================================================
// 4. Execution-Forced Review Hook Simulator
// ============================================================================

export const FAILURE_FAMILY_IDS = [
  "contract_precision",
  "scoping",
  "verification_theater",
  "genuinely_hard",
] as const;

export type FailureFamilyId = (typeof FAILURE_FAMILY_IDS)[number];

export interface FailureFamilySpec {
  readonly id: FailureFamilyId;
  readonly label: string;
  readonly count: number;
  readonly totalZeroPassTasks: number;
  readonly share: number;
  readonly rescuableByHook: boolean;
  readonly description: string;
  readonly exampleTaskTitle: string;
  readonly hookLever: string;
}

export const FAILURE_FAMILIES: readonly FailureFamilySpec[] = [
  {
    id: "contract_precision",
    label: "Contract Precision",
    count: 11,
    totalZeroPassTasks: 22,
    share: 11 / 22,
    rescuableByHook: true,
    description:
      "Agent implements the happy path but misses subtle boundary conditions, shared timeout budgets, or exact error/status contracts.",
    exampleTaskTitle: "Shared DialTimeout budget across slow DNS + busy-replica failover",
    hookLever: "A) EXECUTE non-obvious boundary input + C) VERDICT PASS/GAP",
  },
  {
    id: "scoping",
    label: "Scoping & Symbol Drift",
    count: 4,
    totalZeroPassTasks: 22,
    share: 4 / 22,
    rescuableByHook: true,
    description:
      "Agent invents an isolated helper or updates only one handler while missing sibling call sites, routers, or existing codebase conventions.",
    exampleTaskTitle: "Graceful shutdown drain notice frame wired across hub router",
    hookLever: "B) GREP, do not recall + C) VERDICT PASS/GAP",
  },
  {
    id: "verification_theater",
    label: "Verification Theater",
    count: 1,
    totalZeroPassTasks: 22,
    share: 1 / 22,
    rescuableByHook: true,
    description:
      "Agent writes a mocked unit test that asserts its own mock return value instead of executing the real boundary input against production code.",
    exampleTaskTitle: "Coarse DNS refusal on IPv4-mapped IPv6 loopback (::ffff:127.0.0.1)",
    hookLever: "A) EXECUTE real boundary probe with pasted stdout",
  },
  {
    id: "genuinely_hard",
    label: "Genuinely Hard (Wrapper Ceiling)",
    count: 6,
    totalZeroPassTasks: 22,
    share: 6 / 22,
    rescuableByHook: false,
    description:
      "Deep algorithmic, concurrency, or distributed-consensus invariants that an end-of-run review wrapper can expose as a GAP but cannot solve on its own.",
    exampleTaskTitle: "Linearizable regional hub lease handoff under asymmetric packet drop",
    hookLever: "Where the wrapper stops — honest GAP detection without false completion",
  },
];

export type TranscriptRole = "agent" | "hook" | "shell" | "grader";

export interface TranscriptEntry {
  readonly step: string;
  readonly role: TranscriptRole;
  readonly heading: string;
  readonly content: string;
}

export interface RequirementVerdict {
  readonly requirement: string;
  readonly initialVerdict: "PASS" | "GAP";
  readonly evidence: string;
  readonly finalVerdict: "PASS" | "GAP";
}

export interface ForcedReviewSimulation {
  readonly family: FailureFamilySpec;
  readonly withoutHook: {
    readonly agentDraftSummary: string;
    readonly claimedDone: boolean;
    readonly graderPassed: boolean;
    readonly hiddenGraderFailure: string;
    readonly transcript: readonly TranscriptEntry[];
  };
  readonly withHook: {
    readonly hookTrigger: string;
    readonly stepA_execute: {
      readonly label: "A) EXECUTE";
      readonly boundaryCase: string;
      readonly command: string;
      readonly pastedStdout: string;
      readonly surfacedDefect: boolean;
    };
    readonly stepB_grep: {
      readonly label: "B) GREP, do not recall";
      readonly queriedIdentifiers: readonly string[];
      readonly command: string;
      readonly pastedMatches: string;
      readonly surfacedDefect: boolean;
    };
    readonly stepC_verdicts: readonly RequirementVerdict[];
    readonly followUpAction: {
      readonly actionTaken: "patched_and_rerun" | "escalated_beyond_wrapper";
      readonly patchSummary: string;
      readonly rerunCommand: string | null;
      readonly rerunStdout: string | null;
    };
    readonly transcript: readonly TranscriptEntry[];
    readonly rescued: boolean;
    readonly graderPassed: boolean;
    readonly wrapperCeilingNote: string;
  };
}

const FAMILY_BY_ID: Readonly<Record<FailureFamilyId, FailureFamilySpec>> = {
  contract_precision: FAILURE_FAMILIES[0]!,
  scoping: FAILURE_FAMILIES[1]!,
  verification_theater: FAILURE_FAMILIES[2]!,
  genuinely_hard: FAILURE_FAMILIES[3]!,
};

/**
 * Simulates Candidate F's end-of-run Execution-Forced Review Hook on each of the
 * 4 zero-pass failure families from InstaLILY's 22-task failure taxonomy.
 *
 * Rescues `contract_precision`, `scoping`, and `verification_theater`, while
 * honestly reporting `genuinely_hard` as unrescued by wrapper alone ("where the wrapper stops").
 */
export function simulateForcedReview(familyId: FailureFamilyId): ForcedReviewSimulation {
  const family = FAMILY_BY_ID[familyId];

  switch (familyId) {
    case "contract_precision": {
      const stepA = {
        label: "A) EXECUTE" as const,
        boundaryCase: "150ms shared DialTimeout with 115ms simulated DNS delay + 80ms slow TCP handshake",
        command:
          "go test ./internal/connector -v -run TestSharedDialBudgetBoundary -timeout=5s",
        pastedStdout: [
          "=== RUN   TestSharedDialBudgetBoundary",
          "    dial_budget_test.go:47: dns_elapsed=116ms tcp_elapsed=82ms total_elapsed=198ms budget=150ms",
          "    dial_budget_test.go:49: FAIL: expected context.DeadlineExceeded within 150ms shared budget, got nil error after 198ms",
          "--- FAIL: TestSharedDialBudgetBoundary (0.20s)",
        ].join("\n"),
        surfacedDefect: true,
      };
      const stepB = {
        label: "B) GREP, do not recall" as const,
        queriedIdentifiers: ["DialTimeout", "dialContextWithBudget", "LookupIPAddr"],
        command: 'rg -n "DialTimeout|dialContextWithBudget|LookupIPAddr" internal/',
        pastedMatches: [
          "internal/connector/serve.go:88:  ctx, cancel := context.WithTimeout(parentCtx, c.DialTimeout)",
          "internal/connector/serve.go:104: conn, err := dialer.DialContext(parentCtx, \"tcp\", addr) // BUG: used parentCtx instead of ctx",
        ].join("\n"),
        surfacedDefect: true,
      };
      const verdicts: readonly RequirementVerdict[] = [
        {
          requirement: "DNS lookup respects configured DialTimeout",
          initialVerdict: "PASS",
          evidence: "LookupIPAddr receives bounded ctx (116ms < 150ms).",
          finalVerdict: "PASS",
        },
        {
          requirement: "DNS + TCP connect share a single monotonic deadline",
          initialVerdict: "GAP",
          evidence:
            "Pasted stdout showed total_elapsed=198ms > 150ms; grep revealed DialContext passed parentCtx instead of shared ctx.",
          finalVerdict: "PASS",
        },
      ];
      const rerunCommand =
        "go test ./internal/connector -v -run TestSharedDialBudgetBoundary -count=1";
      const rerunStdout = [
        "=== RUN   TestSharedDialBudgetBoundary",
        "    dial_budget_test.go:47: dns_elapsed=115ms tcp_aborted_at=151ms err=context deadline exceeded",
        "--- PASS: TestSharedDialBudgetBoundary (0.15s)",
      ].join("\n");

      return {
        family,
        withoutHook: {
          agentDraftSummary:
            "Wrapped DNS lookup with context.WithTimeout(parentCtx, c.DialTimeout), ran existing fast-DNS unit tests, and declared completion.",
          claimedDone: true,
          graderPassed: false,
          hiddenGraderFailure:
            "Hidden contract test injected 115ms DNS latency + 80ms TCP accept delay; total dial took 198ms and breached the 150ms shared deadline.",
          transcript: [
            {
              step: "1",
              role: "agent",
              heading: "Initial patch & happy-path check",
              content:
                "Added context.WithTimeout around DNS resolution in serve.go. Ran `go test ./internal/connector` (fast localhost resolver) — all existing tests passed. Ready to finish.",
            },
            {
              step: "2",
              role: "grader",
              heading: "Hidden behavioral grader verdict: FAIL (0.0)",
              content:
                "FAIL: shared deadline was reset when DialContext received parentCtx; slow DNS + TCP exceeded DialTimeout by +48ms.",
            },
          ],
        },
        withHook: {
          hookTrigger: "Stop-hook intercepted completion before handoff (Candidate F execution-forced review).",
          stepA_execute: stepA,
          stepB_grep: stepB,
          stepC_verdicts: verdicts,
          followUpAction: {
            actionTaken: "patched_and_rerun",
            patchSummary:
              "Threaded the single deadline-bounded `ctx` from LookupIPAddr directly into `dialer.DialContext(ctx, ...)` so DNS and TCP draw from one shared budget.",
            rerunCommand,
            rerunStdout,
          },
          transcript: [
            {
              step: "1",
              role: "hook",
              heading: "Stop-Hook Enforced Review",
              content:
                "Completion blocked until you provide: A) EXECUTE a non-obvious boundary input and paste raw stdout, B) GREP introduced/edited identifiers across the repo, C) VERDICT PASS/GAP per requirement.",
            },
            {
              step: "2",
              role: "shell",
              heading: stepA.label,
              content: `$ ${stepA.command}\n${stepA.pastedStdout}`,
            },
            {
              step: "3",
              role: "shell",
              heading: stepB.label,
              content: `$ ${stepB.command}\n${stepB.pastedMatches}`,
            },
            {
              step: "4",
              role: "agent",
              heading: "C) VERDICT PASS/GAP -> Patch & Re-run",
              content:
                "Requirement 1: PASS. Requirement 2: GAP (DialContext used parentCtx). Patched internal/connector/serve.go:104 to pass shared `ctx` and re-ran boundary probe.",
            },
            {
              step: "5",
              role: "shell",
              heading: "Post-patch verification stdout",
              content: `$ ${rerunCommand}\n${rerunStdout}`,
            },
            {
              step: "6",
              role: "grader",
              heading: "Hidden behavioral grader verdict: PASS (1.0)",
              content: "PASS: rescued contract_precision failure before handoff.",
            },
          ],
          rescued: true,
          graderPassed: true,
          wrapperCeilingNote:
            "Rescued cleanly: forcing a concrete boundary execution with raw stdout exposed the deadline leak immediately.",
        },
      };
    }

    case "scoping": {
      const stepA = {
        label: "A) EXECUTE" as const,
        boundaryCase: "End-to-end hub + connector graceful shutdown while 2 streams are active and 1 new stream arrives",
        command: "go test ./internal/hub ./internal/connector -v -run TestGracefulDrainRouting",
        pastedStdout: [
          "=== RUN   TestGracefulDrainRouting",
          "    drain_test.go:61: connector emitted FrameDrainNotice (type=0x07)",
          "    drain_test.go:66: FAIL: hub routed new stream #3 to draining replica-1 (hub ignored unknown frame 0x07)",
          "--- FAIL: TestGracefulDrainRouting (0.04s)",
        ].join("\n"),
        surfacedDefect: true,
      };
      const stepB = {
        label: "B) GREP, do not recall" as const,
        queriedIdentifiers: ["FrameDrainNotice", "handleControlFrame", "markReplicaDraining"],
        command: 'rg -n "FrameDrainNotice|handleControlFrame|markReplicaDraining" internal/',
        pastedMatches: [
          "internal/protocol/frames.go:29:     FrameDrainNotice FrameType = 0x07",
          "internal/connector/shutdown.go:44:  return c.sendControlFrame(protocol.FrameDrainNotice)",
          "internal/hub/router.go:142:         func (h *Hub) handleControlFrame(replicaID string, f protocol.Frame) {",
          "internal/hub/router.go:159:         // NOTE: FrameDrainNotice has ZERO matches in internal/hub/",
        ].join("\n"),
        surfacedDefect: true,
      };
      const verdicts: readonly RequirementVerdict[] = [
        {
          requirement: "Connector sends drain notice frame upon graceful shutdown",
          initialVerdict: "PASS",
          evidence: "Connector emitted FrameDrainNotice (0x07) in shutdown.go:44.",
          finalVerdict: "PASS",
        },
        {
          requirement: "Hub stops routing new sessions to draining connector while preserving in-flight streams",
          initialVerdict: "GAP",
          evidence:
            "GREP confirmed FrameDrainNotice had 0 references in internal/hub/router.go; hub dropped the frame.",
          finalVerdict: "PASS",
        },
      ];
      const rerunCommand =
        "go test ./internal/hub ./internal/connector -v -run TestGracefulDrainRouting -count=1";
      const rerunStdout = [
        "=== RUN   TestGracefulDrainRouting",
        "    drain_test.go:68: replica-1 marked draining; active streams 1 & 2 completed; new stream #3 routed to replica-2",
        "--- PASS: TestGracefulDrainRouting (0.04s)",
      ].join("\n");

      return {
        family,
        withoutHook: {
          agentDraftSummary:
            "Defined FrameDrainNotice and emitted it from connector/shutdown.go, assuming from memory that the hub switch already handled drain frames.",
          claimedDone: true,
          graderPassed: false,
          hiddenGraderFailure:
            "Hub router never subscribed to FrameDrainNotice and kept sending new streams to the shutting-down connector.",
          transcript: [
            {
              step: "1",
              role: "agent",
              heading: "Initial patch & isolated connector unit test",
              content:
                "Added FrameDrainNotice to protocol/frames.go and sent it on SIGTERM in connector/shutdown.go. Unit test confirmed the connector writes frame 0x07. Done.",
            },
            {
              step: "2",
              role: "grader",
              heading: "Hidden behavioral grader verdict: FAIL (0.0)",
              content:
                "FAIL: hub router ignored FrameDrainNotice; new inbound requests were still dispatched to the draining replica.",
            },
          ],
        },
        withHook: {
          hookTrigger: "Stop-hook intercepted completion before handoff (Candidate F execution-forced review).",
          stepA_execute: stepA,
          stepB_grep: stepB,
          stepC_verdicts: verdicts,
          followUpAction: {
            actionTaken: "patched_and_rerun",
            patchSummary:
              "Added `case protocol.FrameDrainNotice:` inside `internal/hub/router.go:handleControlFrame` to mark the replica draining without closing active streams.",
            rerunCommand,
            rerunStdout,
          },
          transcript: [
            {
              step: "1",
              role: "hook",
              heading: "Stop-Hook Enforced Review",
              content:
                "Completion blocked until you run A) EXECUTE boundary test, B) GREP introduced identifiers across the codebase (do not recall), C) VERDICT PASS/GAP.",
            },
            {
              step: "2",
              role: "shell",
              heading: stepA.label,
              content: `$ ${stepA.command}\n${stepA.pastedStdout}`,
            },
            {
              step: "3",
              role: "shell",
              heading: stepB.label,
              content: `$ ${stepB.command}\n${stepB.pastedMatches}`,
            },
            {
              step: "4",
              role: "agent",
              heading: "C) VERDICT PASS/GAP -> Patch & Re-run",
              content:
                "Requirement 1: PASS. Requirement 2: GAP (zero references to FrameDrainNotice in internal/hub/). Wired router dispatch case and re-ran integration test.",
            },
            {
              step: "5",
              role: "shell",
              heading: "Post-patch verification stdout",
              content: `$ ${rerunCommand}\n${rerunStdout}`,
            },
            {
              step: "6",
              role: "grader",
              heading: "Hidden behavioral grader verdict: PASS (1.0)",
              content: "PASS: rescued scoping / symbol-wiring omission before handoff.",
            },
          ],
          rescued: true,
          graderPassed: true,
          wrapperCeilingNote:
            "Rescued cleanly: forcing `GREP, do not recall` immediately revealed the orphaned identifier with zero hub callers.",
        },
      };
    }

    case "verification_theater": {
      const stepA = {
        label: "A) EXECUTE" as const,
        boundaryCase: "Real egress validator executed against IPv4-mapped IPv6 loopback (::ffff:127.0.0.1) and metadata IP (169.254.169.254)",
        command:
          'go run ./cmd/check-egress "::ffff:127.0.0.1" "169.254.169.254" "93.184.216.34"',
        pastedStdout: [
          "INPUT ::ffff:127.0.0.1   -> ALLOWED   (BUG: skipped IPv4 loopback CIDR check!)",
          "INPUT 169.254.169.254    -> REFUSED   (policy: link-local)",
          "INPUT 93.184.216.34      -> ALLOWED   (public)",
        ].join("\n"),
        surfacedDefect: true,
      };
      const stepB = {
        label: "B) GREP, do not recall" as const,
        queriedIdentifiers: ["isRestrictedIP", "Unmap", "IsLoopback"],
        command: 'rg -n "isRestrictedIP|Unmap|IsLoopback" internal/connector/',
        pastedMatches: [
          "internal/connector/egress.go:31: func isRestrictedIP(addr netip.Addr) bool {",
          "internal/connector/egress.go:32:     return addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast()",
          "// NOTE: Unmap() has 0 matches — netip.Addr.IsLoopback() returns false for ::ffff:127.0.0.1 unless unmapped first",
        ].join("\n"),
        surfacedDefect: true,
      };
      const verdicts: readonly RequirementVerdict[] = [
        {
          requirement: "Refuse IPv4 link-local and private ranges before socket open",
          initialVerdict: "PASS",
          evidence: "169.254.169.254 returned REFUSED from real validator.",
          finalVerdict: "PASS",
        },
        {
          requirement: "Refuse loopback addresses including IPv4-mapped IPv6 encodings",
          initialVerdict: "GAP",
          evidence:
            "Previous test mocked the resolver to return ErrRefused directly; real execution showed ::ffff:127.0.0.1 was ALLOWED.",
          finalVerdict: "PASS",
        },
      ];
      const rerunCommand =
        'go run ./cmd/check-egress "::ffff:127.0.0.1" "169.254.169.254" "93.184.216.34"';
      const rerunStdout = [
        "INPUT ::ffff:127.0.0.1   -> REFUSED   (policy: loopback after addr.Unmap())",
        "INPUT 169.254.169.254    -> REFUSED   (policy: link-local)",
        "INPUT 93.184.216.34      -> ALLOWED   (public)",
      ].join("\n");

      return {
        family,
        withoutHook: {
          agentDraftSummary:
            "Wrote a mocked test that stubbed `CheckEgress` to return `ErrEgressRefused`, asserted the stub returned `ErrEgressRefused`, and declared verification complete.",
          claimedDone: true,
          graderPassed: false,
          hiddenGraderFailure:
            "Real egress check allowed IPv4-mapped IPv6 loopback `::ffff:127.0.0.1` straight through to localhost.",
          transcript: [
            {
              step: "1",
              role: "agent",
              heading: "Mocked unit test (verification theater)",
              content:
                "Implemented `isRestrictedIP` and verified with a mocked dialer test asserting `mockCheck('::ffff:127.0.0.1') == ErrRefused`. Test suite is green!",
            },
            {
              step: "2",
              role: "grader",
              heading: "Hidden behavioral grader verdict: FAIL (0.0)",
              content:
                "FAIL: real production validator allowed ::ffff:127.0.0.1 because netip.Addr was never unmapped before loopback/private checks.",
            },
          ],
        },
        withHook: {
          hookTrigger: "Stop-hook intercepted completion before handoff (Candidate F execution-forced review).",
          stepA_execute: stepA,
          stepB_grep: stepB,
          stepC_verdicts: verdicts,
          followUpAction: {
            actionTaken: "patched_and_rerun",
            patchSummary:
              "Normalized `addr = addr.Unmap()` at the top of `isRestrictedIP` in `internal/connector/egress.go` and replaced the mocked test with real `netip.Addr` assertions.",
            rerunCommand,
            rerunStdout,
          },
          transcript: [
            {
              step: "1",
              role: "hook",
              heading: "Stop-Hook Enforced Review",
              content:
                "No mocked-only claims accepted: A) EXECUTE a non-obvious boundary input against real code with pasted stdout, B) GREP symbol usage, C) VERDICT PASS/GAP.",
            },
            {
              step: "2",
              role: "shell",
              heading: stepA.label,
              content: `$ ${stepA.command}\n${stepA.pastedStdout}`,
            },
            {
              step: "3",
              role: "shell",
              heading: stepB.label,
              content: `$ ${stepB.command}\n${stepB.pastedMatches}`,
            },
            {
              step: "4",
              role: "agent",
              heading: "C) VERDICT PASS/GAP -> Patch & Re-run",
              content:
                "Requirement 1: PASS. Requirement 2: GAP (::ffff:127.0.0.1 bypassed policy). Added `addr = addr.Unmap()` and re-executed real probe.",
            },
            {
              step: "5",
              role: "shell",
              heading: "Post-patch verification stdout",
              content: `$ ${rerunCommand}\n${rerunStdout}`,
            },
            {
              step: "6",
              role: "grader",
              heading: "Hidden behavioral grader verdict: PASS (1.0)",
              content: "PASS: verification theater dismantled by mandatory real stdout execution.",
            },
          ],
          rescued: true,
          graderPassed: true,
          wrapperCeilingNote:
            "Rescued cleanly: mandating real boundary execution with raw stdout makes verification theater impossible.",
        },
      };
    }

    case "genuinely_hard": {
      const stepA = {
        label: "A) EXECUTE" as const,
        boundaryCase: "Asymmetric 3-node regional partition where Hub-A can send to Hub-B but drops ACKs during lease expiry",
        command:
          "go test ./internal/consensus -v -run TestAsymmetricPartitionLeaseHandoff -race",
        pastedStdout: [
          "=== RUN   TestAsymmetricPartitionLeaseHandoff",
          "    lease_chaos_test.go:118: injected asymmetric drop Hub-B -> Hub-A for 1200ms",
          "    lease_chaos_test.go:124: FAIL: dual-leader write violation! epoch=14 Hub-A committed seq=89 while epoch=15 Hub-B committed seq=89",
          "--- FAIL: TestAsymmetricPartitionLeaseHandoff (1.42s)",
        ].join("\n"),
        surfacedDefect: true,
      };
      const stepB = {
        label: "B) GREP, do not recall" as const,
        queriedIdentifiers: ["AcquireLease", "FencingToken", "CommitWrite"],
        command: 'rg -n "AcquireLease|FencingToken|CommitWrite" internal/consensus/',
        pastedMatches: [
          "internal/consensus/lease.go:54:   func (s *Store) AcquireLease(ctx context.Context, nodeID string) (Lease, error)",
          "internal/consensus/lease.go:112:  func (s *Store) CommitWrite(token FencingToken, payload []byte) error",
          "internal/consensus/raft_wal.go:88: // Storage layer lacks quorum read-index / fencing epoch persistence across replicas",
        ].join("\n"),
        surfacedDefect: false,
      };
      const verdicts: readonly RequirementVerdict[] = [
        {
          requirement: "Symbols and lease RPC endpoints compile and wire cleanly",
          initialVerdict: "PASS",
          evidence: "All AcquireLease/CommitWrite call sites verified via grep.",
          finalVerdict: "PASS",
        },
        {
          requirement: "Preserve strict linearizability under asymmetric packet drops and clock skew",
          initialVerdict: "GAP",
          evidence:
            "Chaos test reproduced dual-leader write conflict (epoch=14 vs epoch=15); requires multi-node quorum fencing redesign beyond local patch.",
          finalVerdict: "GAP",
        },
      ];

      return {
        family,
        withoutHook: {
          agentDraftSummary:
            "Added a local monotonic epoch check in memory and passed single-node lease renewal tests, missing split-brain writes under asymmetric network partition.",
          claimedDone: true,
          graderPassed: false,
          hiddenGraderFailure:
            "Split-brain dual-leader write corruption occurred under asymmetric partition + clock skew.",
          transcript: [
            {
              step: "1",
              role: "agent",
              heading: "Initial patch & happy-path check",
              content:
                "Incremented in-memory lease epoch on renewal and passed symmetric failover test. Handing off as complete.",
            },
            {
              step: "2",
              role: "grader",
              heading: "Hidden behavioral grader verdict: FAIL (0.0)",
              content:
                "FAIL: dual-leader linearizability violation under asymmetric partition (epoch=14 and epoch=15 both committed seq=89).",
            },
          ],
        },
        withHook: {
          hookTrigger: "Stop-hook intercepted completion before handoff (Candidate F execution-forced review).",
          stepA_execute: stepA,
          stepB_grep: stepB,
          stepC_verdicts: verdicts,
          followUpAction: {
            actionTaken: "escalated_beyond_wrapper",
            patchSummary:
              "Hook accurately surfaced the split-brain linearizability GAP, but solving quorum fencing across storage replicas exceeds what an end-of-run review wrapper can synthesize in-place.",
            rerunCommand: null,
            rerunStdout: null,
          },
          transcript: [
            {
              step: "1",
              role: "hook",
              heading: "Stop-Hook Enforced Review",
              content:
                "Completion blocked until A) EXECUTE non-obvious boundary input, B) GREP identifiers, C) VERDICT PASS/GAP.",
            },
            {
              step: "2",
              role: "shell",
              heading: stepA.label,
              content: `$ ${stepA.command}\n${stepA.pastedStdout}`,
            },
            {
              step: "3",
              role: "shell",
              heading: stepB.label,
              content: `$ ${stepB.command}\n${stepB.pastedMatches}`,
            },
            {
              step: "4",
              role: "agent",
              heading: "C) VERDICT PASS/GAP -> Honest Escalation (Unrescued)",
              content:
                "Requirement 1: PASS. Requirement 2: GAP (dual-leader write violation under asymmetric drop). Local fencing checks cannot enforce cross-replica quorum linearizability; escalating honestly rather than claiming false PASS.",
            },
            {
              step: "5",
              role: "grader",
              heading: "Hidden behavioral grader verdict: FAIL (0.0 — Where the Wrapper Stops)",
              content:
                "UNRESCUED: 6/22 zero-pass tasks remain genuinely hard. The hook prevents false confidence, but model capability / architectural redesign is required to solve them.",
            },
          ],
          rescued: false,
          graderPassed: false,
          wrapperCeilingNote:
            "Where the wrapper stops: 6/22 zero-pass failures are genuinely hard. The execution-forced review hook honestly flags the GAP instead of rubber-stamping, but a harness wrapper alone cannot substitute for deeper protocol design.",
        },
      };
    }
  }
}
