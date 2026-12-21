import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_CANDIDATES,
  CODEBASE_C_TRANSFER,
  CURATED_PR_CASES,
  CURATION_GATE_IDS,
  CURATION_GATE_METADATA,
  FAILURE_FAMILIES,
  HEAD_TO_HEAD_SUMMARY,
  detectExistenceOnlyErrors,
  detectImplementationLeaks,
  evaluatePrCuration,
  evaluatePromotionGates,
  mulberry32,
  runPairedBootstrap,
  runSplitHalfNullBand,
  simulateForcedReview,
  type PrCurationCandidate,
} from "../src/evalHarness";

describe("1. Automated PR Curation Gates (Rollback-Contract Invariant)", () => {
  it("defines all 8 InstaLILY curation gates in canonical order", () => {
    expect(CURATION_GATE_IDS).toEqual([
      "single_intent",
      "bounded_scope",
      "behavioral_substance",
      "plain_english_spec",
      "do_nothing_fails",
      "genuine_behavioral_failure",
      "oracle_passes",
      "deterministic_floor",
    ]);
    for (const [idx, gateId] of CURATION_GATE_IDS.entries()) {
      expect(CURATION_GATE_METADATA[gateId].order).toBe(idx + 1);
    }
  });

  it("evaluates all 8 CURATED_PR_CASES with exact verdicts (4 accepted, 4 rejected) and exact failing gates", () => {
    expect(CURATED_PR_CASES).toHaveLength(8);

    const results = CURATED_PR_CASES.map((prCase) => ({
      prCase,
      result: evaluatePrCuration(prCase),
    }));

    const accepted = results.filter((entry) => entry.result.accepted);
    const rejected = results.filter((entry) => !entry.result.accepted);

    expect(accepted).toHaveLength(4);
    expect(rejected).toHaveLength(4);
    expect(accepted.map((e) => e.prCase.id)).toEqual(["EC-01", "EC-02", "EC-03", "EC-04"]);
    expect(rejected.map((e) => e.prCase.id)).toEqual(["PR-R1", "PR-R2", "PR-R3", "PR-R4"]);

    for (const { prCase, result } of results) {
      expect(result.verdict).toBe(prCase.expectedVerdict);
      expect(result.accepted).toBe(prCase.expectedVerdict === "accepted");
      expect(result.failedGateIds).toEqual(prCase.expectedFailedGates);
      expect(result.gates).toHaveLength(8);
      expect(result.passedCount + result.failedGateIds.length).toBe(8);
    }

    // Explicitly verify each rejected PR's failing gate IDs
    const byId = new Map(results.map((e) => [e.prCase.id, e.result]));
    expect(byId.get("PR-R1")?.failedGateIds).toEqual(["genuine_behavioral_failure"]);
    expect(byId.get("PR-R2")?.failedGateIds).toEqual(["single_intent"]);
    expect(byId.get("PR-R3")?.failedGateIds).toEqual(["bounded_scope", "deterministic_floor"]);
    expect(byId.get("PR-R4")?.failedGateIds).toEqual([
      "behavioral_substance",
      "do_nothing_fails",
      "genuine_behavioral_failure",
    ]);
  });

  it("catches leaked file paths, symbol names, broken oracles, and syntax errors on custom candidates", () => {
    const baseAccepted = CURATED_PR_CASES[0]!;

    const leakyPromptCandidate: PrCurationCandidate = {
      ...baseAccepted,
      id: "SYN-LEAK",
      strippedPrompt:
        "Edit internal/hub/hub.go and update Hub.open so busy_replica respects DialTimeout.",
    };
    const leakResult = evaluatePrCuration(leakyPromptCandidate);
    expect(leakResult.accepted).toBe(false);
    expect(leakResult.failedGateIds).toEqual(["plain_english_spec"]);
    expect(leakResult.detectedPromptLeaks.length).toBeGreaterThanOrEqual(3);

    const brokenOracleCandidate: PrCurationCandidate = {
      ...baseAccepted,
      id: "SYN-ORACLE",
      oracleScore: 0.5,
    };
    const oracleResult = evaluatePrCuration(brokenOracleCandidate);
    expect(oracleResult.accepted).toBe(false);
    expect(oracleResult.failedGateIds).toEqual(["oracle_passes"]);

    const syntaxErrorCandidate: PrCurationCandidate = {
      ...baseAccepted,
      id: "SYN-SYNTAX",
      baseFailureKind: "syntax_error",
      baseFailureOutput: "SyntaxError: unexpected token in dialer.py",
    };
    const syntaxResult = evaluatePrCuration(syntaxErrorCandidate);
    expect(syntaxResult.accepted).toBe(false);
    expect(syntaxResult.failedGateIds).toEqual(["genuine_behavioral_failure"]);
    expect(syntaxResult.detectedExistenceErrors).toContain("SyntaxError");
  });

  it("detects zero implementation leaks across all 8 curated plain-English prompts", () => {
    for (const prCase of CURATED_PR_CASES) {
      expect(detectImplementationLeaks(prCase.strippedPrompt)).toEqual([]);
    }
    expect(detectExistenceOnlyErrors("FAIL: expected 200, got 503")).toEqual([]);
    expect(detectExistenceOnlyErrors("ImportError: cannot import name 'Foo'")).toContain("ImportError");
  });
});

describe("2. Seeded 10,000-Resample Null-Band & Paired Bootstrap Statistical Engine", () => {
  it("mulberry32 is deterministic for a fixed seed and produces values in [0, 1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    expect(seqA).toEqual(seqB);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("runSplitHalfNullBand is deterministic, narrows from n=14 to n=46, and narrows from k=1 to k=5", () => {
    const smallN = runSplitHalfNullBand({
      taskCount: 14,
      attemptsPerTask: 3,
      basePassRate: 0.51,
      flipRate: 0.26,
      resamples: 10000,
      seed: 42,
    });
    const largeN = runSplitHalfNullBand({
      taskCount: 46,
      attemptsPerTask: 3,
      basePassRate: 0.51,
      flipRate: 0.26,
      resamples: 10000,
      seed: 42,
    });
    const largeNRepeat = runSplitHalfNullBand({
      taskCount: 46,
      attemptsPerTask: 3,
      basePassRate: 0.51,
      flipRate: 0.26,
      resamples: 10000,
      seed: 42,
    });

    const lowK = runSplitHalfNullBand({
      taskCount: 20,
      attemptsPerTask: 1,
      basePassRate: 0.51,
      flipRate: 0.26,
      resamples: 10000,
      seed: 42,
    });
    const highK = runSplitHalfNullBand({
      taskCount: 20,
      attemptsPerTask: 5,
      basePassRate: 0.51,
      flipRate: 0.26,
      resamples: 10000,
      seed: 42,
    });

    // Determinism check
    expect(largeN).toEqual(largeNRepeat);

    // Narrower null band at n=46 than n=14
    expect(largeN.halfWidth).toBeLessThan(smallN.halfWidth);
    expect(largeN.stdDev).toBeLessThan(smallN.stdDev);

    // Narrower null band at k=5 than k=1
    expect(highK.halfWidth).toBeLessThan(lowK.halfWidth);
    expect(highK.stdDev).toBeLessThan(lowK.stdDev);

    // Calibration sanity & SVG histogram integrity
    expect(largeN.realizedMeanPassRate).toBeCloseTo(0.51, 2);
    expect(largeN.realizedFlipRate).toBeCloseTo(0.26, 2);
    expect(Math.abs(largeN.meanDelta)).toBeLessThan(0.005);
    expect(largeN.stdDev).toBeCloseTo(largeN.theoreticalStdDev, 2);

    const totalBinCount = largeN.histogram.reduce((acc, bin) => acc + bin.count, 0);
    expect(totalBinCount).toBe(10000);
    expect(largeN.histogram.some((b) => b.outsideNullBand)).toBe(true);
    expect(largeN.histogram.some((b) => !b.outsideNullBand)).toBe(true);
  });

  it("runPairedBootstrap on CODEBASE_C_TRANSFER matches published transfer metrics", () => {
    const boot = runPairedBootstrap(
      CODEBASE_C_TRANSFER.seedScores,
      CODEBASE_C_TRANSFER.candidateScores,
      10000,
      1337,
    );
    const bootRepeat = runPairedBootstrap(
      CODEBASE_C_TRANSFER.seedScores,
      CODEBASE_C_TRANSFER.candidateScores,
      10000,
      1337,
    );

    expect(boot).toEqual(bootRepeat);
    expect(boot.taskCount).toBe(20);
    expect(boot.observedDelta).toBeCloseTo(0.0635, 4);
    expect(Math.abs(boot.observedDelta - CODEBASE_C_TRANSFER.publishedMeanDelta)).toBeLessThan(0.002);
    expect(boot.pValue).toBeLessThan(0.05);
    expect(boot.ciHigh).toBeGreaterThan(boot.observedDelta);
    expect(boot.improved).toBe(7);
    expect(boot.declined).toBe(2);
    expect(boot.unchanged).toBe(11);
    expect(boot.firstSolves).toBe(4);
    expect(boot.seedSolvedCount).toBe(8);
    expect(boot.candidateSolvedCount).toBe(11);
  });

  it("evaluatePromotionGates catches Candidate B mirage at Gate 2, promotes Candidate F, rejects noise at Gate 1, and supports Candidate D multi-pass promotion", () => {
    // 1. Candidate B-style lucky mirage (+0.14 first eval -> -0.01 re-run)
    const mirageSeed = [0.2, 0.0, 0.4, 0.0, 0.2, 0.0, 0.4, 0.0, 0.2, 0.0, 0.0, 0.0, 0.2, 0.0, 0.2, 0.2, 0.0, 0.2, 0.0, 0.2];
    const mirageCand = [0.0, 0.2, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.2, 0.0, 0.2, 0.0, 0.2];
    // Mean delta = -0.2 / 20 = -0.01
    const candidateBResult = evaluatePromotionGates({
      firstEvalDelta: 0.14,
      nullBandHalfWidth: 0.09,
      rerunSeedScores: mirageSeed,
      rerunCandidateScores: mirageCand,
    });
    expect(candidateBResult.clearsNullBand).toBe(true);
    expect(candidateBResult.replicatesOnRerun).toBe(false);
    expect(candidateBResult.gate2.rerunDelta).toBeCloseTo(-0.01, 4);
    expect(candidateBResult.verdict).toBe("rejected_failed_replication");

    // 2. Candidate F-style execution-forced review hook (+0.13 sustained)
    const sustainedSeed = [0.0, 0.2, 0.0, 0.2, 0.0, 0.4, 0.0, 0.2, 0.0, 0.2, 0.0, 0.0, 0.2, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.0];
    const sustainedCand = [0.4, 0.4, 0.2, 0.4, 0.2, 0.4, 0.2, 0.4, 0.0, 0.4, 0.2, 0.0, 0.2, 0.2, 0.2, 0.2, 0.2, 0.4, 0.0, 0.0];
    // Mean delta = +2.6 / 20 = +0.13
    const candidateFResult = evaluatePromotionGates({
      firstEvalDelta: 0.13,
      nullBandHalfWidth: 0.09,
      rerunSeedScores: sustainedSeed,
      rerunCandidateScores: sustainedCand,
    });
    expect(candidateFResult.clearsNullBand).toBe(true);
    expect(candidateFResult.replicatesOnRerun).toBe(true);
    expect(candidateFResult.gate2.rerunDelta).toBeCloseTo(0.13, 4);
    expect(candidateFResult.gate2.pValue).toBeLessThan(0.05);
    expect(candidateFResult.verdict).toBe("promoted");

    // 3. Candidate A/C/E noise-band rejection at Gate 1
    const noiseResult = evaluatePromotionGates({
      firstEvalDelta: 0.02,
      nullBandHalfWidth: 0.09,
    });
    expect(noiseResult.clearsNullBand).toBe(false);
    expect(noiseResult.verdict).toBe("rejected_noise_band");

    // 4. Candidate D multi-pass replication promotion (+0.08 across 2 additional re-runs)
    const candidateDResult = evaluatePromotionGates({
      firstEvalDelta: 0.08,
      nullBandHalfWidth: 0.09,
      additionalRerunDeltas: [0.08, 0.08],
      rerunSeedScores: [0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.2, 0.0, 0.0, 0.2, 0.2, 0.0, 0.2, 0.0],
      rerunCandidateScores: [0.2, 0.4, 0.0, 0.4, 0.2, 0.2, 0.2, 0.2, 0.0, 0.0, 0.2, 0.4, 0.0, 0.2, 0.0],
    });
    expect(candidateDResult.gate1.clearedViaMultiPass).toBe(true);
    expect(candidateDResult.clearsNullBand).toBe(true);
    expect(candidateDResult.replicatesOnRerun).toBe(true);
    expect(candidateDResult.verdict).toBe("promoted");
  });
});

describe("3. Published InstaLILY July 2026 Replay Datasets", () => {
  it("preserves exact published numbers in HEAD_TO_HEAD_SUMMARY, CAMPAIGN_CANDIDATES, and CODEBASE_C_TRANSFER", () => {
    expect(HEAD_TO_HEAD_SUMMARY.benchmark).toBe("lily-eval v2");
    expect(HEAD_TO_HEAD_SUMMARY.taskCount).toBe(46);
    expect(HEAD_TO_HEAD_SUMMARY.attemptsPerTask).toBe(3);
    expect(HEAD_TO_HEAD_SUMMARY.totalTrials).toBe(276);
    expect(HEAD_TO_HEAD_SUMMARY.model).toBe("claude-opus-4-8");
    expect(HEAD_TO_HEAD_SUMMARY.lily.passAt1).toBe(0.56);
    expect(HEAD_TO_HEAD_SUMMARY.claudeCode.passAt1).toBe(0.49);
    expect(HEAD_TO_HEAD_SUMMARY.lily.passAt3).toBe(0.71);
    expect(HEAD_TO_HEAD_SUMMARY.claudeCode.passAt3).toBe(0.58);
    expect(HEAD_TO_HEAD_SUMMARY.passAt3DeltaPts).toBe(13.3);
    expect(HEAD_TO_HEAD_SUMMARY.passAt3Ci95Pts).toEqual([0.0, 26.7]);
    expect(HEAD_TO_HEAD_SUMMARY.passAt3PValue).toBe(0.033);
    expect(HEAD_TO_HEAD_SUMMARY.verdictFlipRate).toBe(0.26);

    expect(CAMPAIGN_CANDIDATES).toHaveLength(6);
    expect(CAMPAIGN_CANDIDATES.filter((c) => c.campaign === 1).every((c) => c.verdict !== "promoted")).toBe(
      true,
    );
    expect(CAMPAIGN_CANDIDATES.filter((c) => c.verdict === "promoted").map((c) => c.id)).toEqual(["D", "F"]);
    const candF = CAMPAIGN_CANDIDATES.find((c) => c.id === "F");
    expect(candF?.firstEvalDelta).toBe(0.13);
    expect(candF?.passesEvaluated).toBe(10);
    expect(candF?.publishedPValue).toBe(0.007);

    expect(CODEBASE_C_TRANSFER.taskCount).toBe(20);
    expect(CODEBASE_C_TRANSFER.attemptsPerTask).toBe(5);
    expect(CODEBASE_C_TRANSFER.seedSolvedCount).toBe(8);
    expect(CODEBASE_C_TRANSFER.optimizedSolvedCount).toBe(11);
    expect(CODEBASE_C_TRANSFER.relativeSolveLift).toBeCloseTo(0.375, 4);
  });
});

describe("4. Execution-Forced Review Hook Simulator", () => {
  it("models all 4 failure families summing to 22 zero-pass tasks", () => {
    expect(FAILURE_FAMILIES.map((f) => [f.id, f.count])).toEqual([
      ["contract_precision", 11],
      ["scoping", 4],
      ["verification_theater", 1],
      ["genuinely_hard", 6],
    ]);
    const total = FAILURE_FAMILIES.reduce((acc, f) => acc + f.count, 0);
    expect(total).toBe(22);
  });

  it("rescues contract_precision, scoping, and verification_theater while honestly reporting genuinely_hard as unrescued", () => {
    const rescuable = ["contract_precision", "scoping", "verification_theater"] as const;

    for (const familyId of rescuable) {
      const sim = simulateForcedReview(familyId);
      expect(sim.withoutHook.graderPassed).toBe(false);
      expect(sim.withHook.stepA_execute.label).toBe("A) EXECUTE");
      expect(sim.withHook.stepA_execute.pastedStdout.length).toBeGreaterThan(0);
      expect(sim.withHook.stepB_grep.label).toBe("B) GREP, do not recall");
      expect(sim.withHook.stepC_verdicts.some((v) => v.initialVerdict === "GAP")).toBe(true);
      expect(sim.withHook.stepC_verdicts.every((v) => v.finalVerdict === "PASS")).toBe(true);
      expect(sim.withHook.followUpAction.actionTaken).toBe("patched_and_rerun");
      expect(sim.withHook.rescued).toBe(true);
      expect(sim.withHook.graderPassed).toBe(true);
    }

    const hardSim = simulateForcedReview("genuinely_hard");
    expect(hardSim.withoutHook.graderPassed).toBe(false);
    expect(hardSim.withHook.stepA_execute.surfacedDefect).toBe(true);
    expect(hardSim.withHook.stepC_verdicts.some((v) => v.finalVerdict === "GAP")).toBe(true);
    expect(hardSim.withHook.followUpAction.actionTaken).toBe("escalated_beyond_wrapper");
    expect(hardSim.withHook.rescued).toBe(false);
    expect(hardSim.withHook.graderPassed).toBe(false);
    expect(hardSim.withHook.wrapperCeilingNote.toLowerCase()).toContain("where the wrapper stops");
  });
});
