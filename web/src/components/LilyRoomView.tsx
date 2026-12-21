import { useMemo, useState, type FormEvent } from "react";
import {
  DEFAULT_ALLOWLIST_ENTRIES,
  DEFAULT_DNS_MAP,
  formatAllowlistRules,
  parseAllowlist,
  resolveTarget,
  type AllowlistEntry,
} from "../../../src/edgeConnector";
import {
  ROOM_SCENARIO_LIST,
  addMemory,
  createDefaultBrainMemories,
  createDefaultConfig,
  createDefaultControlPolicy,
  evaluateRoom,
  getScenarioMemories,
  restoreMemory,
  retireMemory,
  type AcmeRfqConfig,
  type AcmeRfqExceptions,
  type BrainMemory,
  type BrainMemoryScope,
  type BrainMemoryType,
  type ControlPolicy,
  type ErpDispatchStatus,
  type NorthfieldRoomConfig,
  type QuoteLineStatus,
  type RoomConfig,
  type RoomScenarioId,
  type StepOutcome,
  type UnitedFieldConfig,
  type UserRole,
} from "../../../src/lilyRoom";

const SCENARIO_BUTTON_LABELS: Record<RoomScenarioId, string> = {
  "acme-rfq": "Acme Fabrication — 200-Line MRO RFQ (Epicor P21)",
  "northfield-room": "Northfield Roofing — $42,300 Retention Room (SAP + Salesforce)",
  "united-field": "United Rentals — Field Service Parts & Safety Cross-Ref (RentalMan)",
};

const ACME_EXCEPTION_CHIPS: ReadonlyArray<{
  key: keyof AcmeRfqExceptions;
  label: string;
}> = [
  { key: "handwrittenLine", label: "Handwritten Line" },
  { key: "competitorSku", label: "Competitor SKU" },
  { key: "nonStockGearbox", label: "Non-Stock Gearbox" },
  { key: "closedFridays", label: "Closed Fridays" },
  { key: "marginBelowFloor", label: "Margin Below Floor" },
  { key: "parentAccountClaim", label: "Parent-Account Claim" },
  { key: "bulk200Lines", label: "200 Lines" },
];

const ROLE_DEFAULT_USER: Record<UserRole, string> = {
  sales_rep: "Maria Alvarez",
  branch_manager: "Dana Mercer",
  readonly_auditor: "Priya Nair (Audit)",
};

const BASE_ROOM_ALLOWLIST: readonly AllowlistEntry[] = [
  ...DEFAULT_ALLOWLIST_ENTRIES,
  { host: "p21-prd.corp.local", ports: [1433] },
  { host: "rentalman-erp.corp.local", ports: [5432] },
];

function formatUsd(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}$${Math.abs(amount).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeHostName(host: string): string {
  const trimmed = host.trim().toLowerCase();
  return trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
}

function dispatchStatusMeta(status: ErpDispatchStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case "ready":
      return { label: "READY", badgeClass: "badge-ok" };
    case "held_for_approval":
      return { label: "HELD FOR APPROVAL", badgeClass: "badge-warn" };
    case "blocked_by_control":
      return { label: "BLOCKED BY CONTROL", badgeClass: "badge-err" };
  }
}

function stepOutcomeBadge(outcome: StepOutcome): {
  label: string;
  badgeClass: string;
} {
  switch (outcome) {
    case "pass":
      return { label: "PASS", badgeClass: "badge-ok" };
    case "adjusted":
      return { label: "ADJUSTED", badgeClass: "badge-info" };
    case "challenged":
      return { label: "CHALLENGED", badgeClass: "badge-warn" };
    case "held":
      return { label: "HELD", badgeClass: "badge-warn" };
    case "blocked":
      return { label: "BLOCKED", badgeClass: "badge-err" };
  }
}

function quoteLineStatusBadge(status: QuoteLineStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case "resolved":
      return { label: "resolved", badgeClass: "badge-ok" };
    case "held":
      return { label: "held", badgeClass: "badge-warn" };
    case "blocked":
      return { label: "blocked", badgeClass: "badge-err" };
  }
}

export function LilyRoomView() {
  const [activeScenarioId, setActiveScenarioId] =
    useState<RoomScenarioId>("acme-rfq");
  const [acmeConfig, setAcmeConfig] = useState<AcmeRfqConfig>(() =>
    createDefaultConfig("acme-rfq")
  );
  const [northfieldConfig, setNorthfieldConfig] = useState<NorthfieldRoomConfig>(
    () => createDefaultConfig("northfield-room")
  );
  const [unitedConfig, setUnitedConfig] = useState<UnitedFieldConfig>(() =>
    createDefaultConfig("united-field")
  );
  const [memories, setMemories] = useState<BrainMemory[]>(() =>
    createDefaultBrainMemories()
  );
  const [controlPolicy, setControlPolicy] = useState<ControlPolicy>(() =>
    createDefaultControlPolicy()
  );

  // Local edge-connector allowlist toggle + payload visibility
  const [removeErpFromAllowlist, setRemoveErpFromAllowlist] = useState(false);
  const [showPayloadPreview, setShowPayloadPreview] = useState(true);

  // Add Lesson form state
  const [newLessonText, setNewLessonText] = useState("");
  const [newLessonType, setNewLessonType] =
    useState<BrainMemoryType>("preference");
  const [newLessonScope, setNewLessonScope] =
    useState<BrainMemoryScope>("account");
  const [newLessonConfidence, setNewLessonConfidence] = useState(0.92);
  const [newLessonProvenance, setNewLessonProvenance] = useState(
    "Inside Sales Room Feedback"
  );

  const activeConfig: RoomConfig =
    activeScenarioId === "acme-rfq"
      ? acmeConfig
      : activeScenarioId === "northfield-room"
        ? northfieldConfig
        : unitedConfig;

  const evaluation = useMemo(
    () => evaluateRoom(activeScenarioId, activeConfig, memories, controlPolicy),
    [activeScenarioId, activeConfig, memories, controlPolicy]
  );

  const scenarioMemories = useMemo(
    () => getScenarioMemories(memories, activeScenarioId),
    [memories, activeScenarioId]
  );

  const usedMemoryIds = useMemo(
    () => new Set(evaluation.memoryReads.map((r) => r.memoryId)),
    [evaluation.memoryReads]
  );

  const skippedMemoryIds = useMemo(
    () => new Set(evaluation.skippedRetiredMemories.map((s) => s.memoryId)),
    [evaluation.skippedRetiredMemories]
  );

  const tunnelEvaluation = useMemo(() => {
    const targetHostNorm = normalizeHostName(evaluation.erpDispatch.targetHost);
    const activeEntries: AllowlistEntry[] = removeErpFromAllowlist
      ? BASE_ROOM_ALLOWLIST.filter((entry) => {
          if (!entry.host) return true;
          return normalizeHostName(entry.host) !== targetHostNorm;
        })
      : [...BASE_ROOM_ALLOWLIST];

    const parsedRules = parseAllowlist(activeEntries);
    const formattedRules = formatAllowlistRules(parsedRules);
    const decision = resolveTarget(
      parsedRules,
      evaluation.erpDispatch.targetHost,
      evaluation.erpDispatch.targetPort,
      DEFAULT_DNS_MAP
    );

    return {
      formattedRules,
      decision,
    };
  }, [
    evaluation.erpDispatch.targetHost,
    evaluation.erpDispatch.targetPort,
    removeErpFromAllowlist,
  ]);

  const handleReset = () => {
    setAcmeConfig(createDefaultConfig("acme-rfq"));
    setNorthfieldConfig(createDefaultConfig("northfield-room"));
    setUnitedConfig(createDefaultConfig("united-field"));
    setMemories(createDefaultBrainMemories());
    setControlPolicy(createDefaultControlPolicy());
    setRemoveErpFromAllowlist(false);
    setNewLessonText("");
  };

  const handleToggleAcmeException = (key: keyof AcmeRfqExceptions) => {
    setAcmeConfig((prev) => ({
      ...prev,
      exceptions: {
        ...prev.exceptions,
        [key]: !prev.exceptions[key],
      },
    }));
  };

  const handleRoleChange = (nextRole: UserRole) => {
    setControlPolicy((prev) => ({
      ...prev,
      userRole: nextRole,
      signedInUser: ROLE_DEFAULT_USER[nextRole],
    }));
  };

  const handleRetireOrRestore = (memory: BrainMemory) => {
    if (memory.status === "active") {
      setMemories((prev) =>
        retireMemory(prev, memory.id, "Retired in Room workbench to test live re-evaluation", {
          actor: controlPolicy.signedInUser,
        })
      );
    } else {
      setMemories((prev) =>
        restoreMemory(prev, memory.id, {
          actor: controlPolicy.signedInUser,
          reason: "Restored to active status in Room workbench",
        })
      );
    }
  };

  const handleAddLesson = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = newLessonText.trim();
    if (cleaned.length === 0) {
      return;
    }
    setMemories((prev) =>
      addMemory(prev, {
        lesson: cleaned,
        type: newLessonType,
        scope: newLessonScope,
        confidence: newLessonConfidence,
        provenance: newLessonProvenance.trim() || "Operator Room Note",
        scenarioId: activeScenarioId,
        actor: controlPolicy.signedInUser,
      })
    );
    setNewLessonText("");
  };

  const dispatchMeta = dispatchStatusMeta(evaluation.erpDispatch.status);
  const canExecuteTunnelDispatch =
    evaluation.controlDecision.canCommitToErp &&
    tunnelEvaluation.decision.allowed;

  const skepticBannerClass =
    evaluation.skepticVerdict.severity === "critical_block"
      ? "banner banner-err"
      : evaluation.skepticVerdict.challenged
        ? "banner banner-warn"
        : "banner banner-ok";

  return (
    <div className="stack">
      <section className="page-intro">
        <div>
          <h2>Lily Room, Skeptic &amp; Append-Only Company Brain</h2>
          <p>
            Deterministic 6-agent industrial Room extending InstaLILY&apos;s public
            Room &amp; Quote-to-Win surfaces with live Skeptic challenges,
            append-only versioned Company Brain memories, Control Gateway policy
            gates, and real <code>edge-connector</code> allowlist enforcement.
          </p>
        </div>
        <div className="row">
          <span className="badge badge-accent">
            Surface: {evaluation.scenario.surfaceRef}
          </span>
          <button type="button" className="btn" onClick={handleReset}>
            Reset Scenario &amp; Brain
          </button>
        </div>
      </section>

      {/* 1. Scenario Selector Bar */}
      <section className="card" aria-label="Scenario Selector">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div>
            <h3 className="card-title">Industrial Room Scenarios</h3>
            <p className="card-sub" style={{ marginBottom: 0 }}>
              {evaluation.scenario.summary}
            </p>
          </div>
          <span className="badge mono">
            {evaluation.scenario.erpSystem} ({evaluation.erpDispatch.targetAddress})
          </span>
        </div>

        <div className="row">
          {ROOM_SCENARIO_LIST.map((scenario) => {
            const isActive = scenario.id === activeScenarioId;
            return (
              <button
                key={scenario.id}
                type="button"
                className={isActive ? "btn btn-primary" : "btn"}
                aria-pressed={isActive}
                onClick={() => {
                  setActiveScenarioId(scenario.id);
                  setRemoveErpFromAllowlist(false);
                }}
              >
                {SCENARIO_BUTTON_LABELS[scenario.id]}
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. KPI Strip */}
      <section className="grid-4" aria-label="Room KPIs">
        <div className="stat-card">
          <div className="stat-label">Quote / Deal Total</div>
          <div className="stat-value">
            {formatUsd(evaluation.totals.revenueUsd)}
          </div>
          <div className="stat-detail">
            {controlPolicy.redactInternalCosts
              ? "Internal cost: [REDACTED]"
              : `Cost ${formatUsd(evaluation.totals.costUsd)} · GP ${formatUsd(evaluation.totals.grossProfitUsd)}`}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Gross Margin %</div>
          <div className="stat-value">
            {evaluation.totals.grossMarginPct.toFixed(2)}%
          </div>
          <div className="stat-detail">
            {evaluation.skepticVerdict.marginSavedUsd > 0
              ? `Skeptic protected +${formatUsd(evaluation.skepticVerdict.marginSavedUsd)}`
              : evaluation.totals.liftgateFeeUsd > 0
                ? `+${formatUsd(evaluation.totals.liftgateFeeUsd)} liftgate scheduled`
                : `Blended across ${evaluation.totals.totalLines} line${evaluation.totals.totalLines === 1 ? "" : "s"}`}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Lines Resolved / Held</div>
          <div className="stat-value">
            {evaluation.totals.resolvedLines} / {evaluation.totals.heldLines}
          </div>
          <div className="stat-detail">
            {evaluation.totals.blockedLines > 0
              ? `${evaluation.totals.blockedLines} safety-blocked · ${evaluation.totals.totalLines} total`
              : `${evaluation.totals.totalLines} total line${evaluation.totals.totalLines === 1 ? "" : "s"} evaluated`}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">ERP Dispatch Status</div>
          <div style={{ marginTop: 6 }}>
            <span className={`badge ${dispatchMeta.badgeClass}`}>
              {dispatchMeta.label}
            </span>
          </div>
          <div className="stat-detail" style={{ marginTop: 6 }}>
            Control: <strong>{evaluation.controlDecision.action}</strong> ·
            Tunnel:{" "}
            <strong>
              {tunnelEvaluation.decision.allowed ? "Allowlist OK" : "DENIED"}
            </strong>
          </div>
        </div>
      </section>

      {/* 3. Interactive Two-Column Workbench */}
      <div className="grid-sidebar">
        {/* LEFT COLUMN */}
        <div className="stack">
          {/* Scenario Controls Card */}
          <section className="card">
            <h3 className="card-title">Scenario Controls</h3>
            <p className="card-sub">
              Toggle exceptions, pricing thresholds, or safety specs to re-run
              the 6-agent pipeline immediately.
            </p>

            {activeScenarioId === "acme-rfq" && (
              <div className="stack" style={{ gap: 12 }}>
                <div>
                  <span className="field-label">
                    7 Industrial RFQ Exceptions
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    {ACME_EXCEPTION_CHIPS.map((chip) => {
                      const active = acmeConfig.exceptions[chip.key];
                      return (
                        <button
                          key={chip.key}
                          type="button"
                          className={`chip${active ? " active" : ""}`}
                          aria-pressed={active}
                          onClick={() => handleToggleAcmeException(chip.key)}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="row-between">
                    <label
                      className="field-label"
                      htmlFor="acme-margin-floor"
                      style={{ marginBottom: 0 }}
                    >
                      Margin Floor %
                    </label>
                    <span className="mono" style={{ fontSize: 12 }}>
                      {acmeConfig.marginFloorPct}%
                    </span>
                  </div>
                  <input
                    id="acme-margin-floor"
                    type="range"
                    min={10}
                    max={35}
                    step={1}
                    value={acmeConfig.marginFloorPct}
                    onChange={(e) =>
                      setAcmeConfig((prev) => ({
                        ...prev,
                        marginFloorPct: Number(e.target.value),
                      }))
                    }
                    style={{ width: "100%" }}
                  />
                </div>

                <div>
                  <div className="row-between">
                    <label
                      className="field-label"
                      htmlFor="acme-cost-drift"
                      style={{ marginBottom: 0 }}
                    >
                      Supplier Cost Drift %
                    </label>
                    <span className="mono" style={{ fontSize: 12 }}>
                      +{acmeConfig.supplierCostDriftPct}%
                    </span>
                  </div>
                  <input
                    id="acme-cost-drift"
                    type="range"
                    min={0}
                    max={30}
                    step={1}
                    value={acmeConfig.supplierCostDriftPct}
                    onChange={(e) =>
                      setAcmeConfig((prev) => ({
                        ...prev,
                        supplierCostDriftPct: Number(e.target.value),
                      }))
                    }
                    style={{ width: "100%" }}
                  />
                </div>

                <div>
                  <label className="field-label" htmlFor="acme-parent-auth">
                    Named Human Authorization (Parent-Account Claim)
                  </label>
                  <input
                    id="acme-parent-auth"
                    type="text"
                    className="input"
                    placeholder="e.g. Dana Mercer (Credit Desk)"
                    value={acmeConfig.parentAccountConfirmedBy}
                    onChange={(e) =>
                      setAcmeConfig((prev) => ({
                        ...prev,
                        parentAccountConfirmedBy: e.target.value,
                      }))
                    }
                  />
                </div>

                <label
                  className="row"
                  style={{ cursor: "pointer", fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={acmeConfig.marginOverrideApproved}
                    onChange={(e) =>
                      setAcmeConfig((prev) => ({
                        ...prev,
                        marginOverrideApproved: e.target.checked,
                      }))
                    }
                  />
                  <span>Approve Margin Override</span>
                </label>
              </div>
            )}

            {activeScenarioId === "northfield-room" && (
              <div className="stack" style={{ gap: 12 }}>
                <div>
                  <div className="row-between">
                    <label
                      className="field-label"
                      htmlFor="nf-discount"
                      style={{ marginBottom: 0 }}
                    >
                      Proposed Discount %
                    </label>
                    <span className="mono" style={{ fontSize: 12 }}>
                      {northfieldConfig.proposedDiscountPct}%
                    </span>
                  </div>
                  <input
                    id="nf-discount"
                    type="range"
                    min={0}
                    max={25}
                    step={1}
                    value={northfieldConfig.proposedDiscountPct}
                    onChange={(e) =>
                      setNorthfieldConfig((prev) => ({
                        ...prev,
                        proposedDiscountPct: Number(e.target.value),
                      }))
                    }
                    style={{ width: "100%" }}
                  />
                </div>

                <div>
                  <div className="row-between">
                    <label
                      className="field-label"
                      htmlFor="nf-margin-floor"
                      style={{ marginBottom: 0 }}
                    >
                      Margin Floor %
                    </label>
                    <span className="mono" style={{ fontSize: 12 }}>
                      {northfieldConfig.marginFloorPct}%
                    </span>
                  </div>
                  <input
                    id="nf-margin-floor"
                    type="range"
                    min={10}
                    max={35}
                    step={1}
                    value={northfieldConfig.marginFloorPct}
                    onChange={(e) =>
                      setNorthfieldConfig((prev) => ({
                        ...prev,
                        marginFloorPct: Number(e.target.value),
                      }))
                    }
                    style={{ width: "100%" }}
                  />
                </div>

                <label
                  className="row"
                  style={{ cursor: "pointer", fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={northfieldConfig.branch14NextDayAvailable}
                    onChange={(e) =>
                      setNorthfieldConfig((prev) => ({
                        ...prev,
                        branch14NextDayAvailable: e.target.checked,
                      }))
                    }
                  />
                  <span>Branch 14 Next-Day Delivery Available</span>
                </label>

                <label
                  className="row"
                  style={{ cursor: "pointer", fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={northfieldConfig.mariaApproved}
                    onChange={(e) =>
                      setNorthfieldConfig((prev) => ({
                        ...prev,
                        mariaApproved: e.target.checked,
                      }))
                    }
                  />
                  <span>Maria (Sales) Approved</span>
                </label>
              </div>
            )}

            {activeScenarioId === "united-field" && (
              <div className="stack" style={{ gap: 12 }}>
                <div className="grid-2" style={{ gap: 8 }}>
                  <div>
                    <label
                      className="field-label"
                      htmlFor="ur-required-voltage"
                    >
                      Required Voltage
                    </label>
                    <select
                      id="ur-required-voltage"
                      className="select"
                      value={unitedConfig.requiredVoltage}
                      onChange={(e) =>
                        setUnitedConfig((prev) => ({
                          ...prev,
                          requiredVoltage: e.target.value as
                            | "12V DC"
                            | "24V DC",
                        }))
                      }
                    >
                      <option value="12V DC">12V DC</option>
                      <option value="24V DC">24V DC</option>
                    </select>
                  </div>
                  <div>
                    <label
                      className="field-label"
                      htmlFor="ur-candidate-voltage"
                    >
                      Candidate Voltage
                    </label>
                    <select
                      id="ur-candidate-voltage"
                      className="select"
                      value={unitedConfig.candidateVoltage}
                      onChange={(e) =>
                        setUnitedConfig((prev) => ({
                          ...prev,
                          candidateVoltage: e.target.value as
                            | "12V DC"
                            | "24V DC",
                        }))
                      }
                    >
                      <option value="12V DC">12V DC</option>
                      <option value="24V DC">24V DC</option>
                    </select>
                  </div>
                </div>

                <div className="grid-2" style={{ gap: 8 }}>
                  <div>
                    <label className="field-label" htmlFor="ur-required-thread">
                      Required Thread
                    </label>
                    <select
                      id="ur-required-thread"
                      className="select"
                      value={unitedConfig.requiredThread}
                      onChange={(e) =>
                        setUnitedConfig((prev) => ({
                          ...prev,
                          requiredThread: e.target.value as "SAE-6" | "SAE-8",
                        }))
                      }
                    >
                      <option value="SAE-6">SAE-6</option>
                      <option value="SAE-8">SAE-8</option>
                    </select>
                  </div>
                  <div>
                    <label
                      className="field-label"
                      htmlFor="ur-candidate-thread"
                    >
                      Candidate Thread
                    </label>
                    <select
                      id="ur-candidate-thread"
                      className="select"
                      value={unitedConfig.candidateThread}
                      onChange={(e) =>
                        setUnitedConfig((prev) => ({
                          ...prev,
                          candidateThread: e.target.value as "SAE-6" | "SAE-8",
                        }))
                      }
                    >
                      <option value="SAE-6">SAE-6</option>
                      <option value="SAE-8">SAE-8</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="row-between">
                    <label
                      className="field-label"
                      htmlFor="ur-match-confidence"
                      style={{ marginBottom: 0 }}
                    >
                      Match Confidence
                    </label>
                    <span className="mono" style={{ fontSize: 12 }}>
                      {unitedConfig.matchConfidence.toFixed(2)} (gate{" "}
                      {unitedConfig.confidenceThreshold.toFixed(2)})
                    </span>
                  </div>
                  <input
                    id="ur-match-confidence"
                    type="range"
                    min={0.7}
                    max={0.99}
                    step={0.01}
                    value={unitedConfig.matchConfidence}
                    onChange={(e) =>
                      setUnitedConfig((prev) => ({
                        ...prev,
                        matchConfidence: Number(e.target.value),
                      }))
                    }
                    style={{ width: "100%" }}
                  />
                </div>

                <label
                  className="row"
                  style={{ cursor: "pointer", fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={unitedConfig.truckStockAvailable}
                    onChange={(e) =>
                      setUnitedConfig((prev) => ({
                        ...prev,
                        truckStockAvailable: e.target.checked,
                      }))
                    }
                  />
                  <span>Truck Stock Available</span>
                </label>

                <label
                  className="row"
                  style={{ cursor: "pointer", fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={unitedConfig.offlineMode}
                    onChange={(e) =>
                      setUnitedConfig((prev) => ({
                        ...prev,
                        offlineMode: e.target.checked,
                      }))
                    }
                  />
                  <span>Offline Mode</span>
                </label>
              </div>
            )}
          </section>

          {/* Control Gateway Card */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 4 }}>
              <h3 className="card-title" style={{ marginBottom: 0 }}>
                Control Gateway
              </h3>
              <span
                className={`badge ${
                  controlPolicy.killSwitchActive
                    ? "badge-err"
                    : controlPolicy.userRole === "readonly_auditor"
                      ? "badge-err"
                      : controlPolicy.redactInternalCosts
                        ? "badge-info"
                        : "badge-ok"
                }`}
              >
                {evaluation.controlDecision.action}
              </span>
            </div>
            <p className="card-sub">
              Executes strictly as the signed-in user with RBAC, redaction, and
              an emergency global kill switch.
            </p>

            <div className="stack" style={{ gap: 10 }}>
              <div>
                <label className="field-label" htmlFor="control-user-role">
                  Signed-In User Role ({controlPolicy.signedInUser})
                </label>
                <select
                  id="control-user-role"
                  className="select"
                  value={controlPolicy.userRole}
                  onChange={(e) =>
                    handleRoleChange(e.target.value as UserRole)
                  }
                >
                  <option value="sales_rep">sales_rep (Maria Alvarez)</option>
                  <option value="branch_manager">
                    branch_manager (Dana Mercer)
                  </option>
                  <option value="readonly_auditor">
                    readonly_auditor (Priya Nair — Read-Only)
                  </option>
                </select>
              </div>

              <div
                className={
                  controlPolicy.killSwitchActive
                    ? "banner banner-err"
                    : "card-subtle"
                }
              >
                <label
                  className="row-between"
                  style={{ cursor: "pointer", width: "100%" }}
                >
                  <span style={{ fontWeight: 700, fontSize: 12.5 }}>
                    Global Kill Switch
                  </span>
                  <input
                    type="checkbox"
                    checked={controlPolicy.killSwitchActive}
                    onChange={(e) =>
                      setControlPolicy((prev) => ({
                        ...prev,
                        killSwitchActive: e.target.checked,
                      }))
                    }
                  />
                </label>
                <div style={{ fontSize: 11.5, marginTop: 4 }}>
                  {controlPolicy.killSwitchActive
                    ? "ENGAGED — All ERP write-backs are immediately blocked."
                    : "Inactive — ERP writes governed by policy & business gates."}
                </div>
              </div>

              <label
                className="row"
                style={{ cursor: "pointer", fontSize: 13 }}
              >
                <input
                  type="checkbox"
                  checked={controlPolicy.redactInternalCosts}
                  onChange={(e) =>
                    setControlPolicy((prev) => ({
                      ...prev,
                      redactInternalCosts: e.target.checked,
                    }))
                  }
                />
                <span>Redact Internal Cost / Margin Fields</span>
              </label>
            </div>
          </section>

          {/* Append-Only Company Brain Memory Ledger */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 4 }}>
              <h3 className="card-title" style={{ marginBottom: 0 }}>
                Company Brain Ledger
              </h3>
              <span className="badge badge-accent">Append-Only</span>
            </div>
            <p className="card-sub">
              Retiring appends an audit event without deleting history. Retire a
              memory to observe the Room change live.
            </p>

            <div className="stack" style={{ gap: 10 }}>
              {scenarioMemories.map((mem) => {
                const isUsed = usedMemoryIds.has(mem.id);
                const isSkipped = skippedMemoryIds.has(mem.id);
                const isRetired = mem.status === "retired";
                const eventCount = mem.auditEvents?.length ?? 1;

                return (
                  <div key={mem.id} className="card-subtle">
                    <div
                      className="row-between"
                      style={{ marginBottom: 6, gap: 6 }}
                    >
                      <div className="row" style={{ gap: 4 }}>
                        <span className="badge">{mem.type}</span>
                        <span className="badge">{mem.scope}</span>
                        <span className="badge mono">
                          {mem.confidence.toFixed(2)}
                        </span>
                      </div>
                      <div className="row" style={{ gap: 4 }}>
                        {isUsed && (
                          <span className="badge badge-ok">USED</span>
                        )}
                        {isRetired && (
                          <span className="badge badge-warn">
                            {isSkipped ? "RETIRED · SKIPPED" : "RETIRED"}
                          </span>
                        )}
                        {!isUsed && !isRetired && (
                          <span className="badge">ACTIVE</span>
                        )}
                      </div>
                    </div>

                    <p
                      style={{
                        margin: "0 0 6px",
                        fontSize: 12.5,
                        textDecoration: isRetired ? "line-through" : "none",
                        color: isRetired
                          ? "var(--ink-muted)"
                          : "var(--ink)",
                      }}
                    >
                      {mem.lesson}
                    </p>

                    <div
                      style={{
                        fontSize: 11.5,
                        color: "var(--ink-muted)",
                        marginBottom: 8,
                      }}
                    >
                      <div>
                        <code style={{ fontSize: 11 }}>{mem.id}</code> ·{" "}
                        {mem.provenance}
                      </div>
                      {isRetired && mem.retiredReason && (
                        <div style={{ color: "var(--warn)", marginTop: 2 }}>
                          Retired: {mem.retiredReason}
                        </div>
                      )}
                      <div style={{ marginTop: 2 }}>
                        Audit trail: {eventCount} event
                        {eventCount === 1 ? "" : "s"} (
                        {(mem.auditEvents ?? [])
                          .map((ev) => ev.action)
                          .join(" → ") || "created"}
                        )
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleRetireOrRestore(mem)}
                    >
                      {isRetired ? "Restore Memory" : "Retire Memory"}
                    </button>
                  </div>
                );
              })}

              {/* Add Lesson Form */}
              <form
                onSubmit={handleAddLesson}
                className="card-subtle"
                style={{ borderStyle: "dashed" }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 12.5,
                    marginBottom: 8,
                  }}
                >
                  Add Lesson (Append to Brain)
                </div>

                <div className="stack" style={{ gap: 8 }}>
                  <div>
                    <label className="field-label" htmlFor="brain-new-lesson">
                      Lesson
                    </label>
                    <textarea
                      id="brain-new-lesson"
                      className="textarea"
                      rows={2}
                      placeholder="e.g. Confirm dock gate code 4412 before dispatching Riverside flatbed..."
                      value={newLessonText}
                      onChange={(e) => setNewLessonText(e.target.value)}
                    />
                  </div>

                  <div className="grid-2" style={{ gap: 8 }}>
                    <div>
                      <label className="field-label" htmlFor="brain-new-type">
                        Type
                      </label>
                      <select
                        id="brain-new-type"
                        className="select"
                        value={newLessonType}
                        onChange={(e) =>
                          setNewLessonType(e.target.value as BrainMemoryType)
                        }
                      >
                        <option value="correction">correction</option>
                        <option value="preference">preference</option>
                        <option value="fact">fact</option>
                      </select>
                    </div>
                    <div>
                      <label className="field-label" htmlFor="brain-new-scope">
                        Scope
                      </label>
                      <select
                        id="brain-new-scope"
                        className="select"
                        value={newLessonScope}
                        onChange={(e) =>
                          setNewLessonScope(e.target.value as BrainMemoryScope)
                        }
                      >
                        <option value="account">account</option>
                        <option value="person">person</option>
                        <option value="global">global</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid-2" style={{ gap: 8 }}>
                    <div>
                      <label
                        className="field-label"
                        htmlFor="brain-new-provenance"
                      >
                        Provenance
                      </label>
                      <input
                        id="brain-new-provenance"
                        type="text"
                        className="input"
                        value={newLessonProvenance}
                        onChange={(e) => setNewLessonProvenance(e.target.value)}
                      />
                    </div>
                    <div>
                      <label
                        className="field-label"
                        htmlFor="brain-new-confidence"
                      >
                        Confidence ({newLessonConfidence.toFixed(2)})
                      </label>
                      <input
                        id="brain-new-confidence"
                        type="range"
                        min={0.5}
                        max={1}
                        step={0.01}
                        value={newLessonConfidence}
                        onChange={(e) =>
                          setNewLessonConfidence(Number(e.target.value))
                        }
                        style={{ width: "100%" }}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={newLessonText.trim().length === 0}
                  >
                    Append Lesson
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN */}
        <div className="stack">
          {/* Skeptic Challenge Callout Banner */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div className="row">
                <h3 className="card-title" style={{ marginBottom: 0 }}>
                  Skeptic Adversarial Challenge
                </h3>
                <span
                  className={`badge ${
                    evaluation.skepticVerdict.severity === "critical_block"
                      ? "badge-err"
                      : evaluation.skepticVerdict.challenged
                        ? "badge-warn"
                        : "badge-ok"
                  }`}
                >
                  {evaluation.skepticVerdict.severity === "critical_block"
                    ? "CRITICAL SAFETY BLOCK"
                    : evaluation.skepticVerdict.challenged
                      ? "CHALLENGED"
                      : "VERIFIED CLEAR"}
                </span>
              </div>
              {evaluation.skepticVerdict.marginSavedUsd > 0 && (
                <span className="badge badge-ok mono">
                  Margin Saved: +{formatUsd(evaluation.skepticVerdict.marginSavedUsd)}
                </span>
              )}
            </div>

            <div className={skepticBannerClass}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                {evaluation.skepticVerdict.challengeSummary}
              </div>
              <div style={{ marginBottom: 6 }}>
                <strong>Plan Revision:</strong>{" "}
                {evaluation.skepticVerdict.planRevision}
              </div>
              {evaluation.skepticVerdict.findings.length > 0 && (
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {evaluation.skepticVerdict.findings.map((finding, idx) => (
                    <li key={idx}>{finding}</li>
                  ))}
                </ul>
              )}
              {evaluation.skepticVerdict.memoryIdsCited.length > 0 && (
                <div className="row" style={{ marginTop: 8 }}>
                  {evaluation.skepticVerdict.memoryIdsCited.map((memId) => (
                    <span key={memId} className="badge mono">
                      Cited Brain: {memId}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 6-Agent Room Execution Timeline */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 4 }}>
              <h3 className="card-title" style={{ marginBottom: 0 }}>
                6-Agent Room Execution Timeline
              </h3>
              <span className="badge mono">
                {evaluation.memoryReads.length} memory read
                {evaluation.memoryReads.length === 1 ? "" : "s"} ·{" "}
                {evaluation.skippedRetiredMemories.length} retired skipped
              </span>
            </div>
            <p className="card-sub">
              Deterministic execution trace from Account standing through
              Skeptic challenge and Control Gateway sign-off.
            </p>

            <div className="stack" style={{ gap: 10 }}>
              {evaluation.steps.map((step) => {
                const outcomeMeta = stepOutcomeBadge(step.outcome);
                return (
                  <div key={step.order} className="card-subtle">
                    <div
                      className="row-between"
                      style={{ marginBottom: 4, gap: 8 }}
                    >
                      <div className="row" style={{ gap: 8 }}>
                        <span className="tab-num">0{step.order}</span>
                        <strong style={{ fontSize: 13.5 }}>{step.agent}</strong>
                      </div>
                      <span className={`badge ${outcomeMeta.badgeClass}`}>
                        {outcomeMeta.label}
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        marginBottom: 4,
                      }}
                    >
                      {step.summary}
                    </div>

                    <ul
                      style={{
                        margin: "0 0 4px",
                        paddingLeft: 18,
                        fontSize: 12.5,
                        color: "var(--ink-secondary)",
                      }}
                    >
                      {step.details.map((detail, idx) => (
                        <li key={idx}>{detail}</li>
                      ))}
                    </ul>

                    {(step.memoryIdsUsed.length > 0 ||
                      step.memoryIdsSkipped.length > 0) && (
                      <div className="row" style={{ marginTop: 6, gap: 6 }}>
                        {step.memoryIdsUsed.map((id) => (
                          <span key={id} className="badge badge-ok mono">
                            Brain Read: {id}
                          </span>
                        ))}
                        {step.memoryIdsSkipped.map((id) => (
                          <span key={id} className="badge badge-warn mono">
                            Skipped Retired: {id}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Quote / Line Items Table */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div>
                <h3 className="card-title">Quote / Line Items</h3>
                <p className="card-sub" style={{ marginBottom: 0 }}>
                  Fulfillment: {evaluation.erpDispatch.deliverySchedule.fulfillmentBranch}{" "}
                  · {evaluation.erpDispatch.deliverySchedule.deliveryWindow}
                </p>
              </div>
              {controlPolicy.redactInternalCosts && (
                <span className="badge badge-info">
                  Internal Costs Redacted by Control Gateway
                </span>
              )}
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>SKU</th>
                    <th>Description &amp; Notes</th>
                    <th>Qty</th>
                    <th>Unit Cost</th>
                    <th>Unit Price</th>
                    <th>GP%</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {evaluation.quoteLines.map((line) => {
                    const statusBadge = quoteLineStatusBadge(line.status);
                    return (
                      <tr key={line.lineNumber}>
                        <td className="mono">{line.lineNumber}</td>
                        <td className="mono" style={{ whiteSpace: "nowrap" }}>
                          <div>{line.sku}</div>
                          {line.customerRequestedSku && (
                            <div
                              style={{
                                fontSize: 11,
                                color: "var(--ink-muted)",
                              }}
                            >
                              Cust Ref: {line.customerRequestedSku}
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>
                            {line.description}
                          </div>
                          {line.sourcingRank && (
                            <div
                              style={{
                                fontSize: 11.5,
                                color: "var(--accent)",
                                marginTop: 2,
                              }}
                            >
                              Rank: {line.sourcingRank}
                            </div>
                          )}
                          {line.notes.length > 0 && (
                            <div
                              style={{
                                fontSize: 11.5,
                                color: "var(--ink-muted)",
                                marginTop: 2,
                              }}
                            >
                              {line.notes.join(" · ")}
                            </div>
                          )}
                        </td>
                        <td className="mono">
                          {line.qty}
                          {line.lineCount > 1 ? ` (${line.lineCount}L)` : ""}
                        </td>
                        <td className="mono">
                          {controlPolicy.redactInternalCosts ? (
                            <span className="badge badge-info">[REDACTED]</span>
                          ) : (
                            formatUsd(line.unitCostUsd)
                          )}
                        </td>
                        <td className="mono">{formatUsd(line.unitPriceUsd)}</td>
                        <td className="mono">
                          {controlPolicy.redactInternalCosts ? (
                            <span title="Internal cost basis redacted in ERP payload">
                              {line.grossMarginPct.toFixed(1)}%{" "}
                              <span
                                style={{
                                  fontSize: 10.5,
                                  color: "var(--info)",
                                }}
                              >
                                (redacted cost)
                              </span>
                            </span>
                          ) : (
                            `${line.grossMarginPct.toFixed(1)}%`
                          )}
                        </td>
                        <td>
                          <span className={`badge ${statusBadge.badgeClass}`}>
                            {statusBadge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Live edge-connector Tunnel Dispatch Card */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 6 }}>
              <div>
                <h3 className="card-title">
                  Live <code>edge-connector</code> Tunnel Dispatch Gate
                </h3>
                <p className="card-sub" style={{ marginBottom: 0 }}>
                  ERP write-backs must pass BOTH Lily Control Gateway AND the
                  customer&apos;s local <code>edge-connector</code> allowlist (
                  <code>resolveTarget</code>).
                </p>
              </div>
              <span
                className={`badge ${
                  canExecuteTunnelDispatch
                    ? "badge-ok"
                    : !tunnelEvaluation.decision.allowed ||
                        evaluation.erpDispatch.status === "blocked_by_control"
                      ? "badge-err"
                      : "badge-warn"
                }`}
              >
                {canExecuteTunnelDispatch
                  ? "TUNNEL DISPATCH READY"
                  : !tunnelEvaluation.decision.allowed
                    ? "BLOCKED BY EDGE ALLOWLIST"
                    : dispatchMeta.label}
              </span>
            </div>

            <div
              className="card-subtle"
              style={{ marginBottom: 12 }}
            >
              <label
                className="row"
                style={{ cursor: "pointer", fontSize: 12.5 }}
              >
                <input
                  type="checkbox"
                  checked={removeErpFromAllowlist}
                  onChange={(e) => setRemoveErpFromAllowlist(e.target.checked)}
                />
                <span>
                  Simulate removing{" "}
                  <code>{evaluation.erpDispatch.targetAddress}</code> from the
                  customer&apos;s local <code>edge-connector</code> allowlist
                </span>
              </label>
            </div>

            <div className="grid-2" style={{ marginBottom: 12 }}>
              {/* Gate 1: Control Gateway */}
              <div className="card-subtle">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <strong style={{ fontSize: 12.5 }}>
                    1. Lily Control Gateway
                  </strong>
                  <span
                    className={`badge ${
                      evaluation.controlDecision.canCommitToErp
                        ? "badge-ok"
                        : evaluation.erpDispatch.status === "blocked_by_control"
                          ? "badge-err"
                          : "badge-warn"
                    }`}
                  >
                    {evaluation.controlDecision.action}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--ink-secondary)",
                    marginBottom: 6,
                  }}
                >
                  {evaluation.controlDecision.reason}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                  Actor: <code>{evaluation.controlDecision.executedAs}</code> (
                  <code>{evaluation.controlDecision.userRole}</code>)
                </div>
                {evaluation.controlDecision.redactedFields.length > 0 && (
                  <div style={{ fontSize: 11.5, color: "var(--info)", marginTop: 4 }}>
                    Redacted:{" "}
                    <code>
                      {evaluation.controlDecision.redactedFields.join(", ")}
                    </code>
                  </div>
                )}
              </div>

              {/* Gate 2: edge-connector allowlist */}
              <div className="card-subtle">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <strong style={{ fontSize: 12.5 }}>
                    2. Customer <code>edge-connector</code> Allowlist
                  </strong>
                  <span
                    className={`badge ${
                      tunnelEvaluation.decision.allowed
                        ? "badge-ok"
                        : "badge-err"
                    }`}
                  >
                    {tunnelEvaluation.decision.code.toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                  <div>
                    Target: <code>{evaluation.erpDispatch.targetAddress}</code>
                  </div>
                  <div>
                    Matched rule:{" "}
                    <code>
                      {tunnelEvaluation.decision.matchedRule ?? "none (denied)"}
                    </code>
                  </div>
                  <div>
                    Dial targets:{" "}
                    <code>
                      {tunnelEvaluation.decision.dialTargets.length > 0
                        ? tunnelEvaluation.decision.dialTargets.join(", ")
                        : "[]"}
                    </code>
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "var(--ink-muted)",
                      marginTop: 4,
                    }}
                  >
                    Local log: <code>{tunnelEvaluation.decision.localLogDetail}</code>{" "}
                    (DNS lookup:{" "}
                    {tunnelEvaluation.decision.dnsLookupPerformed ? "yes" : "no"})
                  </div>
                </div>
              </div>
            </div>

            <div
              className={
                canExecuteTunnelDispatch
                  ? "banner banner-ok"
                  : !tunnelEvaluation.decision.allowed ||
                      evaluation.erpDispatch.status === "blocked_by_control"
                    ? "banner banner-err"
                    : "banner banner-warn"
              }
              style={{ marginBottom: 12 }}
            >
              {canExecuteTunnelDispatch ? (
                <>
                  <strong>Ready to stream over mTLS yamux tunnel:</strong> Both
                  Control Gateway ({evaluation.controlDecision.action}) and
                  customer allowlist (
                  <code>{tunnelEvaluation.decision.matchedRule}</code>) cleared{" "}
                  <code>{evaluation.erpDispatch.targetAddress}</code>.
                </>
              ) : (
                <>
                  <strong>ERP Dispatch Halted:</strong>{" "}
                  {!evaluation.controlDecision.canCommitToErp &&
                    `Control Gateway (${evaluation.controlDecision.action}) has not cleared ERP write-back. `}
                  {!tunnelEvaluation.decision.allowed &&
                    `Customer edge-connector refused ${evaluation.erpDispatch.targetAddress} with coarse code "denied" (target not in customer local allowlist).`}
                </>
              )}
            </div>

            <div style={{ marginBottom: 10 }}>
              <div className="field-label">
                Active Customer Allowlist Rules (
                {tunnelEvaluation.formattedRules.length})
              </div>
              <div className="row" style={{ gap: 6 }}>
                {tunnelEvaluation.formattedRules.map((rule) => (
                  <span key={rule} className="badge mono">
                    {rule}
                  </span>
                ))}
              </div>
            </div>

            <div className="row-between" style={{ marginBottom: 6 }}>
              <span className="field-label" style={{ marginBottom: 0 }}>
                ERP Write-Back Payload Preview ({evaluation.erpDispatch.erpSystem})
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowPayloadPreview((prev) => !prev)}
              >
                {showPayloadPreview ? "Hide JSON" : "Show JSON"}
              </button>
            </div>

            {showPayloadPreview && (
              <pre
                className="code-block"
                style={{ maxHeight: 280, overflowY: "auto" }}
              >
                {JSON.stringify(evaluation.erpDispatch.payloadPreview, null, 2)}
              </pre>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
