import { useMemo, useState } from "react";
import {
  CAMPAIGN_CANDIDATES,
  CODEBASE_C_TRANSFER,
  CURATED_PR_CASES,
  CURATION_GATE_METADATA,
  FAILURE_FAMILIES,
  HEAD_TO_HEAD_SUMMARY,
  evaluatePrCuration,
  evaluatePromotionGates,
  runPairedBootstrap,
  runSplitHalfNullBand,
  simulateForcedReview,
} from "../../../src/evalHarness";
import type {
  CampaignCandidate,
  CuratedPrCase,
  FailureFamilyId,
  NullBandResult,
  PromotionVerdict,
  TransferTaskOutcome,
  TransferTaskRecord,
} from "../../../src/evalHarness";

type GatePresetId = "candidate_b" | "candidate_d" | "candidate_f" | "codebase_c";
type TransferFilter = "all" | "first_solve" | "improved" | "declined" | "unchanged";

interface GatePreset {
  readonly id: GatePresetId;
  readonly label: string;
  readonly subtitle: string;
  readonly firstEvalDelta: number;
  readonly rerunSeedScores: readonly number[];
  readonly rerunCandidateScores: readonly number[];
  readonly additionalRerunDeltas?: readonly number[];
}

const TASK_COUNT_PRESETS = [14, 20, 46, 100] as const;
const ATTEMPTS_PRESETS = [1, 3, 5, 10] as const;
const RESAMPLE_PRESETS = [
  { value: 2000, label: "2,000" },
  { value: 4000, label: "4,000 (Fast)" },
  { value: 10000, label: "10,000 (Exact)" },
] as const;

function clampUnit(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function formatSigned(value: number, digits = 3): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

function formatPct(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

function findCampaignCandidate(id: CampaignCandidate["id"]): CampaignCandidate {
  const found = CAMPAIGN_CANDIDATES.find((c) => c.id === id);
  return found ?? CAMPAIGN_CANDIDATES[0]!;
}

const CAND_B = findCampaignCandidate("B");
const CAND_D = findCampaignCandidate("D");
const CAND_F = findCampaignCandidate("F");

const GATE_PRESETS: readonly GatePreset[] = [
  {
    id: "candidate_b",
    label: "Candidate B — Prompt Mirage",
    subtitle: "Campaign 1 prompt checklist (+0.14 first eval → -0.01 re-run collapse)",
    firstEvalDelta: CAND_B.firstEvalDelta,
    rerunSeedScores: CAND_B.rerunSeedScores ?? [],
    rerunCandidateScores: CAND_B.rerunCandidateScores ?? [],
  },
  {
    id: "candidate_f",
    label: "Candidate F — Exec-Forced Hook",
    subtitle: "Campaign 2 end-of-run hook (+0.13 sustained across 10 passes, p=0.007)",
    firstEvalDelta: CAND_F.firstEvalDelta,
    rerunSeedScores: CAND_F.rerunSeedScores ?? [],
    rerunCandidateScores: CAND_F.rerunCandidateScores ?? [],
  },
  {
    id: "candidate_d",
    label: "Candidate D — Multi-Pass Hook",
    subtitle: "Borderline +0.08 confirmed across 2 re-runs via 1/√m band shrinkage",
    firstEvalDelta: CAND_D.firstEvalDelta,
    rerunSeedScores: CAND_D.rerunSeedScores ?? [],
    rerunCandidateScores: CAND_D.rerunCandidateScores ?? [],
    additionalRerunDeltas: [0.08, 0.08],
  },
  {
    id: "codebase_c",
    label: "Codebase C — Cold Transfer",
    subtitle: "Promoted hook (+0.13 dev) validated cold on 20 sealed tasks × 5 attempts",
    firstEvalDelta: CAND_F.firstEvalDelta,
    rerunSeedScores: CODEBASE_C_TRANSFER.seedScores,
    rerunCandidateScores: CODEBASE_C_TRANSFER.candidateScores,
  },
];

function verdictBadgeClass(verdict: PromotionVerdict): string {
  switch (verdict) {
    case "promoted":
      return "badge badge-ok";
    case "rejected_noise_band":
      return "badge badge-warn";
    case "rejected_failed_replication":
      return "badge badge-err";
  }
}

function verdictBannerClass(verdict: PromotionVerdict): string {
  switch (verdict) {
    case "promoted":
      return "banner banner-ok";
    case "rejected_noise_band":
      return "banner banner-warn";
    case "rejected_failed_replication":
      return "banner banner-err";
  }
}

function verdictLabel(verdict: PromotionVerdict): string {
  switch (verdict) {
    case "promoted":
      return "PROMOTED";
    case "rejected_noise_band":
      return "REJECTED · GATE 1 NOISE BAND";
    case "rejected_failed_replication":
      return "REJECTED · GATE 2 MIRAGE";
  }
}

function NullBandHistogramSvg({
  result,
  markerDelta,
  markerLabel,
}: {
  result: NullBandResult;
  markerDelta: number;
  markerLabel: string;
}) {
  const width = 560;
  const height = 228;
  const padLeft = 40;
  const padRight = 20;
  const padTop = 36;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const firstBin = result.histogram[0];
  const lastBin = result.histogram[result.histogram.length - 1];
  const histAbsMax = Math.max(
    Math.abs(firstBin?.binStart ?? 0),
    Math.abs(lastBin?.binEnd ?? 0),
  );
  const maxAbs = Math.max(histAbsMax, Math.abs(markerDelta) * 1.16, result.halfWidth * 1.32, 0.04);

  let maxCount = 1;
  for (const bin of result.histogram) {
    if (bin.count > maxCount) maxCount = bin.count;
  }

  const xScale = (val: number): number => padLeft + ((val + maxAbs) / (2 * maxAbs)) * plotW;
  const xZero = xScale(0);
  const xNegBand = xScale(-result.halfWidth);
  const xPosBand = xScale(result.halfWidth);
  const xMarker = xScale(markerDelta);
  const clearsBand = markerDelta > result.halfWidth;
  const markerColor = clearsBand
    ? "var(--ok)"
    : markerDelta <= 0
      ? "var(--err)"
      : "var(--warn)";

  const markerRelPos = (xMarker - padLeft) / plotW;
  const markerAnchor =
    markerRelPos > 0.76 ? "end" : markerRelPos < 0.24 ? "start" : "middle";
  const markerTextX =
    markerAnchor === "end"
      ? xMarker - 5
      : markerAnchor === "start"
        ? xMarker + 5
        : xMarker;

  const showEdgeTicks = Math.abs(xPosBand - (padLeft + plotW)) > 48;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Empirical split-half null distribution histogram with 95 percent null-band half-width plus or minus ${result.halfWidth.toFixed(3)}`}
      style={{ width: "100%", height: "auto", display: "block" }}
    >
      {/* Plot frame background */}
      <rect
        x={padLeft}
        y={padTop}
        width={plotW}
        height={plotH}
        rx={4}
        fill="var(--bg-subtle)"
        stroke="var(--border)"
        strokeWidth={1}
      />

      {/* Shaded 95% Null-Band zone [-halfWidth, +halfWidth] */}
      <rect
        x={xNegBand}
        y={padTop}
        width={Math.max(0, xPosBand - xNegBand)}
        height={plotH}
        fill="var(--info-soft)"
        opacity={0.78}
      />

      {/* Histogram bars */}
      {result.histogram.map((bin, idx) => {
        const bx = xScale(bin.binStart);
        const bw = Math.max(2, xScale(bin.binEnd) - bx - 1.5);
        const bh = (bin.count / maxCount) * (plotH - 12);
        const by = padTop + plotH - bh;
        return (
          <rect
            key={idx}
            x={bx}
            y={by}
            width={bw}
            height={bh}
            rx={1.5}
            fill={bin.outsideNullBand ? "var(--warn)" : "var(--accent)"}
            opacity={bin.outsideNullBand ? 0.85 : 0.72}
          >
            <title>
              {`Δ [${formatSigned(bin.binStart, 3)}, ${formatSigned(bin.binEnd, 3)}]: ${bin.count} resamples (${formatPct(bin.density)})`}
            </title>
          </rect>
        );
      })}

      {/* Center 0 line */}
      <line
        x1={xZero}
        x2={xZero}
        y1={padTop}
        y2={padTop + plotH}
        stroke="var(--border-strong)"
        strokeWidth={1}
      />

      {/* -halfWidth and +halfWidth dashed lines */}
      <line
        x1={xNegBand}
        x2={xNegBand}
        y1={padTop}
        y2={padTop + plotH}
        stroke="var(--info)"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <line
        x1={xPosBand}
        x2={xPosBand}
        y1={padTop}
        y2={padTop + plotH}
        stroke="var(--info)"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />

      {/* Test Candidate vertical marker */}
      <line
        x1={xMarker}
        x2={xMarker}
        y1={padTop - 8}
        y2={padTop + plotH}
        stroke={markerColor}
        strokeWidth={2.2}
      />
      <circle cx={xMarker} cy={padTop - 8} r={3.5} fill={markerColor} />
      <text
        x={markerTextX}
        y={padTop - 16}
        textAnchor={markerAnchor}
        fill={markerColor}
        fontSize={10.5}
        fontWeight={700}
        fontFamily="var(--font-mono)"
      >
        {`${markerLabel} (${formatSigned(markerDelta, 2)}) · ${clearsBand ? "CLEARS" : "IN NOISE"}`}
      </text>

      {/* Null-band zone caption inside top-left */}
      <text
        x={padLeft + 6}
        y={padTop + 13}
        fill="var(--ink-muted)"
        fontSize={10}
        fontFamily="var(--font-mono)"
      >
        {`95% null band ±${result.halfWidth.toFixed(3)}`}
      </text>

      {/* X-axis baseline & ticks */}
      <line
        x1={padLeft}
        x2={padLeft + plotW}
        y1={padTop + plotH}
        y2={padTop + plotH}
        stroke="var(--border-strong)"
        strokeWidth={1}
      />

      {showEdgeTicks && (
        <text
          x={padLeft}
          y={padTop + plotH + 15}
          textAnchor="start"
          fill="var(--ink-muted)"
          fontSize={10}
          fontFamily="var(--font-mono)"
        >
          {formatSigned(-maxAbs, 2)}
        </text>
      )}
      <text
        x={xNegBand}
        y={padTop + plotH + 15}
        textAnchor="middle"
        fill="var(--info)"
        fontSize={10}
        fontWeight={600}
        fontFamily="var(--font-mono)"
      >
        {`-${result.halfWidth.toFixed(3)}`}
      </text>
      <text
        x={xZero}
        y={padTop + plotH + 15}
        textAnchor="middle"
        fill="var(--ink-secondary)"
        fontSize={10}
        fontFamily="var(--font-mono)"
      >
        0.00
      </text>
      <text
        x={xPosBand}
        y={padTop + plotH + 15}
        textAnchor="middle"
        fill="var(--info)"
        fontSize={10}
        fontWeight={600}
        fontFamily="var(--font-mono)"
      >
        {`+${result.halfWidth.toFixed(3)}`}
      </text>
      {showEdgeTicks && (
        <text
          x={padLeft + plotW}
          y={padTop + plotH + 15}
          textAnchor="end"
          fill="var(--ink-muted)"
          fontSize={10}
          fontFamily="var(--font-mono)"
        >
          {formatSigned(maxAbs, 2)}
        </text>
      )}

      <text
        x={padLeft + plotW / 2}
        y={height - 6}
        textAnchor="middle"
        fill="var(--ink-muted)"
        fontSize={10}
        fontFamily="var(--font-sans)"
      >
        {`Split-Half Pass-Rate Difference Δ (Run B − Run A · ${result.resamples.toLocaleString()} resamples · seed=${result.seed})`}
      </text>
    </svg>
  );
}

function CampaignComparisonSvg({
  nullBandHalfWidth,
  selectedCandidateId,
  onSelectCandidate,
}: {
  nullBandHalfWidth: number;
  selectedCandidateId: CampaignCandidate["id"] | null;
  onSelectCandidate: (candidate: CampaignCandidate) => void;
}) {
  const width = 560;
  const rowH = 34;
  const padTop = 30;
  const padBottom = 28;
  const padLeft = 152;
  const padRight = 114;
  const plotW = width - padLeft - padRight;
  const plotH = CAMPAIGN_CANDIDATES.length * rowH;
  const height = padTop + plotH + padBottom;

  const minVal = -0.04;
  const maxVal = Math.max(0.175, nullBandHalfWidth * 1.2);
  const xScale = (val: number): number => padLeft + ((val - minVal) / (maxVal - minVal)) * plotW;
  const xZero = xScale(0);
  const xThresh = xScale(nullBandHalfWidth);

  const ticks = [0, 0.05, 0.1, 0.15];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Campaign 1 prompts versus Campaign 2 code hooks first-eval and independent re-run comparison chart"
      style={{ width: "100%", height: "auto", display: "block" }}
    >
      {/* Plot background */}
      <rect
        x={padLeft}
        y={padTop}
        width={plotW}
        height={plotH}
        rx={4}
        fill="var(--bg-subtle)"
        stroke="var(--border)"
        strokeWidth={1}
      />

      {/* Noise-band shading from max(minVal, -halfWidth) to +halfWidth */}
      <rect
        x={xScale(Math.max(minVal, -nullBandHalfWidth))}
        y={padTop}
        width={Math.max(0, xThresh - xScale(Math.max(minVal, -nullBandHalfWidth)))}
        height={plotH}
        fill="var(--info-soft)"
        opacity={0.55}
      />

      {/* Vertical grid ticks */}
      {ticks.map((tick) => {
        const tx = xScale(tick);
        return (
          <g key={tick}>
            <line
              x1={tx}
              x2={tx}
              y1={padTop}
              y2={padTop + plotH}
              stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"}
              strokeWidth={tick === 0 ? 1.2 : 0.8}
            />
            <text
              x={tx}
              y={padTop + plotH + 15}
              textAnchor="middle"
              fill="var(--ink-muted)"
              fontSize={10}
              fontFamily="var(--font-mono)"
            >
              {tick === 0 ? "0.00" : `+${tick.toFixed(2)}`}
            </text>
          </g>
        );
      })}

      {/* +Null-Band vertical threshold line */}
      <line
        x1={xThresh}
        x2={xThresh}
        y1={padTop - 4}
        y2={padTop + plotH}
        stroke="var(--info)"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <text
        x={Math.min(xThresh, padLeft + plotW - 14)}
        y={padTop - 10}
        textAnchor="middle"
        fill="var(--info)"
        fontSize={10}
        fontWeight={700}
        fontFamily="var(--font-mono)"
      >
        {`+Null Band (+${nullBandHalfWidth.toFixed(3)})`}
      </text>

      {/* Campaign 1 vs Campaign 2 divider */}
      <line
        x1={4}
        x2={width - 4}
        y1={padTop + 3 * rowH}
        y2={padTop + 3 * rowH}
        stroke="var(--border-strong)"
        strokeWidth={1}
        strokeDasharray="3 3"
      />

      {/* Candidate rows */}
      {CAMPAIGN_CANDIDATES.map((cand, idx) => {
        const cy = padTop + idx * rowH + rowH / 2;
        const xFirst = xScale(cand.firstEvalDelta);
        const xRerun = cand.rerunDelta !== null ? xScale(cand.rerunDelta) : null;
        const isSelected = selectedCandidateId === cand.id;
        const isMirage = cand.verdict === "rejected_failed_replication";
        const isPromoted = cand.verdict === "promoted";

        const barColor = isPromoted
          ? "var(--ok)"
          : isMirage
            ? "var(--warn)"
            : "var(--ink-muted)";

        const statusText = isPromoted
          ? cand.publishedPValue !== null
            ? `+${cand.rerunDelta?.toFixed(2) ?? cand.firstEvalDelta.toFixed(2)} p=${cand.publishedPValue.toFixed(3)}`
            : `+${cand.firstEvalDelta.toFixed(2)} ×${cand.passesEvaluated} OK`
          : isMirage
            ? `+0.14 → -0.01 MIRAGE`
            : `${formatSigned(cand.firstEvalDelta, 2)} NOISE`;

        const statusColor = isPromoted
          ? "var(--ok)"
          : isMirage
            ? "var(--err)"
            : "var(--ink-muted)";

        return (
          <g
            key={cand.id}
            onClick={() => onSelectCandidate(cand)}
            style={{ cursor: "pointer" }}
          >
            <title>{`${cand.label} (${cand.campaignName}): ${cand.takeaway}`}</title>
            {isSelected && (
              <rect
                x={2}
                y={padTop + idx * rowH + 2}
                width={width - 4}
                height={rowH - 4}
                rx={4}
                fill="var(--accent-soft)"
                opacity={0.55}
              />
            )}

            {/* Left candidate name */}
            <text
              x={8}
              y={cy - 1}
              fill={isSelected ? "var(--accent)" : "var(--ink)"}
              fontSize={10.5}
              fontWeight={isSelected || isPromoted || isMirage ? 700 : 600}
              fontFamily="var(--font-sans)"
            >
              {cand.label}
            </text>
            <text
              x={8}
              y={cy + 10}
              fill="var(--ink-muted)"
              fontSize={9}
              fontFamily="var(--font-mono)"
            >
              {cand.campaign === 1 ? "C1 · Prompt" : "C2 · Code Hook"}
            </text>

            {/* First-eval horizontal bar */}
            <rect
              x={Math.min(xZero, xFirst)}
              y={cy - 6}
              width={Math.max(2, Math.abs(xFirst - xZero))}
              height={12}
              rx={3}
              fill={barColor}
              opacity={isMirage ? 0.38 : isPromoted ? 0.35 : 0.28}
            />

            {/* First-eval dot (hollow) */}
            <circle
              cx={xFirst}
              cy={cy}
              r={4.5}
              fill="var(--bg-elevated)"
              stroke={barColor}
              strokeWidth={2}
            />

            {/* Independent Re-run connector & dot */}
            {xRerun !== null && (
              <>
                <line
                  x1={xFirst}
                  x2={xRerun}
                  y1={cy}
                  y2={cy}
                  stroke={isMirage ? "var(--err)" : "var(--ok)"}
                  strokeWidth={2}
                  strokeDasharray={isMirage ? "3 2" : undefined}
                />
                {isMirage && (
                  <polygon
                    points={`${xRerun + 8},${cy - 4} ${xRerun + 2},${cy} ${xRerun + 8},${cy + 4}`}
                    fill="var(--err)"
                  />
                )}
                <circle
                  cx={xRerun}
                  cy={cy}
                  r={4.8}
                  fill={isMirage ? "var(--err)" : "var(--ok)"}
                />
              </>
            )}

            {/* Right-side verdict callout */}
            <text
              x={padLeft + plotW + 8}
              y={cy + 3.5}
              fill={statusColor}
              fontSize={9.5}
              fontWeight={700}
              fontFamily="var(--font-mono)"
            >
              {statusText}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function CodebaseTransferDumbbellSvg({ tasks }: { tasks: readonly TransferTaskRecord[] }) {
  const width = 900;
  const rowH = 26;
  const padTop = 30;
  const padBottom = 22;
  const plotLeft = 318;
  const plotRight = 728;
  const plotW = plotRight - plotLeft;
  const height = padTop + Math.max(1, tasks.length) * rowH + padBottom;

  const xScale = (score: number): number => plotLeft + clampUnit(score) * plotW;
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1.0];

  const badgeSpec = (
    outcome: TransferTaskOutcome,
  ): { label: string; bg: string; fg: string; stroke: string } => {
    switch (outcome) {
      case "first_solve":
        return {
          label: "FIRST SOLVE",
          bg: "var(--ok-soft)",
          fg: "var(--ok)",
          stroke: "var(--ok-border)",
        };
      case "improved":
        return {
          label: "IMPROVED",
          bg: "var(--accent-soft)",
          fg: "var(--accent)",
          stroke: "var(--accent-border)",
        };
      case "regressed_to_zero":
        return {
          label: "REGRESSED",
          bg: "var(--err-soft)",
          fg: "var(--err)",
          stroke: "var(--err-border)",
        };
      case "declined":
        return {
          label: "DECLINED",
          bg: "var(--warn-soft)",
          fg: "var(--warn)",
          stroke: "var(--warn-border)",
        };
      case "unchanged":
        return {
          label: "UNCHANGED",
          bg: "var(--bg-subtle)",
          fg: "var(--ink-muted)",
          stroke: "var(--border)",
        };
    }
  };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Codebase C 20-task cold transfer dumbbell plot comparing seed pass rate versus execution-forced hook pass rate"
      style={{ width: "100%", height: "auto", display: "block" }}
    >
      {/* Column headers */}
      <text
        x={10}
        y={18}
        fill="var(--ink-muted)"
        fontSize={10}
        fontWeight={700}
        fontFamily="var(--font-sans)"
      >
        HELD-OUT TASK (CODEBASE C · 5 ATTEMPTS EACH)
      </text>
      <text
        x={plotLeft + plotW / 2}
        y={12}
        textAnchor="middle"
        fill="var(--ink-muted)"
        fontSize={10}
        fontWeight={700}
        fontFamily="var(--font-sans)"
      >
        PASS RATE (SEED ○ → HOOK ●)
      </text>
      <text
        x={plotRight + 14}
        y={18}
        fill="var(--ink-muted)"
        fontSize={10}
        fontWeight={700}
        fontFamily="var(--font-sans)"
      >
        Δ &amp; STATUS
      </text>

      {/* Grid lines */}
      {ticks.map((t) => {
        const tx = xScale(t);
        return (
          <g key={t}>
            <line
              x1={tx}
              x2={tx}
              y1={padTop}
              y2={padTop + tasks.length * rowH}
              stroke="var(--border)"
              strokeWidth={t === 0 || t === 1 ? 1.1 : 0.75}
              strokeDasharray={t === 0 || t === 1 ? undefined : "2 3"}
            />
            <text
              x={tx}
              y={padTop + tasks.length * rowH + 15}
              textAnchor="middle"
              fill="var(--ink-muted)"
              fontSize={9.5}
              fontFamily="var(--font-mono)"
            >
              {t.toFixed(1)}
            </text>
          </g>
        );
      })}

      {/* Task rows */}
      {tasks.map((task, idx) => {
        const yTop = padTop + idx * rowH;
        const cy = yTop + rowH / 2;
        const xSeed = xScale(task.seedScore);
        const xCand = xScale(task.candidateScore);
        const gained = task.delta > 0;
        const lost = task.delta < 0;
        const lineColor = gained ? "var(--ok)" : lost ? "var(--err)" : "var(--border-strong)";
        const dotColor = gained ? "var(--ok)" : lost ? "var(--err)" : "var(--ink-muted)";
        const badge = badgeSpec(task.outcome);

        return (
          <g key={task.id}>
            {idx % 2 === 0 && (
              <rect
                x={0}
                y={yTop}
                width={width}
                height={rowH}
                fill="var(--bg-subtle)"
                opacity={0.45}
              />
            )}

            {/* Task ID + label */}
            <text
              x={10}
              y={cy + 3.5}
              fill="var(--ink)"
              fontSize={10.5}
              fontWeight={700}
              fontFamily="var(--font-mono)"
            >
              {task.id}
            </text>
            <text
              x={54}
              y={cy + 3.5}
              fill={task.outcome === "unchanged" ? "var(--ink-secondary)" : "var(--ink)"}
              fontSize={11}
              fontWeight={task.outcome === "first_solve" ? 600 : 400}
              fontFamily="var(--font-sans)"
            >
              {task.label}
            </text>

            {/* Baseline rail */}
            <line
              x1={plotLeft}
              x2={plotRight}
              y1={cy}
              y2={cy}
              stroke="var(--border)"
              strokeWidth={1}
              opacity={0.7}
            />

            {/* Dumbbell segment */}
            {Math.abs(xCand - xSeed) > 0.5 && (
              <line
                x1={xSeed}
                x2={xCand}
                y1={cy}
                y2={cy}
                stroke={lineColor}
                strokeWidth={3}
                strokeLinecap="round"
              />
            )}

            {/* Hollow seed dot */}
            <circle
              cx={xSeed}
              cy={cy}
              r={5}
              fill="var(--bg-elevated)"
              stroke="var(--ink-secondary)"
              strokeWidth={2}
            >
              <title>{`${task.id} Seed: ${task.seedScore.toFixed(2)}`}</title>
            </circle>

            {/* Filled hook dot */}
            <circle
              cx={xCand}
              cy={cy}
              r={task.delta === 0 ? 2.6 : 5.2}
              fill={dotColor}
            >
              <title>{`${task.id} Hook: ${task.candidateScore.toFixed(2)} (${formatSigned(task.delta, 2)})`}</title>
            </circle>

            {/* Delta text */}
            <text
              x={plotRight + 14}
              y={cy + 3.5}
              fill={dotColor}
              fontSize={10.5}
              fontWeight={700}
              fontFamily="var(--font-mono)"
            >
              {formatSigned(task.delta, 2)}
            </text>

            {/* Outcome badge */}
            <rect
              x={plotRight + 66}
              y={cy - 8.5}
              width={92}
              height={17}
              rx={8.5}
              fill={badge.bg}
              stroke={badge.stroke}
              strokeWidth={1}
            />
            <text
              x={plotRight + 112}
              y={cy + 3}
              textAnchor="middle"
              fill={badge.fg}
              fontSize={9}
              fontWeight={700}
              fontFamily="var(--font-mono)"
            >
              {badge.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function EvalHarnessView() {
  // Section A — Null-Band Simulator Controls
  const [taskCount, setTaskCount] = useState<number>(46);
  const [attemptsPerTask, setAttemptsPerTask] = useState<number>(3);
  const [flipRate, setFlipRate] = useState<number>(0.26);
  const [basePassRate, setBasePassRate] = useState<number>(0.5);
  const [resamples, setResamples] = useState<number>(4000);

  // Section A — Campaign & Two-Gate Promotion Tester Controls
  const [selectedPresetId, setSelectedPresetId] = useState<GatePresetId>("candidate_b");
  const [selectedCampaignId, setSelectedCampaignId] = useState<CampaignCandidate["id"] | null>("B");
  const [firstEvalDelta, setFirstEvalDelta] = useState<number>(CAND_B.firstEvalDelta);
  const [rerunLiftShift, setRerunLiftShift] = useState<number>(0);

  // Section B — PR Curation Gate Inspector Controls
  const [selectedPrId, setSelectedPrId] = useState<string>(CURATED_PR_CASES[0]?.id ?? "EC-01");
  const [customPrompts, setCustomPrompts] = useState<Record<string, string>>({});

  // Section C — Forced Review Simulator & Codebase C Transfer Controls
  const [selectedFamilyId, setSelectedFamilyId] = useState<FailureFamilyId>("contract_precision");
  const [transferFilter, setTransferFilter] = useState<TransferFilter>("all");

  // Live Null-Band calculation
  const nullBand = useMemo(
    () =>
      runSplitHalfNullBand({
        taskCount,
        attemptsPerTask,
        basePassRate,
        flipRate,
        resamples,
        seed: 42,
        histogramBins: 25,
      }),
    [taskCount, attemptsPerTask, basePassRate, flipRate, resamples],
  );

  // Active Gate Preset
  const activePreset = useMemo(
    () => GATE_PRESETS.find((p) => p.id === selectedPresetId) ?? GATE_PRESETS[0]!,
    [selectedPresetId],
  );

  const adjustedRerunCandidateScores = useMemo(() => {
    if (Math.abs(rerunLiftShift) < 1e-9) {
      return activePreset.rerunCandidateScores;
    }
    return activePreset.rerunCandidateScores.map((score) => clampUnit(score + rerunLiftShift));
  }, [activePreset, rerunLiftShift]);

  const gateResult = useMemo(
    () =>
      evaluatePromotionGates({
        firstEvalDelta,
        nullBandHalfWidth: nullBand.halfWidth,
        rerunSeedScores: activePreset.rerunSeedScores,
        rerunCandidateScores: adjustedRerunCandidateScores,
        additionalRerunDeltas:
          Math.abs(rerunLiftShift) < 1e-9 ? activePreset.additionalRerunDeltas : undefined,
        alpha: 0.05,
        resamples,
        seed: 1337,
      }),
    [
      firstEvalDelta,
      nullBand.halfWidth,
      activePreset,
      adjustedRerunCandidateScores,
      rerunLiftShift,
      resamples,
    ],
  );

  const handleSelectPreset = (preset: GatePreset) => {
    setSelectedPresetId(preset.id);
    setFirstEvalDelta(preset.firstEvalDelta);
    setRerunLiftShift(0);
    if (preset.id === "candidate_b") setSelectedCampaignId("B");
    else if (preset.id === "candidate_d") setSelectedCampaignId("D");
    else if (preset.id === "candidate_f") setSelectedCampaignId("F");
    else setSelectedCampaignId(null);
  };

  const handleSelectCampaignRow = (cand: CampaignCandidate) => {
    setSelectedCampaignId(cand.id);
    if (cand.id === "B") {
      handleSelectPreset(GATE_PRESETS[0]!);
    } else if (cand.id === "F") {
      handleSelectPreset(GATE_PRESETS[1]!);
    } else if (cand.id === "D") {
      handleSelectPreset(GATE_PRESETS[2]!);
    } else {
      setFirstEvalDelta(cand.firstEvalDelta);
      setRerunLiftShift(0);
    }
  };

  // Section B: Live evaluation of all 8 curated PR cases
  const allPrResults = useMemo(
    () =>
      CURATED_PR_CASES.map((prCase) => ({
        prCase,
        result: evaluatePrCuration(prCase),
      })),
    [],
  );

  const selectedPrCase: CuratedPrCase = useMemo(
    () => CURATED_PR_CASES.find((p) => p.id === selectedPrId) ?? CURATED_PR_CASES[0]!,
    [selectedPrId],
  );

  const activePromptText = customPrompts[selectedPrCase.id] ?? selectedPrCase.strippedPrompt;
  const promptIsEdited = activePromptText !== selectedPrCase.strippedPrompt;

  const selectedPrEvaluation = useMemo(
    () =>
      evaluatePrCuration({
        ...selectedPrCase,
        strippedPrompt: activePromptText,
      }),
    [selectedPrCase, activePromptText],
  );

  // Section C: Forced review simulation + Codebase C paired bootstrap
  const forcedReview = useMemo(
    () => simulateForcedReview(selectedFamilyId),
    [selectedFamilyId],
  );

  const codebaseCBootstrap = useMemo(
    () =>
      runPairedBootstrap(
        CODEBASE_C_TRANSFER.seedScores,
        CODEBASE_C_TRANSFER.candidateScores,
        10000,
        1337,
      ),
    [],
  );

  const filteredTransferTasks = useMemo(() => {
    switch (transferFilter) {
      case "all":
        return CODEBASE_C_TRANSFER.tasks;
      case "first_solve":
        return CODEBASE_C_TRANSFER.tasks.filter((t) => t.outcome === "first_solve");
      case "improved":
        return CODEBASE_C_TRANSFER.tasks.filter(
          (t) => t.outcome === "improved" || t.outcome === "first_solve",
        );
      case "declined":
        return CODEBASE_C_TRANSFER.tasks.filter(
          (t) => t.outcome === "declined" || t.outcome === "regressed_to_zero",
        );
      case "unchanged":
        return CODEBASE_C_TRANSFER.tasks.filter((t) => t.outcome === "unchanged");
    }
  }, [transferFilter]);

  const activeCampaignRecord = useMemo(
    () => CAMPAIGN_CANDIDATES.find((c) => c.id === selectedCampaignId) ?? null,
    [selectedCampaignId],
  );

  const acceptedPrCount = allPrResults.filter((item) => item.result.accepted).length;
  const rejectedPrCount = allPrResults.length - acceptedPrCount;

  return (
    <div className="stack">
      {/* Top Intro & Monograph Attribution */}
      <div className="page-intro">
        <div>
          <h2>Rollback-Contract &amp; Null-Band Evaluation Workbench</h2>
          <p>
            Interactive statistical and curation engine grounded in InstaLILY Engineering&apos;s{" "}
            {HEAD_TO_HEAD_SUMMARY.publishedDate} monograph,{" "}
            <a
              href={HEAD_TO_HEAD_SUMMARY.paperUrl}
              target="_blank"
              rel="noreferrer"
            >
              <em>{HEAD_TO_HEAD_SUMMARY.paperTitle}</em>
            </a>
            : split-half noise bands, two-gate promotion against lucky mirages, 8 automated
            rollback-contract PR gates, and execution-forced review hooks.
          </p>
        </div>
        <div className="row">
          <span className="badge badge-info">Model: {HEAD_TO_HEAD_SUMMARY.model}</span>
          <span className="badge badge-accent">Seeded Mulberry32 Engine</span>
        </div>
      </div>

      {/* Head-to-Head Summary Strip (4 stat cards) */}
      <div className="grid-4">
        <div className="stat-card">
          <div className="stat-label">{HEAD_TO_HEAD_SUMMARY.benchmark}</div>
          <div className="stat-value">
            {HEAD_TO_HEAD_SUMMARY.taskCount} × {HEAD_TO_HEAD_SUMMARY.attemptsPerTask} ={" "}
            {HEAD_TO_HEAD_SUMMARY.totalTrials}
          </div>
          <div className="stat-detail">
            {HEAD_TO_HEAD_SUMMARY.taskCount} tasks × {HEAD_TO_HEAD_SUMMARY.attemptsPerTask}{" "}
            attempts = {HEAD_TO_HEAD_SUMMARY.totalTrials} trials across both harnesses
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Behavioral pass@3</div>
          <div className="stat-value" style={{ color: "var(--ok)" }}>
            {Math.round(HEAD_TO_HEAD_SUMMARY.lily.passAt3 * 100)}% vs{" "}
            {Math.round(HEAD_TO_HEAD_SUMMARY.claudeCode.passAt3 * 100)}%
          </div>
          <div className="stat-detail">
            Lily {Math.round(HEAD_TO_HEAD_SUMMARY.lily.passAt3 * 100)}% vs Claude Code{" "}
            {Math.round(HEAD_TO_HEAD_SUMMARY.claudeCode.passAt3 * 100)}%, +
            {HEAD_TO_HEAD_SUMMARY.passAt3DeltaPts.toFixed(1)} pts, p=
            {HEAD_TO_HEAD_SUMMARY.passAt3PValue.toFixed(3)}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Single-Run Verdict Flip Rate</div>
          <div className="stat-value" style={{ color: "var(--warn)" }}>
            {Math.round(HEAD_TO_HEAD_SUMMARY.verdictFlipRate * 100)}%
          </div>
          <div className="stat-detail">
            Pure sampling variance on a frozen agent — sets the empirical null band
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Cold Transfer · Codebase C</div>
          <div className="stat-value" style={{ color: "var(--accent)" }}>
            {CODEBASE_C_TRANSFER.seedSolvedCount}/{CODEBASE_C_TRANSFER.taskCount} →{" "}
            {CODEBASE_C_TRANSFER.optimizedSolvedCount}/{CODEBASE_C_TRANSFER.taskCount}
          </div>
          <div className="stat-detail">
            +{formatPct(CODEBASE_C_TRANSFER.relativeSolveLift, 1)} solved (40% → 55%), p=
            {CODEBASE_C_TRANSFER.publishedPValue.toFixed(3)}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SECTION A: Live Split-Half Null-Band & Two-Gate Candidate Tester      */}
      {/* ===================================================================== */}
      <div className="grid-2">
        {/* Left Card: Live Split-Half Null-Band Simulator */}
        <section className="card stack" aria-label="Split-half null-band simulator">
          <div>
            <div className="row-between">
              <h3 className="card-title">
                Section A1 · Split-Half Null-Band Simulator
              </h3>
              <span className="badge badge-info mono">
                {taskCount}×{attemptsPerTask} = {taskCount * attemptsPerTask} trials/run
              </span>
            </div>
            <p className="card-sub">
              Simulates two identical runs of the same frozen agent calibrated to the empirical
              verdict flip rate to measure the 95% noise floor before evaluating any harness edit.
            </p>
          </div>

          {/* Preset & slider controls */}
          <div className="card-subtle stack" style={{ gap: 12 }}>
            <div className="row-between">
              <div>
                <span className="field-label">Task Count (N)</span>
                <div className="row" style={{ gap: 6 }}>
                  {TASK_COUNT_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="chip"
                      aria-pressed={taskCount === n}
                      onClick={() => setTaskCount(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="field-label">Attempts / Task (K)</span>
                <div className="row" style={{ gap: 6 }}>
                  {ATTEMPTS_PRESETS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      className="chip"
                      aria-pressed={attemptsPerTask === k}
                      onClick={() => setAttemptsPerTask(k)}
                    >
                      {k}×
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 12 }}>
              <label style={{ display: "block" }}>
                <div className="row-between">
                  <span className="field-label" style={{ marginBottom: 2 }}>
                    Verdict Flip Rate
                  </span>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {formatPct(flipRate, 0)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.4}
                  step={0.01}
                  value={flipRate}
                  onChange={(e) => setFlipRate(Number(e.target.value))}
                  style={{ width: "100%", accentColor: "var(--accent)" }}
                />
              </label>

              <label style={{ display: "block" }}>
                <div className="row-between">
                  <span className="field-label" style={{ marginBottom: 2 }}>
                    Base Pass Rate (μ)
                  </span>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {formatPct(basePassRate, 0)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={0.8}
                  step={0.02}
                  value={basePassRate}
                  onChange={(e) => setBasePassRate(Number(e.target.value))}
                  style={{ width: "100%", accentColor: "var(--accent)" }}
                />
              </label>
            </div>

            <div className="row-between">
              <div className="row" style={{ gap: 6 }}>
                <span className="field-label" style={{ marginBottom: 0 }}>
                  Resamples:
                </span>
                {RESAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className="chip"
                    aria-pressed={resamples === preset.value}
                    onClick={() => setResamples(preset.value)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {resamples !== 10000 && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => setResamples(10000)}
                >
                  Run 10,000 Exact
                </button>
              )}
            </div>
          </div>

          {/* Computed Null-Band readouts */}
          <div className="grid-3" style={{ gap: 10 }}>
            <div className="card-subtle" style={{ padding: "9px 11px" }}>
              <div className="stat-label">95% Null-Band (±δ)</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: "var(--info)" }}>
                ±{nullBand.halfWidth.toFixed(3)}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                ±{(nullBand.halfWidth * 100).toFixed(1)} pass-rate pts
              </div>
            </div>

            <div className="card-subtle" style={{ padding: "9px 11px" }}>
              <div className="stat-label">Empirical StdDev</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                {nullBand.stdDev.toFixed(4)}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                Theory σ = {nullBand.theoreticalStdDev.toFixed(4)}
              </div>
            </div>

            <div className="card-subtle" style={{ padding: "9px 11px" }}>
              <div className="stat-label">95% Empirical CI</div>
              <div className="mono" style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4 }}>
                [{formatSigned(nullBand.ciLow, 3)}, {formatSigned(nullBand.ciHigh, 3)}]
              </div>
              <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginTop: 2 }}>
                Realized flip {formatPct(nullBand.realizedFlipRate, 1)}
              </div>
            </div>
          </div>

          {/* Inline SVG Empirical Histogram */}
          <div>
            <NullBandHistogramSvg
              result={nullBand}
              markerDelta={firstEvalDelta}
              markerLabel="Test Δ"
            />
            <div
              className="row"
              style={{ marginTop: 6, fontSize: 11.5, color: "var(--ink-muted)", gap: 14 }}
            >
              <span className="row" style={{ gap: 5 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 2,
                    background: "var(--accent)",
                    display: "inline-block",
                    opacity: 0.78,
                  }}
                />
                Within 95% null band
              </span>
              <span className="row" style={{ gap: 5 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 2,
                    background: "var(--warn)",
                    display: "inline-block",
                  }}
                />
                5% false-positive tail
              </span>
              <span className="row" style={{ gap: 5 }}>
                <span
                  style={{
                    width: 10,
                    height: 3,
                    background: "var(--ok)",
                    display: "inline-block",
                  }}
                />
                Active Gate Tester Δ
              </span>
            </div>
          </div>
        </section>

        {/* Right Card: Campaign 1 vs Campaign 2 Replay + Custom Two-Gate Tester */}
        <section className="card stack" aria-label="Campaign replay and two-gate promotion tester">
          <div>
            <div className="row-between">
              <h3 className="card-title">
                Section A2 · Campaign Replay &amp; Two-Gate Tester
              </h3>
              <div className="row" style={{ gap: 6 }}>
                <span className="badge badge-err">C1 Prompts: 0/3</span>
                <span className="badge badge-ok">C2 Code Hooks: 2/15</span>
              </div>
            </div>
            <p className="card-sub">
              Click any published candidate below to compare First Eval (○) vs Independent Re-run
              (●) against the live null band. Notice Candidate B&apos;s +0.14 → -0.01 mirage vs
              Candidate F&apos;s +0.13 (p=0.007) survivor.
            </p>
          </div>

          {/* Campaign Comparison SVG */}
          <div>
            <CampaignComparisonSvg
              nullBandHalfWidth={nullBand.halfWidth}
              selectedCandidateId={selectedCampaignId}
              onSelectCandidate={handleSelectCampaignRow}
            />
            {activeCampaignRecord && (
              <div
                className="card-subtle"
                style={{ marginTop: 8, padding: "8px 10px", fontSize: 12 }}
              >
                <strong>{activeCampaignRecord.label}</strong>{" "}
                <span style={{ color: "var(--ink-muted)" }}>
                  ({activeCampaignRecord.campaignName})
                </span>
                : {activeCampaignRecord.takeaway}
              </div>
            )}
          </div>

          {/* Interactive Two-Gate Promotion Tester */}
          <div className="card-subtle stack" style={{ gap: 11 }}>
            <div className="row-between">
              <span className="field-label" style={{ marginBottom: 0 }}>
                Interactive Two-Gate Promotion Tester
              </span>
              <span className={verdictBadgeClass(gateResult.verdict)}>
                {verdictLabel(gateResult.verdict)}
              </span>
            </div>

            {/* Preset Chips */}
            <div className="row" style={{ gap: 6 }}>
              {GATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="chip"
                  aria-pressed={selectedPresetId === preset.id}
                  onClick={() => handleSelectPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
              {activePreset.subtitle}
            </div>

            {/* Sliders for First-Eval Delta and Re-run Pass Lift Shift */}
            <div className="grid-2" style={{ gap: 12 }}>
              <label style={{ display: "block" }}>
                <div className="row-between">
                  <span className="field-label" style={{ marginBottom: 2 }}>
                    First-Eval Delta (Gate 1)
                  </span>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {formatSigned(firstEvalDelta, 2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-0.05}
                  max={0.25}
                  step={0.01}
                  value={firstEvalDelta}
                  onChange={(e) => setFirstEvalDelta(Number(e.target.value))}
                  style={{ width: "100%", accentColor: "var(--accent)" }}
                />
              </label>

              <label style={{ display: "block" }}>
                <div className="row-between">
                  <span className="field-label" style={{ marginBottom: 2 }}>
                    Re-run Pass Lift Shift (Gate 2)
                  </span>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {formatSigned(rerunLiftShift, 2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-0.15}
                  max={0.18}
                  step={0.01}
                  value={rerunLiftShift}
                  onChange={(e) => setRerunLiftShift(Number(e.target.value))}
                  style={{ width: "100%", accentColor: "var(--accent)" }}
                />
              </label>
            </div>

            {/* Gate 1 & Gate 2 Live Readouts */}
            <div className="grid-2" style={{ gap: 10 }}>
              <div
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                  padding: "10px 11px",
                }}
              >
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <strong style={{ fontSize: 12 }}>Gate 1 · Null Band</strong>
                  <span className={gateResult.gate1.passed ? "badge badge-ok" : "badge badge-err"}>
                    {gateResult.gate1.passed ? "PASS" : "FAIL"}
                  </span>
                </div>
                <div className="mono" style={{ fontSize: 12, marginBottom: 4 }}>
                  Δ {formatSigned(gateResult.gate1.firstEvalDelta, 3)} vs ±
                  {gateResult.gate1.effectiveNullBandHalfWidth.toFixed(3)}
                  {gateResult.gate1.clearedViaMultiPass && " (√3 multi-pass)"}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                  {gateResult.gate1.reason}
                </div>
              </div>

              <div
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                  padding: "10px 11px",
                }}
              >
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <strong style={{ fontSize: 12 }}>Gate 2 · Re-run Bootstrap</strong>
                  <span className={gateResult.gate2.passed ? "badge badge-ok" : "badge badge-err"}>
                    {gateResult.gate2.passed ? "PASS" : "FAIL"}
                  </span>
                </div>
                {gateResult.gate2.bootstrap ? (
                  <>
                    <div className="mono" style={{ fontSize: 12, marginBottom: 4 }}>
                      Δ {formatSigned(gateResult.gate2.bootstrap.observedDelta, 3)} · p=
                      {gateResult.gate2.bootstrap.pValue.toFixed(3)}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                      95% CI [{formatSigned(gateResult.gate2.bootstrap.ciLow, 3)},{" "}
                      {formatSigned(gateResult.gate2.bootstrap.ciHigh, 3)}] · +
                      {gateResult.gate2.bootstrap.improved}/-{gateResult.gate2.bootstrap.declined} (
                      {gateResult.gate2.bootstrap.firstSolves} first solves)
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                    {gateResult.gate2.reason}
                  </div>
                )}
              </div>
            </div>

            <div className={verdictBannerClass(gateResult.verdict)}>
              <strong>Verdict:</strong> {gateResult.summary}
            </div>
          </div>
        </section>
      </div>

      {/* ===================================================================== */}
      {/* SECTION B: 8 Automated PR Curation Gates                              */}
      {/* ===================================================================== */}
      <section className="card stack" aria-label="Automated PR curation gates">
        <div className="row-between">
          <div>
            <h3 className="card-title">
              Section B · 8 Automated PR Curation Gates (Rollback-Contract Invariant)
            </h3>
            <p className="card-sub" style={{ marginBottom: 0 }}>
              Every task is mined from a real shipped PR rewound to its base commit. Unpatched
              base must fail with a genuine behavioral assertion (never an ImportError), oracle
              must pass, and plain-English specs must leak zero file paths or symbols.
            </p>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <span className="badge badge-ok">{acceptedPrCount} Accepted (edge-connector)</span>
            <span className="badge badge-err">{rejectedPrCount} Rejected Traps</span>
          </div>
        </div>

        <div className="grid-sidebar">
          {/* Left PR Case Selector List */}
          <div className="stack" style={{ gap: 8 }}>
            {allPrResults.map(({ prCase, result }) => {
              const isSelected = prCase.id === selectedPrCase.id;
              return (
                <button
                  key={prCase.id}
                  type="button"
                  onClick={() => setSelectedPrId(prCase.id)}
                  style={{
                    textAlign: "left",
                    padding: "10px 12px",
                    borderRadius: "var(--radius-sm)",
                    border: `1px solid ${isSelected ? "var(--accent)" : "var(--border)"}`,
                    background: isSelected ? "var(--accent-soft)" : "var(--bg-elevated)",
                    cursor: "pointer",
                    transition: "border-color 120ms ease, background 120ms ease",
                  }}
                >
                  <div className="row-between" style={{ marginBottom: 3 }}>
                    <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                      {prCase.id}
                    </span>
                    <span className={result.accepted ? "badge badge-ok" : "badge badge-err"}>
                      {result.accepted ? "ACCEPTED" : "REJECTED"} · {result.passedCount}/
                      {result.totalGates}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: "var(--ink)",
                      marginBottom: 3,
                    }}
                  >
                    {prCase.title.replace(`${prCase.id}: `, "")}
                  </div>
                  <div
                    className="row-between"
                    style={{ fontSize: 11, color: "var(--ink-muted)" }}
                  >
                    <span className="mono">
                      {prCase.repo}@{prCase.commitSha}
                    </span>
                    <span>{prCase.category}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Live PR Gate Inspector */}
          <div className="stack" style={{ gap: 14 }}>
            <div className="card-subtle">
              <div className="row-between" style={{ marginBottom: 6 }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: 15 }}>{selectedPrCase.title}</h4>
                  <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                    {selectedPrCase.repo} · base {selectedPrCase.baseSha} → oracle{" "}
                    {selectedPrCase.commitSha} · {selectedPrCase.filesChanged} files ·{" "}
                    {selectedPrCase.intentCount} intent
                    {selectedPrCase.intentCount === 1 ? "" : "s"} ·{" "}
                    {selectedPrCase.behavioralLinesChanged} behavioral LOC
                  </div>
                </div>
                <span
                  className={
                    selectedPrEvaluation.accepted ? "badge badge-ok" : "badge badge-err"
                  }
                >
                  {selectedPrEvaluation.accepted ? "ACCEPTED" : "REJECTED"} (
                  {selectedPrEvaluation.passedCount}/{selectedPrEvaluation.totalGates} Gates)
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink-secondary)" }}>
                {selectedPrCase.notes}
              </p>
            </div>

            {/* Stripped Plain-English Spec + Live Leak Detector */}
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm)",
                padding: 12,
                background: "var(--bg-elevated)",
              }}
            >
              <div className="row-between" style={{ marginBottom: 6 }}>
                <span className="field-label" style={{ marginBottom: 0 }}>
                  Stripped Plain-English Spec (Live Leak Detector)
                </span>
                <div className="row" style={{ gap: 6 }}>
                  {selectedPrEvaluation.detectedPromptLeaks.length === 0 ? (
                    <span className="badge badge-ok">0 Implementation Leaks</span>
                  ) : (
                    <span className="badge badge-err">
                      {selectedPrEvaluation.detectedPromptLeaks.length} Leak
                      {selectedPrEvaluation.detectedPromptLeaks.length === 1 ? "" : "s"} Caught
                    </span>
                  )}
                  {promptIsEdited && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        setCustomPrompts((prev) => {
                          const next = { ...prev };
                          delete next[selectedPrCase.id];
                          return next;
                        })
                      }
                    >
                      Reset Spec
                    </button>
                  )}
                </div>
              </div>

              <textarea
                className="textarea"
                rows={3}
                value={activePromptText}
                onChange={(e) =>
                  setCustomPrompts((prev) => ({
                    ...prev,
                    [selectedPrCase.id]: e.target.value,
                  }))
                }
                aria-label="Stripped plain-English task specification"
              />

              <div
                className="row-between"
                style={{ marginTop: 6, fontSize: 11.5, color: "var(--ink-muted)" }}
              >
                <span>
                  Try adding a symbol like <code>Hub.open</code> or{" "}
                  <code>internal/connector/serve.go</code> to trip Gate 4 live.
                </span>
                {selectedPrEvaluation.detectedPromptLeaks.length > 0 && (
                  <div className="row" style={{ gap: 4 }}>
                    {selectedPrEvaluation.detectedPromptLeaks.map((leak) => (
                      <span key={leak} className="badge badge-err mono">
                        {leak}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Base Commit Output vs Oracle Status */}
            <div className="grid-2" style={{ gap: 12 }}>
              <div className="card-subtle stack" style={{ gap: 6 }}>
                <div className="row-between">
                  <strong style={{ fontSize: 12.5 }}>
                    Base Commit ({selectedPrCase.baseSha})
                  </strong>
                  <span
                    className={
                      selectedPrCase.baseCommitScore === 0 &&
                      selectedPrEvaluation.detectedExistenceErrors.length === 0 &&
                      selectedPrCase.baseFailureKind === "behavioral_assertion"
                        ? "badge badge-ok"
                        : "badge badge-err"
                    }
                  >
                    Score {selectedPrCase.baseCommitScore.toFixed(1)} ·{" "}
                    {selectedPrCase.baseFailureKind}
                  </span>
                </div>
                <pre
                  className="code-block"
                  style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
                >
                  {selectedPrCase.baseFailureOutput}
                </pre>
                {selectedPrEvaluation.detectedExistenceErrors.length > 0 && (
                  <div className="row" style={{ gap: 4 }}>
                    <span style={{ fontSize: 11.5, color: "var(--err)", fontWeight: 600 }}>
                      Existence-only hits:
                    </span>
                    {selectedPrEvaluation.detectedExistenceErrors.map((hit) => (
                      <span key={hit} className="badge badge-err">
                        {hit}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="card-subtle stack" style={{ gap: 6 }}>
                <div className="row-between">
                  <strong style={{ fontSize: 12.5 }}>
                    Oracle Fix ({selectedPrCase.commitSha}) &amp; Grader
                  </strong>
                  <span
                    className={
                      selectedPrCase.oracleScore === 1 && selectedPrCase.hasExecutableGrader
                        ? "badge badge-ok"
                        : "badge badge-err"
                    }
                  >
                    Oracle {selectedPrCase.oracleScore.toFixed(2)} · {selectedPrCase.graderType}
                  </span>
                </div>
                <pre
                  className="code-block"
                  style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
                >
                  $ {selectedPrCase.graderCommand}
                </pre>
                <div style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                  Executable floor:{" "}
                  <strong>{selectedPrCase.hasExecutableGrader ? "Yes (deterministic)" : "No (LLM-only)"}</strong>
                </div>
              </div>
            </div>

            {/* All 8 Gate Badges with Rationale */}
            <div className="grid-2" style={{ gap: 10 }}>
              {selectedPrEvaluation.gates.map((gate) => {
                const meta = CURATION_GATE_METADATA[gate.gateId];
                return (
                  <div
                    key={gate.gateId}
                    style={{
                      border: `1px solid ${gate.passed ? "var(--ok-border)" : "var(--err-border)"}`,
                      background: gate.passed ? "var(--bg-elevated)" : "var(--err-soft)",
                      borderRadius: "var(--radius-sm)",
                      padding: "9px 11px",
                    }}
                  >
                    <div className="row-between" style={{ marginBottom: 4 }}>
                      <strong style={{ fontSize: 12.5 }}>{meta.shortLabel}</strong>
                      <span className={gate.passed ? "badge badge-ok" : "badge badge-err"}>
                        {gate.passed ? "PASS" : "FAIL"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--ink)", marginBottom: 4 }}>
                      {gate.detail}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                      <em>Why:</em> {meta.rationale}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION C1: Execution-Forced Review Hook Simulator                    */}
      {/* ===================================================================== */}
      <section className="card stack" aria-label="Execution-forced review hook simulator">
        <div className="row-between">
          <div>
            <h3 className="card-title">
              Section C1 · Execution-Forced Review Hook Simulator (Candidate F)
            </h3>
            <p className="card-sub" style={{ marginBottom: 0 }}>
              Zero-pass failure taxonomy (22 tasks). Candidate F intercepts completion with a
              code hook mandating <code>A) EXECUTE</code> boundary stdout,{" "}
              <code>B) GREP, do not recall</code>, and <code>C) VERDICT PASS/GAP</code>.
            </p>
          </div>
          <span
            className={forcedReview.withHook.rescued ? "badge badge-ok" : "badge badge-warn"}
          >
            {forcedReview.withHook.rescued
              ? "Hook Rescues Failure (16/22 Addressable)"
              : "Wrapper Ceiling (6/22 Unrescued)"}
          </span>
        </div>

        {/* Failure Family Pills + Share Bar */}
        <div className="stack" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 8 }}>
            {FAILURE_FAMILIES.map((fam) => (
              <button
                key={fam.id}
                type="button"
                className="chip"
                aria-pressed={selectedFamilyId === fam.id}
                onClick={() => setSelectedFamilyId(fam.id)}
              >
                {fam.label} · {fam.count}/{fam.totalZeroPassTasks} ({formatPct(fam.share, 0)})
              </button>
            ))}
          </div>

          {/* 22-task visual proportion strip */}
          <div
            style={{
              display: "flex",
              height: 8,
              borderRadius: 999,
              overflow: "hidden",
              border: "1px solid var(--border)",
              background: "var(--bg-subtle)",
            }}
            aria-label="Zero-pass failure taxonomy proportion bar"
          >
            {FAILURE_FAMILIES.map((fam) => {
              const color =
                fam.id === "contract_precision"
                  ? "var(--accent)"
                  : fam.id === "scoping"
                    ? "var(--info)"
                    : fam.id === "verification_theater"
                      ? "var(--ok)"
                      : "var(--warn)";
              const active = fam.id === selectedFamilyId;
              return (
                <div
                  key={fam.id}
                  title={`${fam.label}: ${fam.count}/${fam.totalZeroPassTasks}`}
                  style={{
                    width: `${fam.share * 100}%`,
                    background: color,
                    opacity: active ? 1 : 0.45,
                    transition: "opacity 140ms ease",
                  }}
                />
              );
            })}
          </div>

          <div className="card-subtle row-between" style={{ padding: "9px 12px" }}>
            <div>
              <strong style={{ fontSize: 12.5 }}>{forcedReview.family.exampleTaskTitle}</strong>
              <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                {forcedReview.family.description}
              </div>
            </div>
            <span className="badge badge-accent">{forcedReview.family.hookLever}</span>
          </div>
        </div>

        {/* Side-by-Side Comparison: Without Hook vs With End-of-Run Hook */}
        <div className="grid-2">
          {/* Left: Without Hook */}
          <div
            className="stack"
            style={{
              border: "1px solid var(--border)",
              borderRadius: "var(--radius)",
              padding: 14,
              background: "var(--bg-elevated)",
              gap: 12,
            }}
          >
            <div className="row-between">
              <strong style={{ fontSize: 13.5 }}>Without Hook (Baseline Agent)</strong>
              <div className="row" style={{ gap: 6 }}>
                <span className="badge badge-warn">Claimed Done</span>
                <span className="badge badge-err">Grader: FAIL (0.0)</span>
              </div>
            </div>

            <div style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
              {forcedReview.withoutHook.agentDraftSummary}
            </div>

            <div className="stack" style={{ gap: 8 }}>
              {forcedReview.withoutHook.transcript.map((entry) => (
                <div key={entry.step} className="card-subtle" style={{ padding: "9px 11px" }}>
                  <div className="row-between" style={{ marginBottom: 4 }}>
                    <strong style={{ fontSize: 12 }}>
                      Step {entry.step} · {entry.heading}
                    </strong>
                    <span
                      className={
                        entry.role === "grader" ? "badge badge-err" : "badge"
                      }
                    >
                      {entry.role.toUpperCase()}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                    {entry.content}
                  </div>
                </div>
              ))}
            </div>

            <div className="banner banner-err">
              <strong>Hidden Grader Failure:</strong>{" "}
              {forcedReview.withoutHook.hiddenGraderFailure}
            </div>
          </div>

          {/* Right: With End-of-Run Execution-Forced Review Hook */}
          <div
            className="stack"
            style={{
              border: `1px solid ${
                forcedReview.withHook.rescued ? "var(--ok-border)" : "var(--warn-border)"
              }`,
              borderRadius: "var(--radius)",
              padding: 14,
              background: "var(--bg-elevated)",
              gap: 12,
            }}
          >
            <div className="row-between">
              <strong style={{ fontSize: 13.5 }}>
                With End-of-Run Hook (Candidate F)
              </strong>
              <div className="row" style={{ gap: 6 }}>
                <span className="badge badge-accent">Stop-Hook Fired</span>
                <span
                  className={
                    forcedReview.withHook.graderPassed ? "badge badge-ok" : "badge badge-warn"
                  }
                >
                  {forcedReview.withHook.graderPassed
                    ? "Grader: PASS (1.0)"
                    : "Grader: FAIL (0.0 · Honest GAP)"}
                </span>
              </div>
            </div>

            {/* A) EXECUTE */}
            <div className="card-subtle stack" style={{ gap: 6, padding: "10px 11px" }}>
              <div className="row-between">
                <strong className="mono" style={{ fontSize: 12, color: "var(--accent)" }}>
                  {forcedReview.withHook.stepA_execute.label}
                </strong>
                <span
                  className={
                    forcedReview.withHook.stepA_execute.surfacedDefect
                      ? "badge badge-warn"
                      : "badge"
                  }
                >
                  {forcedReview.withHook.stepA_execute.surfacedDefect
                    ? "Defect Surfaced via Raw Stdout"
                    : "Boundary Checked"}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                <strong>Boundary case:</strong>{" "}
                {forcedReview.withHook.stepA_execute.boundaryCase}
              </div>
              <pre
                className="code-block"
                style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
              >
                {`$ ${forcedReview.withHook.stepA_execute.command}\n${forcedReview.withHook.stepA_execute.pastedStdout}`}
              </pre>
            </div>

            {/* B) GREP, do not recall */}
            <div className="card-subtle stack" style={{ gap: 6, padding: "10px 11px" }}>
              <div className="row-between">
                <strong className="mono" style={{ fontSize: 12, color: "var(--info)" }}>
                  {forcedReview.withHook.stepB_grep.label}
                </strong>
                <div className="row" style={{ gap: 4 }}>
                  {forcedReview.withHook.stepB_grep.queriedIdentifiers.map((ident) => (
                    <span key={ident} className="badge mono">
                      {ident}
                    </span>
                  ))}
                </div>
              </div>
              <pre
                className="code-block"
                style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
              >
                {`$ ${forcedReview.withHook.stepB_grep.command}\n${forcedReview.withHook.stepB_grep.pastedMatches}`}
              </pre>
            </div>

            {/* C) VERDICT PASS/GAP */}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>C) Requirement Verdict</th>
                    <th>Initial</th>
                    <th>Final</th>
                  </tr>
                </thead>
                <tbody>
                  {forcedReview.withHook.stepC_verdicts.map((v, idx) => (
                    <tr key={idx}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{v.requirement}</div>
                        <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                          {v.evidence}
                        </div>
                      </td>
                      <td>
                        <span
                          className={
                            v.initialVerdict === "PASS" ? "badge badge-ok" : "badge badge-err"
                          }
                        >
                          {v.initialVerdict}
                        </span>
                      </td>
                      <td>
                        <span
                          className={
                            v.finalVerdict === "PASS" ? "badge badge-ok" : "badge badge-warn"
                          }
                        >
                          {v.finalVerdict}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Follow-up patch & rerun OR Honest Wrapper Ceiling Callout */}
            {forcedReview.withHook.followUpAction.actionTaken === "patched_and_rerun" ? (
              <div className="stack" style={{ gap: 8 }}>
                <div className="banner banner-ok">
                  <strong>Patched &amp; Re-verified:</strong>{" "}
                  {forcedReview.withHook.followUpAction.patchSummary}
                </div>
                {forcedReview.withHook.followUpAction.rerunCommand &&
                  forcedReview.withHook.followUpAction.rerunStdout && (
                    <pre
                      className="code-block"
                      style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
                    >
                      {`$ ${forcedReview.withHook.followUpAction.rerunCommand}\n${forcedReview.withHook.followUpAction.rerunStdout}`}
                    </pre>
                  )}
              </div>
            ) : (
              <div className="banner banner-warn">
                <strong>Honest Wrapper Ceiling — Where the Wrapper Stops:</strong>{" "}
                {forcedReview.withHook.wrapperCeilingNote}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION C2: Held-Out Codebase C 20-Task Dumbbell / Dot Map            */}
      {/* ===================================================================== */}
      <section className="card stack" aria-label="Held-out Codebase C transfer task map">
        <div className="row-between">
          <div>
            <h3 className="card-title">
              Section C2 · {CODEBASE_C_TRANSFER.name} (20-Task Dumbbell Map)
            </h3>
            <p className="card-sub" style={{ marginBottom: 0 }}>
              {CODEBASE_C_TRANSFER.description}
            </p>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <span className="badge badge-ok">
              {CODEBASE_C_TRANSFER.seedSolvedCount}/20 →{" "}
              {CODEBASE_C_TRANSFER.optimizedSolvedCount}/20 (+37.5%)
            </span>
            <span className="badge badge-accent">
              {CODEBASE_C_TRANSFER.firstSolvesCount} First Solves
            </span>
            <span className="badge badge-info mono">
              Δ {formatSigned(codebaseCBootstrap.observedDelta, 3)} · p=
              {codebaseCBootstrap.pValue.toFixed(3)}
            </span>
          </div>
        </div>

        {/* Filter Chips & Legend */}
        <div className="row-between">
          <div className="row" style={{ gap: 6 }}>
            {(
              [
                { id: "all", label: `All (${CODEBASE_C_TRANSFER.taskCount})` },
                { id: "first_solve", label: `First Solves (${CODEBASE_C_TRANSFER.firstSolvesCount})` },
                { id: "improved", label: `Improved (${CODEBASE_C_TRANSFER.improvedCount})` },
                { id: "declined", label: `Declined (${CODEBASE_C_TRANSFER.declinedCount})` },
                { id: "unchanged", label: `Unchanged (${CODEBASE_C_TRANSFER.unchangedCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="chip"
                aria-pressed={transferFilter === opt.id}
                onClick={() => setTransferFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            className="row"
            style={{ fontSize: 11.5, color: "var(--ink-muted)", gap: 14 }}
          >
            <span className="row" style={{ gap: 5 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: "50%",
                  border: "2px solid var(--ink-secondary)",
                  background: "var(--bg-elevated)",
                  display: "inline-block",
                }}
              />
              Seed baseline (○)
            </span>
            <span className="row" style={{ gap: 5 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: "50%",
                  background: "var(--ok)",
                  display: "inline-block",
                }}
              />
              Hook gain (●)
            </span>
            <span className="row" style={{ gap: 5 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: "50%",
                  background: "var(--err)",
                  display: "inline-block",
                }}
              />
              Hook decline (●)
            </span>
          </div>
        </div>

        {/* SVG 20-Task Dumbbell Plot */}
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            padding: "10px 8px 6px",
            background: "var(--bg-elevated)",
            overflowX: "auto",
          }}
        >
          <div style={{ minWidth: 680 }}>
            <CodebaseTransferDumbbellSvg tasks={filteredTransferTasks} />
          </div>
        </div>

        {/* Exact Paired-Bootstrap Footer Strip */}
        <div
          className="card-subtle row-between"
          style={{ fontSize: 12, padding: "9px 12px" }}
        >
          <span>
            <strong>10,000-Resample Paired Bootstrap:</strong> Mean Δ{" "}
            <span className="mono">{formatSigned(codebaseCBootstrap.observedDelta, 4)}</span>{" "}
            (published{" "}
            <span className="mono">{formatSigned(CODEBASE_C_TRANSFER.publishedMeanDelta, 3)}</span>
            ), 95% CI{" "}
            <span className="mono">
              [{formatSigned(codebaseCBootstrap.ciLow, 3)},{" "}
              {formatSigned(codebaseCBootstrap.ciHigh, 3)}]
            </span>
            , one-sided{" "}
            <span className="mono">
              p = {codebaseCBootstrap.pValue.toFixed(3)}
            </span>{" "}
            (published <span className="mono">p = {CODEBASE_C_TRANSFER.publishedPValue.toFixed(3)}</span>)
          </span>
          <span className="mono" style={{ color: "var(--ink-muted)" }}>
            7 improved · 4 first solves · 11 unchanged · 2 declined
          </span>
        </div>
      </section>
    </div>
  );
}
