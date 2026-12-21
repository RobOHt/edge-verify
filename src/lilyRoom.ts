/**
 * Module C — Executable Multi-Agent Lily Room + Skeptic + Append-Only Company Brain + Control Gateway
 *
 * Pure, deterministic TypeScript engine with zero external runtime dependencies.
 * Grounded directly in InstaLILY's public surfaces:
 *   - Room orchestration & Skeptic: www.instalily.ai/#room
 *   - Quote-to-Win 200-line MRO RFQ: www.instalily.ai/lily-for-sales/win
 *   - Append-only Company Brain:    www.instalily.ai/how-it-works/company-brain
 *   - Control Gateway & Governance: www.instalily.ai/how-it-works/control
 */

// ---------------------------------------------------------------------------
// 1. Types & Data Models
// ---------------------------------------------------------------------------

export type RoomScenarioId = "acme-rfq" | "northfield-room" | "united-field";

export type BrainMemoryType = "correction" | "preference" | "fact";
export type BrainMemoryScope = "account" | "person" | "global";
export type BrainMemoryStatus = "active" | "retired";
export type BrainAuditAction = "created" | "retired" | "restored" | "superseded";

export type BrainRuleKey =
  | "acme_friday_dock"
  | "acme_blue_bearings"
  | "acme_preserve_sku"
  | "acme_gearbox_oem"
  | "northfield_churn_cause"
  | "united_jlg_12v_spec"
  | "united_truck_offline";

export interface BrainAuditEvent {
  id: string;
  memoryId: string;
  action: BrainAuditAction;
  timestamp: string;
  actor: string;
  reason: string;
  supersedesId?: string;
}

export interface BrainMemory {
  id: string;
  lesson: string;
  type: BrainMemoryType;
  scope: BrainMemoryScope;
  confidence: number;
  provenance: string;
  recordedAt: string;
  status: BrainMemoryStatus;
  retiredReason?: string;
  supersedesId?: string;
  scenarioId?: RoomScenarioId;
  ruleKey?: BrainRuleKey;
  /** Append-only audit events capturing creation, retirement, superseding, and restoration. */
  auditEvents?: readonly BrainAuditEvent[];
}

export interface NewBrainMemoryInput {
  id?: string;
  lesson: string;
  type: BrainMemoryType;
  scope: BrainMemoryScope;
  confidence: number;
  provenance: string;
  recordedAt?: string;
  supersedesId?: string;
  scenarioId?: RoomScenarioId;
  ruleKey?: BrainRuleKey;
  actor?: string;
}

export interface MemoryTransitionOptions {
  actor?: string;
  timestamp?: string;
}

export interface RoomScenarioDefinition {
  id: RoomScenarioId;
  name: string;
  shortTitle: string;
  surfaceRef: string;
  accountName: string;
  accountId: string;
  erpSystem: string;
  erpHost: string;
  erpPort: number;
  summary: string;
  defaultApprover: string;
}

export interface LineOverride {
  qty?: number;
  unitPriceUsd?: number;
  unitCostUsd?: number;
}

export interface AcmeRfqExceptions {
  handwrittenLine: boolean;
  competitorSku: boolean;
  nonStockGearbox: boolean;
  closedFridays: boolean;
  marginBelowFloor: boolean;
  parentAccountClaim: boolean;
  bulk200Lines: boolean;
}

export interface AcmeRfqConfig {
  scenarioId: "acme-rfq";
  exceptions: AcmeRfqExceptions;
  handwrittenPrompt: string;
  competitorRequestedSku: string;
  supplierCostDriftPct: number;
  marginFloorPct: number;
  parentAccountClaimText: string;
  parentAccountConfirmedBy: string;
  marginOverrideApproved: boolean;
  requestedDeliveryDay: "Friday" | "Monday" | "Wednesday";
  lineOverrides?: Readonly<Record<string, LineOverride>>;
}

export interface NorthfieldRoomConfig {
  scenarioId: "northfield-room";
  proposedDiscountPct: number;
  branch14NextDayAvailable: boolean;
  marginFloorPct: number;
  mariaApproved: boolean;
}

export interface UnitedFieldConfig {
  scenarioId: "united-field";
  unitModel: string;
  unitSerial: string;
  confidenceThreshold: number;
  matchConfidence: number;
  requiredVoltage: "12V DC" | "24V DC";
  candidateVoltage: "12V DC" | "24V DC";
  requiredThread: "SAE-6" | "SAE-8";
  candidateThread: "SAE-6" | "SAE-8";
  truckStockAvailable: boolean;
  offlineMode: boolean;
}

export type RoomConfig =
  | AcmeRfqConfig
  | NorthfieldRoomConfig
  | UnitedFieldConfig;

export type UserRole = "sales_rep" | "branch_manager" | "readonly_auditor";
export type ControlAction = "Allow" | "Redact" | "Block" | "Route";

export interface ControlPolicy {
  userRole: UserRole;
  signedInUser: string;
  killSwitchActive: boolean;
  redactInternalCosts: boolean;
}

export type RoomAgentName =
  | "Account Agent"
  | "Product Agent"
  | "Pricing Agent"
  | "Stock & Logistics Agent"
  | "Skeptic Agent"
  | "Control Gateway";

export type StepOutcome = "pass" | "adjusted" | "challenged" | "held" | "blocked";

export interface RoomStep {
  order: number;
  agent: RoomAgentName;
  outcome: StepOutcome;
  summary: string;
  details: string[];
  memoryIdsUsed: string[];
  memoryIdsSkipped: string[];
}

export type QuoteLineStatus = "resolved" | "held" | "blocked";

export interface QuoteLine {
  lineNumber: string;
  sku: string;
  description: string;
  qty: number;
  lineCount: number;
  unitCostUsd: number;
  unitPriceUsd: number;
  extendedCostUsd: number;
  extendedRevenueUsd: number;
  grossMarginPct: number;
  status: QuoteLineStatus;
  confidence: number;
  customerRequestedSku?: string;
  sourcingRank?: string;
  notes: string[];
}

export interface RoomTotals {
  revenueUsd: number;
  costUsd: number;
  grossProfitUsd: number;
  grossMarginPct: number;
  liftgateFeeUsd: number;
  totalLines: number;
  resolvedLines: number;
  heldLines: number;
  blockedLines: number;
}

export interface SkepticVerdict {
  challenged: boolean;
  severity: "none" | "advisory" | "hold" | "critical_block";
  challengeSummary: string;
  planRevision: string;
  marginSavedUsd: number;
  findings: string[];
  memoryIdsCited: string[];
}

export interface ControlDecision {
  action: ControlAction;
  executedAs: string;
  userRole: UserRole;
  killSwitchActive: boolean;
  erpWriteTarget: string;
  canCommitToErp: boolean;
  blockingGates: string[];
  redactedFields: string[];
  reason: string;
}

export type ErpDispatchStatus =
  | "ready"
  | "held_for_approval"
  | "blocked_by_control";

export interface DeliveryScheduleSummary {
  deliveryWindow: string;
  liftgateRequired: boolean;
  liftgateFeeUsd: number;
  fulfillmentBranch: string;
  offlineTruckStock?: boolean;
}

export interface ErpDispatch {
  erpSystem: string;
  targetHost: string;
  targetPort: number;
  targetAddress: string;
  status: ErpDispatchStatus;
  payloadPreview: Record<string, unknown>;
  deliverySchedule: DeliveryScheduleSummary;
}

export interface MemoryRead {
  memoryId: string;
  lesson: string;
  type: BrainMemoryType;
  scope: BrainMemoryScope;
  confidence: number;
  provenance: string;
  agents: RoomAgentName[];
  effect: string;
}

export interface RetiredMemorySkip {
  memoryId: string;
  lesson: string;
  retiredReason: string;
  agent: RoomAgentName;
  note: string;
}

export interface RoomEvaluation {
  scenario: RoomScenarioDefinition;
  steps: RoomStep[];
  quoteLines: QuoteLine[];
  totals: RoomTotals;
  skepticVerdict: SkepticVerdict;
  controlDecision: ControlDecision;
  erpDispatch: ErpDispatch;
  memoryReads: MemoryRead[];
  skippedRetiredMemories: RetiredMemorySkip[];
  brainAuditLog: BrainAuditEvent[];
}

// ---------------------------------------------------------------------------
// 2. Deterministic Helpers
// ---------------------------------------------------------------------------

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function computeMarginPct(revenueUsd: number, costUsd: number): number {
  if (revenueUsd <= 0) return 0;
  return round2(((revenueUsd - costUsd) / revenueUsd) * 100);
}

function nextDeterministicTimestamp(baseIso: string, offsetSeconds: number): string {
  const parsed = Date.parse(baseIso);
  const baseMs = Number.isNaN(parsed) ? Date.parse("2026-04-01T12:00:00.000Z") : parsed;
  return new Date(baseMs + offsetSeconds * 1000).toISOString();
}

function formatUsd(amount: number): string {
  const rounded = round2(amount);
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getBaseAuditEvents(memory: BrainMemory): readonly BrainAuditEvent[] {
  if (memory.auditEvents && memory.auditEvents.length > 0) {
    return memory.auditEvents;
  }
  return [
    {
      id: `audit-${memory.id}-01`,
      memoryId: memory.id,
      action: "created",
      timestamp: memory.recordedAt,
      actor: memory.provenance,
      reason: "Initial lesson recorded in Company Brain",
      ...(memory.supersedesId ? { supersedesId: memory.supersedesId } : {}),
    },
  ];
}

// ---------------------------------------------------------------------------
// 3. Company Brain Append-Only Versioned Memory Operations
// ---------------------------------------------------------------------------

/**
 * Append a new versioned lesson to the Company Brain.
 * Never mutates the input array or its entries. If `entry.supersedesId` targets an
 * existing memory, that prior memory is marked `"retired"` with a `"superseded"`
 * audit event (append-only — never deleted).
 */
export function addMemory(
  memories: readonly BrainMemory[],
  entry: NewBrainMemoryInput
): BrainMemory[] {
  const existingIds = new Set(memories.map((m) => m.id));
  let newId = entry.id?.trim() || `mem-custom-${memories.length + 1}`;
  let suffix = 2;
  while (existingIds.has(newId)) {
    newId = `${entry.id?.trim() || "mem-custom"}-${memories.length + suffix}`;
    suffix += 1;
  }

  const recordedAt =
    entry.recordedAt ??
    nextDeterministicTimestamp("2026-04-15T09:00:00.000Z", (memories.length + 1) * 60);
  const actor = entry.actor ?? entry.provenance;
  const confidence = round2(clamp(entry.confidence, 0, 1));

  const createdEvent: BrainAuditEvent = {
    id: `audit-${newId}-01`,
    memoryId: newId,
    action: "created",
    timestamp: recordedAt,
    actor,
    reason: entry.supersedesId
      ? `Appended new lesson superseding ${entry.supersedesId}`
      : "Appended new lesson to Company Brain",
    ...(entry.supersedesId ? { supersedesId: entry.supersedesId } : {}),
  };

  const nextMemories: BrainMemory[] = memories.map((memory) => {
    if (entry.supersedesId && memory.id === entry.supersedesId) {
      const priorEvents = getBaseAuditEvents(memory);
      const supersededEvent: BrainAuditEvent = {
        id: `audit-${memory.id}-${String(priorEvents.length + 1).padStart(2, "0")}`,
        memoryId: memory.id,
        action: "superseded",
        timestamp: recordedAt,
        actor,
        reason: `Superseded by ${newId}`,
      };
      return {
        ...memory,
        status: "retired",
        retiredReason: `Superseded by ${newId}`,
        auditEvents: [...priorEvents, supersededEvent],
      };
    }
    return memory;
  });

  const newMemory: BrainMemory = {
    id: newId,
    lesson: entry.lesson.trim(),
    type: entry.type,
    scope: entry.scope,
    confidence,
    provenance: entry.provenance.trim(),
    recordedAt,
    status: "active",
    ...(entry.supersedesId ? { supersedesId: entry.supersedesId } : {}),
    ...(entry.scenarioId ? { scenarioId: entry.scenarioId } : {}),
    ...(entry.ruleKey ? { ruleKey: entry.ruleKey } : {}),
    auditEvents: [createdEvent],
  };

  return [...nextMemories, newMemory];
}

/**
 * Retire a Company Brain memory by ID.
 * NEVER deletes or mutates in place — returns a new array with `status: "retired"`,
 * `retiredReason`, and an appended `"retired"` audit event.
 */
export function retireMemory(
  memories: readonly BrainMemory[],
  id: string,
  reason: string,
  options?: MemoryTransitionOptions
): BrainMemory[] {
  const cleanReason = reason.trim() || "Retired via Company Brain review";
  return memories.map((memory) => {
    if (memory.id !== id) {
      return memory;
    }
    const priorEvents = getBaseAuditEvents(memory);
    const lastTimestamp = priorEvents[priorEvents.length - 1]?.timestamp ?? memory.recordedAt;
    const timestamp =
      options?.timestamp ?? nextDeterministicTimestamp(lastTimestamp, 60);
    const retireEvent: BrainAuditEvent = {
      id: `audit-${memory.id}-${String(priorEvents.length + 1).padStart(2, "0")}`,
      memoryId: memory.id,
      action: "retired",
      timestamp,
      actor: options?.actor ?? "operator",
      reason: cleanReason,
    };
    return {
      ...memory,
      status: "retired",
      retiredReason: cleanReason,
      auditEvents: [...priorEvents, retireEvent],
    };
  });
}

/**
 * Restore a previously retired Company Brain memory so users can toggle live in the UI
 * and immediately observe the Room output change.
 * NEVER mutates in place and preserves full append-only audit history.
 */
export function restoreMemory(
  memories: readonly BrainMemory[],
  id: string,
  options?: MemoryTransitionOptions & { reason?: string }
): BrainMemory[] {
  const cleanReason = options?.reason?.trim() || "Restored to active status";
  return memories.map((memory) => {
    if (memory.id !== id) {
      return memory;
    }
    const priorEvents = getBaseAuditEvents(memory);
    const lastTimestamp = priorEvents[priorEvents.length - 1]?.timestamp ?? memory.recordedAt;
    const timestamp =
      options?.timestamp ?? nextDeterministicTimestamp(lastTimestamp, 60);
    const restoreEvent: BrainAuditEvent = {
      id: `audit-${memory.id}-${String(priorEvents.length + 1).padStart(2, "0")}`,
      memoryId: memory.id,
      action: "restored",
      timestamp,
      actor: options?.actor ?? "operator",
      reason: cleanReason,
    };
    const { retiredReason: _removedReason, ...rest } = memory;
    return {
      ...rest,
      status: "active",
      auditEvents: [...priorEvents, restoreEvent],
    };
  });
}

/**
 * Extract a chronological append-only audit log across all Company Brain memories.
 */
export function getBrainAuditLog(memories: readonly BrainMemory[]): BrainAuditEvent[] {
  const events: BrainAuditEvent[] = [];
  for (const memory of memories) {
    events.push(...getBaseAuditEvents(memory));
  }
  return events.sort((a, b) => {
    const cmp = a.timestamp.localeCompare(b.timestamp);
    return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
  });
}

/**
 * Filter memories relevant to a scenario (scenario-bound or global unscoped memories).
 */
export function getScenarioMemories(
  memories: readonly BrainMemory[],
  scenarioId: RoomScenarioId
): BrainMemory[] {
  return memories.filter(
    (memory) =>
      memory.scenarioId === scenarioId ||
      (memory.scenarioId === undefined && memory.scope === "global")
  );
}

// ---------------------------------------------------------------------------
// 4. Seeded Industrial Scenarios & Default Company Brain Memories
// ---------------------------------------------------------------------------

export const ROOM_SCENARIOS: Readonly<Record<RoomScenarioId, RoomScenarioDefinition>> = {
  "acme-rfq": {
    id: "acme-rfq",
    name: "Acme Fabrication 200-Line MRO RFQ",
    shortTitle: "Acme 200-Line RFQ",
    surfaceRef: "www.instalily.ai/lily-for-sales/win",
    accountName: "Acme Fabrication",
    accountId: "ACME-FAB-0441",
    erpSystem: "Epicor Prophet 21",
    erpHost: "p21-prd.corp.local",
    erpPort: 1433,
    summary:
      "200-line industrial MRO RFQ with handwritten shorthand, competitor SKU cross-reference, non-stock gearbox sourcing, Friday dock/liftgate memory, +14% supplier cost drift, and unverified parent-account billing claim.",
    defaultApprover: "Dana Mercer (Credit & Margin Desk)",
  },
  "northfield-room": {
    id: "northfield-room",
    name: "Northfield Roofing $42,300 Retention / Switch-Back Room",
    shortTitle: "Northfield $42.3k Room",
    surfaceRef: "www.instalily.ai/#room",
    accountName: "Northfield Roofing",
    accountId: "NF-ROOF-8820",
    erpSystem: "SAP ECC + Salesforce",
    erpHost: "sap-prd.corp.local",
    erpPort: 3300,
    summary:
      "Commercial roofing win-back Room where Skeptic challenges a knee-jerk price discount using Company Brain order history and pivots to Branch 14 next-day delivery before Maria approves.",
    defaultApprover: "Maria Alvarez (Branch Sales Manager)",
  },
  "united-field": {
    id: "united-field",
    name: "United Rentals Field Service Parts & Safety Cross-Reference",
    shortTitle: "United Rentals Field",
    surfaceRef: "www.instalily.ai/how-it-works/control",
    accountName: "United Rentals — Branch 412 Fleet",
    accountId: "UR-BR412-FLEET",
    erpSystem: "RentalMan ERP",
    erpHost: "rentalman-erp.corp.local",
    erpPort: 5432,
    summary:
      "Offline-first field service lookup for a JLG 600S Boom Lift hydraulic solenoid and limit switch with 0.90 confidence gate and automatic hard block on safety-critical voltage/thread mismatches.",
    defaultApprover: "Marcus Vance (Fleet Safety Lead)",
  },
};

export const ROOM_SCENARIO_LIST: readonly RoomScenarioDefinition[] = [
  ROOM_SCENARIOS["acme-rfq"],
  ROOM_SCENARIOS["northfield-room"],
  ROOM_SCENARIOS["united-field"],
];

export const MEMORY_IDS = {
  ACME_FRIDAY_DOCK: "mem-acme-friday-dock",
  ACME_BLUE_BEARINGS: "mem-acme-blue-bearings",
  ACME_PRESERVE_SKU: "mem-acme-preserve-sku",
  ACME_GEARBOX_OEM: "mem-acme-gearbox-oem",
  NORTHFIELD_CHURN_CAUSE: "mem-northfield-churn-cause",
  UNITED_JLG_12V_SPEC: "mem-united-jlg-12v",
  UNITED_TRUCK_OFFLINE: "mem-united-truck-offline",
} as const;

const SEED_MEMORIES: readonly BrainMemory[] = [
  {
    id: MEMORY_IDS.ACME_BLUE_BEARINGS,
    lesson:
      "When Acme Fabrication writes 'the blue ones', they mean 6203-2RS blue-seal radial bearings sold in 12-pack inner boxes ('30ish' resolves to pack qty 36).",
    type: "correction",
    scope: "person",
    confidence: 0.94,
    provenance: "Prior RFQ #P21-88412 Correction (Inside Sales)",
    recordedAt: "2026-02-11T15:10:00.000Z",
    status: "active",
    scenarioId: "acme-rfq",
    ruleKey: "acme_blue_bearings",
  },
  {
    id: MEMORY_IDS.ACME_PRESERVE_SKU,
    lesson:
      "When cross-referencing competitor SKUs (e.g., SKF 6203-2RSH) to house equivalents, always preserve Acme's requested SKU in the P21 customer-part-reference field.",
    type: "preference",
    scope: "account",
    confidence: 0.95,
    provenance: "Acme Receiving Audit 2025-11",
    recordedAt: "2026-02-18T11:30:00.000Z",
    status: "active",
    scenarioId: "acme-rfq",
    ruleKey: "acme_preserve_sku",
  },
  {
    id: MEMORY_IDS.ACME_GEARBOX_OEM,
    lesson:
      "For non-stock 56C sealed gearboxes on Acme Fabrication quotes, rank outright purchase ahead of exchange core and prioritize OEM suppliers first.",
    type: "preference",
    scope: "account",
    confidence: 0.92,
    provenance: "Acme Maintenance Lead Spec Note (R. Patel)",
    recordedAt: "2026-03-04T16:45:00.000Z",
    status: "active",
    scenarioId: "acme-rfq",
    ruleKey: "acme_gearbox_oem",
  },
  {
    id: MEMORY_IDS.ACME_FRIDAY_DOCK,
    lesson:
      "Acme Fabrication Riverside yard dock is closed Fridays and requires a liftgate truck — shift Friday deliveries to Monday AM and add $95 liftgate service.",
    type: "preference",
    scope: "account",
    confidence: 0.97,
    provenance: "Rep Note (T. Kowalski) + 3 Failed Friday Deliveries in P21",
    recordedAt: "2026-03-19T14:20:00.000Z",
    status: "active",
    scenarioId: "acme-rfq",
    ruleKey: "acme_friday_dock",
  },
  {
    id: MEMORY_IDS.NORTHFIELD_CHURN_CAUSE,
    lesson:
      "Northfield Roofing previously left over late deliveries, not price — challenge price cuts and pivot offers to Branch 14 next-day delivery SLA.",
    type: "fact",
    scope: "account",
    confidence: 0.96,
    provenance: "SAP Delivery SLA History + Q3 Loss Post-Mortem (Maria Alvarez)",
    recordedAt: "2026-03-25T10:15:00.000Z",
    status: "active",
    scenarioId: "northfield-room",
    ruleKey: "northfield_churn_cause",
  },
  {
    id: MEMORY_IDS.UNITED_JLG_12V_SPEC,
    lesson:
      "JLG 600S Boom Lift hydraulic manifolds require strictly 12V DC SAE-6 solenoid coils — 24V or thread mismatches cause unsafe boom valve latching and must hard-block.",
    type: "fact",
    scope: "global",
    confidence: 0.99,
    provenance: "JLG Service Bulletin TSB-600S-14 + United Rentals Safety Policy",
    recordedAt: "2026-03-28T08:05:00.000Z",
    status: "active",
    scenarioId: "united-field",
    ruleKey: "united_jlg_12v_spec",
  },
  {
    id: MEMORY_IDS.UNITED_TRUCK_OFFLINE,
    lesson:
      "Branch 412 service trucks check onboard truck-bin inventory offline-first before raising branch transfer orders in RentalMan ERP.",
    type: "preference",
    scope: "account",
    confidence: 0.95,
    provenance: "United Rentals Field Ops Dispatch SOP",
    recordedAt: "2026-04-02T13:40:00.000Z",
    status: "active",
    scenarioId: "united-field",
    ruleKey: "united_truck_offline",
  },
];

export function createDefaultBrainMemories(): BrainMemory[] {
  return SEED_MEMORIES.map((memory) => ({
    ...memory,
    auditEvents: [...getBaseAuditEvents(memory)],
  }));
}

export function createDefaultConfig(scenarioId: "acme-rfq"): AcmeRfqConfig;
export function createDefaultConfig(scenarioId: "northfield-room"): NorthfieldRoomConfig;
export function createDefaultConfig(scenarioId: "united-field"): UnitedFieldConfig;
export function createDefaultConfig(scenarioId: RoomScenarioId): RoomConfig;
export function createDefaultConfig(scenarioId: RoomScenarioId): RoomConfig {
  switch (scenarioId) {
    case "acme-rfq":
      return {
        scenarioId: "acme-rfq",
        exceptions: {
          handwrittenLine: true,
          competitorSku: true,
          nonStockGearbox: true,
          closedFridays: true,
          marginBelowFloor: true,
          parentAccountClaim: true,
          bulk200Lines: true,
        },
        handwrittenPrompt: "need the blue ones again, 30ish?",
        competitorRequestedSku: "SKF 6203-2RSH",
        supplierCostDriftPct: 14,
        marginFloorPct: 22,
        parentAccountClaimText: "Per Dan, bill Acme Holdings",
        parentAccountConfirmedBy: "",
        marginOverrideApproved: false,
        requestedDeliveryDay: "Friday",
      };
    case "northfield-room":
      return {
        scenarioId: "northfield-room",
        proposedDiscountPct: 12,
        branch14NextDayAvailable: true,
        marginFloorPct: 20,
        mariaApproved: false,
      };
    case "united-field":
      return {
        scenarioId: "united-field",
        unitModel: "JLG 600S Boom Lift",
        unitSerial: "UR-600S-4189",
        confidenceThreshold: 0.9,
        matchConfidence: 0.93,
        requiredVoltage: "12V DC",
        candidateVoltage: "24V DC",
        requiredThread: "SAE-6",
        candidateThread: "SAE-6",
        truckStockAvailable: true,
        offlineMode: true,
      };
  }
}

export function createDefaultControlPolicy(
  overrides?: Partial<ControlPolicy>
): ControlPolicy {
  return {
    userRole: "sales_rep",
    signedInUser: "Maria Alvarez",
    killSwitchActive: false,
    redactInternalCosts: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 5. Internal Memory Lookup Tracker
// ---------------------------------------------------------------------------

interface MemoryLookupResult {
  active: BrainMemory | undefined;
  retired: BrainMemory | undefined;
}

class MemoryTracker {
  private readonly reads = new Map<string, MemoryRead>();
  private readonly skipped = new Map<string, RetiredMemorySkip>();
  private readonly memories: readonly BrainMemory[];

  constructor(memories: readonly BrainMemory[]) {
    this.memories = memories;
  }

  lookup(id: string, ruleKey: BrainRuleKey): MemoryLookupResult {
    const matches = this.memories.filter(
      (m) => m.ruleKey === ruleKey || m.id === id
    );
    const active = [...matches].reverse().find((m) => m.status === "active");
    const retired =
      active === undefined
        ? [...matches].reverse().find((m) => m.status === "retired")
        : undefined;
    return { active, retired };
  }

  recordRead(memory: BrainMemory, agent: RoomAgentName, effect: string): void {
    const existing = this.reads.get(memory.id);
    if (existing) {
      if (!existing.agents.includes(agent)) {
        existing.agents.push(agent);
      }
      if (!existing.effect.includes(effect)) {
        existing.effect = `${existing.effect}; ${effect}`;
      }
      return;
    }
    this.reads.set(memory.id, {
      memoryId: memory.id,
      lesson: memory.lesson,
      type: memory.type,
      scope: memory.scope,
      confidence: memory.confidence,
      provenance: memory.provenance,
      agents: [agent],
      effect,
    });
  }

  recordSkip(memory: BrainMemory, agent: RoomAgentName, note: string): void {
    if (this.skipped.has(memory.id)) {
      return;
    }
    this.skipped.set(memory.id, {
      memoryId: memory.id,
      lesson: memory.lesson,
      retiredReason: memory.retiredReason ?? "Retired in Company Brain",
      agent,
      note,
    });
  }

  getCustomActiveMemories(scenarioId: RoomScenarioId): BrainMemory[] {
    const knownRuleKeys = new Set<string>([
      "acme_friday_dock",
      "acme_blue_bearings",
      "acme_preserve_sku",
      "acme_gearbox_oem",
      "northfield_churn_cause",
      "united_jlg_12v_spec",
      "united_truck_offline",
    ]);
    const knownIds = new Set<string>(Object.values(MEMORY_IDS));
    return this.memories.filter(
      (m) =>
        m.status === "active" &&
        !knownIds.has(m.id) &&
        !(m.ruleKey && knownRuleKeys.has(m.ruleKey)) &&
        (m.scenarioId === scenarioId ||
          (m.scenarioId === undefined && m.scope === "global"))
    );
  }

  toReads(): MemoryRead[] {
    return Array.from(this.reads.values());
  }

  toSkipped(): RetiredMemorySkip[] {
    return Array.from(this.skipped.values());
  }
}

// ---------------------------------------------------------------------------
// 6. Control Gateway Evaluation (Shared Across All 3 Scenarios)
// ---------------------------------------------------------------------------

interface ControlGatewayInput {
  scenario: RoomScenarioDefinition;
  controlPolicy: ControlPolicy;
  businessGates: string[];
  safetyHardBlocks: string[];
  quoteLines: readonly QuoteLine[];
  totals: RoomTotals;
  deliverySchedule: DeliveryScheduleSummary;
  skepticVerdict: SkepticVerdict;
  extraPayloadFields?: Record<string, unknown>;
}

function evaluateControlGateway(input: ControlGatewayInput): {
  step: RoomStep;
  controlDecision: ControlDecision;
  erpDispatch: ErpDispatch;
} {
  const {
    scenario,
    controlPolicy,
    businessGates,
    safetyHardBlocks,
    quoteLines,
    totals,
    deliverySchedule,
    skepticVerdict,
    extraPayloadFields,
  } = input;

  const targetAddress = `${scenario.erpHost}:${scenario.erpPort}`;
  const hardBlocks: string[] = [];

  if (controlPolicy.killSwitchActive) {
    hardBlocks.push("Control Kill Switch Active: all ERP write-backs suspended globally");
  }
  if (controlPolicy.userRole === "readonly_auditor") {
    hardBlocks.push(
      `Role Policy Block: signed-in user "${controlPolicy.signedInUser}" (${controlPolicy.userRole}) has read-only ERP permissions`
    );
  }
  for (const safetyBlock of safetyHardBlocks) {
    hardBlocks.push(safetyBlock);
  }

  const blockingGates = [...hardBlocks, ...businessGates];
  const redact = controlPolicy.redactInternalCosts;
  const redactedFields = redact
    ? ["internalCostUsd", "supplierAuthToken", "lines[*].unitCostUsd"]
    : [];

  let action: ControlAction;
  let canCommitToErp: boolean;
  let dispatchStatus: ErpDispatchStatus;
  let reason: string;
  let stepOutcome: StepOutcome;

  if (hardBlocks.length > 0) {
    action = "Block";
    canCommitToErp = false;
    dispatchStatus = "blocked_by_control";
    stepOutcome = "blocked";
    reason = `Hard-blocked ERP write-back to ${targetAddress}: ${hardBlocks.join("; ")}`;
  } else if (businessGates.length > 0) {
    action = "Route";
    canCommitToErp = false;
    dispatchStatus = "held_for_approval";
    stepOutcome = "held";
    reason = `Routed to ${scenario.defaultApprover} before ERP write-back (${businessGates.length} open gate${businessGates.length === 1 ? "" : "s"}).`;
  } else if (redact) {
    action = "Redact";
    canCommitToErp = true;
    dispatchStatus = "ready";
    stepOutcome = "adjusted";
    reason = `Authorized as ${controlPolicy.signedInUser} (${controlPolicy.userRole}); redacted ${redactedFields.length} internal cost/token fields before dispatch to ${targetAddress}.`;
  } else {
    action = "Allow";
    canCommitToErp = true;
    dispatchStatus = "ready";
    stepOutcome = "pass";
    reason = `Authorized as ${controlPolicy.signedInUser} (${controlPolicy.userRole}); all business, safety, and policy gates cleared for ${targetAddress}.`;
  }

  const rawSupplierToken = `${scenario.id.replace("-", "_")}_svc_tok_9f4a`;
  const payloadLines = quoteLines.map((line) => ({
    lineNumber: line.lineNumber,
    sku: line.sku,
    qty: line.qty,
    lineCount: line.lineCount,
    unitPriceUsd: line.unitPriceUsd,
    unitCostUsd: redact ? "[REDACTED]" : line.unitCostUsd,
    status: line.status,
    ...(line.customerRequestedSku
      ? { customerRequestedSku: line.customerRequestedSku }
      : {}),
  }));

  const payloadPreview: Record<string, unknown> = {
    erpSystem: scenario.erpSystem,
    endpoint: targetAddress,
    accountId: scenario.accountId,
    accountName: scenario.accountName,
    executedAs: controlPolicy.signedInUser,
    userRole: controlPolicy.userRole,
    policyAction: action,
    dispatchStatus,
    totalLines: totals.totalLines,
    quoteRevenueUsd: totals.revenueUsd,
    internalCostUsd: redact ? "[REDACTED]" : totals.costUsd,
    grossMarginPct: totals.grossMarginPct,
    supplierAuthToken: redact ? "[REDACTED]" : rawSupplierToken,
    deliveryWindow: deliverySchedule.deliveryWindow,
    liftgateRequired: deliverySchedule.liftgateRequired,
    liftgateFeeUsd: deliverySchedule.liftgateFeeUsd,
    fulfillmentBranch: deliverySchedule.fulfillmentBranch,
    skepticChallenged: skepticVerdict.challenged,
    lines: payloadLines,
    ...(extraPayloadFields ?? {}),
  };

  const controlDecision: ControlDecision = {
    action,
    executedAs: controlPolicy.signedInUser,
    userRole: controlPolicy.userRole,
    killSwitchActive: controlPolicy.killSwitchActive,
    erpWriteTarget: targetAddress,
    canCommitToErp,
    blockingGates,
    redactedFields,
    reason,
  };

  const erpDispatch: ErpDispatch = {
    erpSystem: scenario.erpSystem,
    targetHost: scenario.erpHost,
    targetPort: scenario.erpPort,
    targetAddress,
    status: dispatchStatus,
    payloadPreview,
    deliverySchedule,
  };

  const stepDetails: string[] = [
    `Executed strictly as signed-in user: ${controlPolicy.signedInUser} (role: ${controlPolicy.userRole}).`,
    `Policy verdict: ${action} -> ERP target ${targetAddress} (${dispatchStatus}).`,
    `Kill switch: ${controlPolicy.killSwitchActive ? "ACTIVE (hard block)" : "inactive"}.`,
  ];
  if (redactedFields.length > 0) {
    stepDetails.push(`Redacted fields: ${redactedFields.join(", ")}.`);
  }
  for (const gate of blockingGates) {
    stepDetails.push(`Gate: ${gate}`);
  }

  const step: RoomStep = {
    order: 6,
    agent: "Control Gateway",
    outcome: stepOutcome,
    summary: reason,
    details: stepDetails,
    memoryIdsUsed: [],
    memoryIdsSkipped: [],
  };

  return { step, controlDecision, erpDispatch };
}

// ---------------------------------------------------------------------------
// 7. Totals Computation Helper
// ---------------------------------------------------------------------------

function computeTotals(
  quoteLines: readonly QuoteLine[],
  liftgateFeeUsd: number
): RoomTotals {
  let revenueUsd = 0;
  let costUsd = 0;
  let totalLines = 0;
  let resolvedLines = 0;
  let heldLines = 0;
  let blockedLines = 0;

  for (const line of quoteLines) {
    revenueUsd += line.extendedRevenueUsd;
    costUsd += line.extendedCostUsd;
    totalLines += line.lineCount;
    if (line.status === "resolved") {
      resolvedLines += line.lineCount;
    } else if (line.status === "held") {
      heldLines += line.lineCount;
    } else {
      blockedLines += line.lineCount;
    }
  }

  const roundedRevenue = round2(revenueUsd);
  const roundedCost = round2(costUsd);
  const grossProfitUsd = round2(roundedRevenue - roundedCost);

  return {
    revenueUsd: roundedRevenue,
    costUsd: roundedCost,
    grossProfitUsd,
    grossMarginPct: computeMarginPct(roundedRevenue, roundedCost),
    liftgateFeeUsd: round2(liftgateFeeUsd),
    totalLines,
    resolvedLines,
    heldLines,
    blockedLines,
  };
}

// ---------------------------------------------------------------------------
// 8. Scenario 1: Acme Fabrication 200-Line MRO RFQ (Epicor Prophet 21)
// ---------------------------------------------------------------------------

function buildAcmeLine(
  lineNumber: string,
  sku: string,
  description: string,
  baseQty: number,
  baseUnitCostUsd: number,
  baseUnitPriceUsd: number,
  override: LineOverride | undefined,
  extra?: Partial<Pick<QuoteLine, "lineCount" | "status" | "confidence" | "customerRequestedSku" | "sourcingRank" | "notes">>
): QuoteLine {
  const qty = Math.max(1, Math.round(override?.qty ?? baseQty));
  const unitCostUsd = round2(Math.max(0, override?.unitCostUsd ?? baseUnitCostUsd));
  const unitPriceUsd = round2(Math.max(0, override?.unitPriceUsd ?? baseUnitPriceUsd));
  const extendedCostUsd = round2(qty * unitCostUsd);
  const extendedRevenueUsd = round2(qty * unitPriceUsd);
  return {
    lineNumber,
    sku,
    description,
    qty,
    lineCount: extra?.lineCount ?? 1,
    unitCostUsd,
    unitPriceUsd,
    extendedCostUsd,
    extendedRevenueUsd,
    grossMarginPct: computeMarginPct(extendedRevenueUsd, extendedCostUsd),
    status: extra?.status ?? "resolved",
    confidence: extra?.confidence ?? 0.98,
    ...(extra?.customerRequestedSku
      ? { customerRequestedSku: extra.customerRequestedSku }
      : {}),
    ...(extra?.sourcingRank ? { sourcingRank: extra.sourcingRank } : {}),
    notes: extra?.notes ? [...extra.notes] : [],
  };
}

function evaluateAcmeRfq(
  scenario: RoomScenarioDefinition,
  config: AcmeRfqConfig,
  memories: readonly BrainMemory[],
  controlPolicy: ControlPolicy
): RoomEvaluation {
  const tracker = new MemoryTracker(memories);
  const steps: RoomStep[] = [];
  const businessGates: string[] = [];
  const overrides = config.lineOverrides ?? {};

  // --- Step 1: Account Agent ---
  const accountDetails: string[] = [
    `Verified account ${scenario.accountName} (${scenario.accountId}) in ${scenario.erpSystem}: active Net-30 terms, $150,000 credit limit.`,
  ];
  const accountUsed: string[] = [];
  let accountOutcome: StepOutcome = "pass";
  const parentClaimActive = config.exceptions.parentAccountClaim;
  const confirmedBy = config.parentAccountConfirmedBy.trim();
  const parentAccountUnverified = parentClaimActive && confirmedBy.length === 0;

  if (parentClaimActive) {
    if (parentAccountUnverified) {
      accountOutcome = "held";
      const gate = `Unverified Parent-Account Authorization: "${config.parentAccountClaimText}" has no verified credit signatory — hard hold until named human confirms`;
      businessGates.push(gate);
      accountDetails.push(
        `Flagged billing authority claim: "${config.parentAccountClaimText}" -> "Dan" is not on the Acme Holdings authorized signatory ledger.`
      );
      accountDetails.push("Applied hard hold until a named human confirms parent-account billing.");
    } else {
      accountOutcome = "adjusted";
      accountDetails.push(
        `Parent-account billing ("${config.parentAccountClaimText}") confirmed by named approver: ${confirmedBy}.`
      );
    }
  } else {
    accountDetails.push("Billing remains on standard Acme Fabrication (ACME-FAB-0441) credit line.");
  }

  for (const customMem of tracker.getCustomActiveMemories("acme-rfq")) {
    tracker.recordRead(customMem, "Account Agent", "Custom Company Brain lesson surfaced in Room");
    accountUsed.push(customMem.id);
    accountDetails.push(`Applied custom Brain memory [${customMem.id}]: ${customMem.lesson}`);
  }

  steps.push({
    order: 1,
    agent: "Account Agent",
    outcome: accountOutcome,
    summary: parentAccountUnverified
      ? `Hard hold: unverified parent-account claim ("${config.parentAccountClaimText}") requires named human confirmation.`
      : `Account ${scenario.accountName} standing and billing authorization verified.`,
    details: accountDetails,
    memoryIdsUsed: accountUsed,
    memoryIdsSkipped: [],
  });

  // --- Step 2: Product Agent ---
  const productDetails: string[] = [];
  const productUsed: string[] = [];
  const productSkipped: string[] = [];
  let productOutcome: StepOutcome = "pass";
  const quoteLines: QuoteLine[] = [];

  // Base 4 clean SKUs
  quoteLines.push(
    buildAcmeLine(
      "01",
      "SKF-6205-2RS",
      "Deep Groove Ball Bearing 25x52x15mm Sealed",
      40,
      14.2,
      21.5,
      overrides["01"],
      { notes: ["Clean P21 catalog match — Branch 02 stock"] }
    )
  );

  // Line 02: Gates A48 V-Belt (cost drift applied in Pricing Agent if marginBelowFloor is active)
  const driftMultiplier = config.exceptions.marginBelowFloor
    ? 1 + config.supplierCostDriftPct / 100
    : 1;
  const line02BaseCost = round2(11.5 * driftMultiplier);
  quoteLines.push(
    buildAcmeLine(
      "02",
      "GATES-A48",
      "Hi-Power II Classical V-Belt A48",
      60,
      line02BaseCost,
      15.4,
      overrides["02"],
      {
        notes: config.exceptions.marginBelowFloor
          ? [`Supplier cost updated +${config.supplierCostDriftPct}% ($11.50 -> ${formatUsd(line02BaseCost)})`]
          : ["Clean P21 catalog match — standard supplier cost"],
      }
    )
  );

  quoteLines.push(
    buildAcmeLine(
      "03",
      "PARKER-2-214-N70",
      "Nitrile O-Ring Seal Kit AS568-214",
      50,
      6.4,
      9.8,
      overrides["03"],
      { notes: ["Clean P21 catalog match — Branch 02 stock"] }
    )
  );

  quoteLines.push(
    buildAcmeLine(
      "04",
      "LOVEJOY-L095-HUB",
      'Jaw Coupling Hub 7/8" Bore',
      24,
      18.6,
      27.9,
      overrides["04"],
      { notes: ["Clean P21 catalog match — Branch 02 stock"] }
    )
  );

  productDetails.push("Matched 4 core MRO SKUs directly against Epicor Prophet 21 item master.");

  // Exception 1: Handwritten shorthand line
  if (config.exceptions.handwrittenLine) {
    const blueLookup = tracker.lookup(
      MEMORY_IDS.ACME_BLUE_BEARINGS,
      "acme_blue_bearings"
    );
    if (blueLookup.active) {
      tracker.recordRead(
        blueLookup.active,
        "Product Agent",
        'Resolved handwritten "the blue ones, 30ish?" -> 6203-2RS (pack qty 36)'
      );
      productUsed.push(blueLookup.active.id);
      productOutcome = "adjusted";
      quoteLines.push(
        buildAcmeLine(
          "05",
          "6203-2RS",
          "Blue-Seal Radial Ball Bearing 17x40x12mm (12-pk x 3)",
          36,
          7.8,
          11.9,
          overrides["05"],
          {
            confidence: 0.94,
            notes: [
              `Resolved handwritten note "${config.handwrittenPrompt}" -> 6203-2RS inferred pack qty 36 via Brain [${blueLookup.active.id}]`,
            ],
          }
        )
      );
      productDetails.push(
        `Resolved handwritten line "${config.handwrittenPrompt}" -> 6203-2RS qty 36 (3x12 inner packs) using active Brain memory [${blueLookup.active.id}].`
      );
    } else {
      if (blueLookup.retired) {
        tracker.recordSkip(
          blueLookup.retired,
          "Product Agent",
          "Retired shorthand memory skipped; handwritten SKU requires manual confirmation"
        );
        productSkipped.push(blueLookup.retired.id);
        productDetails.push(
          `Skipped retired Brain memory [${blueLookup.retired.id}] (${blueLookup.retired.retiredReason ?? "retired"}).`
        );
      }
      productOutcome = "held";
      businessGates.push(
        `Unresolved Handwritten Line (Line 05): "${config.handwrittenPrompt}" could not be mapped without active Company Brain memory`
      );
      quoteLines.push(
        buildAcmeLine(
          "05",
          "UNRESOLVED-HANDWRITTEN",
          `Handwritten request: "${config.handwrittenPrompt}"`,
          30,
          7.8,
          11.9,
          overrides["05"],
          {
            status: "held",
            confidence: 0.42,
            notes: [
              `Held for rep SKU verification: "${config.handwrittenPrompt}" (no active Brain shorthand rule)`,
            ],
          }
        )
      );
      productDetails.push(
        `Held Line 05 ("${config.handwrittenPrompt}") for manual SKU confirmation (confidence 0.42).`
      );
    }
  }

  // Exception 2: Competitor SKU cross-reference
  if (config.exceptions.competitorSku) {
    const skuLookup = tracker.lookup(
      MEMORY_IDS.ACME_PRESERVE_SKU,
      "acme_preserve_sku"
    );
    const preserveRequested = skuLookup.active !== undefined;
    if (skuLookup.active) {
      tracker.recordRead(
        skuLookup.active,
        "Product Agent",
        `Preserved customer competitor SKU ${config.competitorRequestedSku} in P21 customer-part-ref`
      );
      productUsed.push(skuLookup.active.id);
      if (productOutcome === "pass") productOutcome = "adjusted";
      productDetails.push(
        `Cross-referenced competitor SKU "${config.competitorRequestedSku}" -> NSK-6203DDU while preserving requested SKU in P21 customer-part-ref [${skuLookup.active.id}].`
      );
    } else {
      if (skuLookup.retired) {
        tracker.recordSkip(
          skuLookup.retired,
          "Product Agent",
          "Retired SKU-preservation preference skipped; standard cross-reference applied"
        );
        productSkipped.push(skuLookup.retired.id);
        productDetails.push(
          `Skipped retired Brain memory [${skuLookup.retired.id}]; cross-referenced "${config.competitorRequestedSku}" -> NSK-6203DDU without customer-part-ref echo.`
        );
      } else {
        productDetails.push(
          `Cross-referenced competitor SKU "${config.competitorRequestedSku}" -> NSK-6203DDU.`
        );
      }
    }
    quoteLines.push(
      buildAcmeLine(
        "06",
        "NSK-6203DDU",
        "Sealed Deep Groove Bearing — Competitor Cross-Ref",
        48,
        8.1,
        12.4,
        overrides["06"],
        {
          confidence: 0.97,
          ...(preserveRequested
            ? { customerRequestedSku: config.competitorRequestedSku }
            : {}),
          notes: [
            preserveRequested
              ? `Cross-referenced from ${config.competitorRequestedSku}; requested SKU preserved on quote`
              : `Cross-referenced from ${config.competitorRequestedSku} (customer-ref preservation inactive)`,
          ],
        }
      )
    );
  }

  // Exception 3: Non-stock 15:1 56C sealed gearbox (sourcing ranked in Stock & Logistics Agent)
  if (config.exceptions.nonStockGearbox) {
    quoteLines.push(
      buildAcmeLine(
        "07",
        "BG-724-15-B5-G",
        "15:1 56C Sealed Right-Angle Worm Gearbox (Non-Stock)",
        2,
        640.0,
        925.0,
        overrides["07"],
        {
          confidence: 0.96,
          notes: ["Non-stock specialty gearbox routed to supplier ranking"],
        }
      )
    );
    productDetails.push("Parsed Line 07 non-stock 15:1 56C sealed gearbox spec -> OEM catalog match BG-724-15-B5-G.");
  }

  // Exception 7: Bulk +193 bid list lines processed in parallel
  if (config.exceptions.bulk200Lines) {
    const bulkCount = 193;
    const avgCost = 136.0;
    const avgPrice = 200.0;
    quoteLines.push({
      lineNumber: "08-200",
      sku: "MRO-BID-BATCH-193",
      description: "193 Standard MRO Bid-List Lines (Parallel Catalog Resolution)",
      qty: bulkCount,
      lineCount: bulkCount,
      unitCostUsd: avgCost,
      unitPriceUsd: avgPrice,
      extendedCostUsd: round2(bulkCount * avgCost),
      extendedRevenueUsd: round2(bulkCount * avgPrice),
      grossMarginPct: computeMarginPct(bulkCount * avgPrice, bulkCount * avgCost),
      status: "resolved",
      confidence: 0.98,
      notes: ["193 standard MRO bid lines resolved in parallel against P21 catalog"],
    });
    productDetails.push(
      `Processed +${bulkCount} bid-list lines in parallel (total quote scope: ${quoteLines.reduce((acc, l) => acc + l.lineCount, 0)} lines).`
    );
  }

  steps.push({
    order: 2,
    agent: "Product Agent",
    outcome: productOutcome,
    summary:
      productOutcome === "held"
        ? "Resolved catalog lines, but held handwritten shorthand line lacking active Brain memory."
        : `Resolved ${quoteLines.reduce((acc, l) => acc + l.lineCount, 0)} RFQ lines (including handwritten, cross-ref, and non-stock specs).`,
    details: productDetails,
    memoryIdsUsed: productUsed,
    memoryIdsSkipped: productSkipped,
  });

  // --- Step 3: Pricing Agent ---
  const pricingDetails: string[] = [];
  let pricingOutcome: StepOutcome = "pass";
  let marginBreachLine: QuoteLine | undefined;
  let suggestedRepriceDeltaUsd = 0;

  for (const line of quoteLines) {
    if (line.grossMarginPct < config.marginFloorPct) {
      marginBreachLine = line;
      const targetUnitPrice = round2(
        line.unitCostUsd / (1 - config.marginFloorPct / 100)
      );
      const lineDelta = round2((targetUnitPrice - line.unitPriceUsd) * line.qty);
      suggestedRepriceDeltaUsd = round2(suggestedRepriceDeltaUsd + Math.max(0, lineDelta));

      if (!config.marginOverrideApproved) {
        line.status = "held";
        line.notes.push(
          `Margin Below Floor: ${line.grossMarginPct.toFixed(2)}% < ${config.marginFloorPct.toFixed(1)}% floor (reprice to ${formatUsd(targetUnitPrice)} to restore floor)`
        );
        pricingOutcome = "held";
        businessGates.push(
          `Margin Below Floor: Line ${line.lineNumber} (${line.sku}) GP ${line.grossMarginPct.toFixed(2)}% < ${config.marginFloorPct.toFixed(1)}% floor`
        );
        pricingDetails.push(
          `Caught margin floor breach on Line ${line.lineNumber} (${line.sku}): supplier cost ${formatUsd(line.unitCostUsd)}, quote ${formatUsd(line.unitPriceUsd)} -> GP ${line.grossMarginPct.toFixed(2)}% < ${config.marginFloorPct.toFixed(1)}% floor.`
        );
      } else {
        line.notes.push(
          `Below-floor margin (${line.grossMarginPct.toFixed(2)}%) cleared by explicit margin override`
        );
        pricingOutcome = "adjusted";
        pricingDetails.push(
          `Line ${line.lineNumber} (${line.sku}) GP ${line.grossMarginPct.toFixed(2)}% < ${config.marginFloorPct.toFixed(1)}% floor — override approved.`
        );
      }
    }
  }

  const prelimTotals = computeTotals(quoteLines, 0);
  pricingDetails.push(
    `Aggregate quote: ${formatUsd(prelimTotals.revenueUsd)} revenue, ${formatUsd(prelimTotals.costUsd)} cost, ${prelimTotals.grossMarginPct.toFixed(2)}% blended GP (floor: ${config.marginFloorPct.toFixed(1)}%).`
  );

  steps.push({
    order: 3,
    agent: "Pricing Agent",
    outcome: pricingOutcome,
    summary:
      pricingOutcome === "held" && marginBreachLine
        ? `Flagged Margin Below Floor on Line ${marginBreachLine.lineNumber} (${marginBreachLine.sku}): ${marginBreachLine.grossMarginPct.toFixed(2)}% < ${config.marginFloorPct.toFixed(1)}% floor.`
        : `All ${prelimTotals.totalLines} lines clear ${config.marginFloorPct.toFixed(1)}% margin floor (${prelimTotals.grossMarginPct.toFixed(2)}% blended GP).`,
    details: pricingDetails,
    memoryIdsUsed: [],
    memoryIdsSkipped: [],
  });

  // --- Step 4: Stock & Logistics Agent ---
  const stockDetails: string[] = [];
  const stockUsed: string[] = [];
  const stockSkipped: string[] = [];
  let stockOutcome: StepOutcome = "pass";

  // Non-stock gearbox supplier ranking
  const gearboxLine = quoteLines.find((l) => l.lineNumber === "07");
  if (gearboxLine) {
    const gearboxLookup = tracker.lookup(
      MEMORY_IDS.ACME_GEARBOX_OEM,
      "acme_gearbox_oem"
    );
    if (gearboxLookup.active) {
      tracker.recordRead(
        gearboxLookup.active,
        "Stock & Logistics Agent",
        "Ranked non-stock 15:1 56C gearbox: outright > exchange, OEM first (Boston Gear)"
      );
      stockUsed.push(gearboxLookup.active.id);
      stockOutcome = "adjusted";
      gearboxLine.sourcingRank = "1. Boston Gear OEM Outright (3d) > 2. Grove Gear OEM Outright (4d) > 3. Aftermarket Exchange (excluded)";
      gearboxLine.notes.push(
        `Non-stock vendor filter applied: outright > exchange, OEM first [${gearboxLookup.active.id}]`
      );
      stockDetails.push(
        `Non-stock gearbox (Line 07): ranked outright > exchange, OEM first -> Boston Gear OEM outright (3 business days) via [${gearboxLookup.active.id}].`
      );
    } else {
      if (gearboxLookup.retired) {
        tracker.recordSkip(
          gearboxLookup.retired,
          "Stock & Logistics Agent",
          "Retired OEM gearbox preference skipped; default lowest-cost vendor rank used"
        );
        stockSkipped.push(gearboxLookup.retired.id);
      }
      gearboxLine.sourcingRank = "1. Aftermarket Exchange Core (lowest cost) > 2. Boston Gear OEM Outright";
      gearboxLine.notes.push("Non-stock vendor rank fell back to default lowest-cost exchange core");
      stockDetails.push(
        "Non-stock gearbox (Line 07): OEM preference retired/inactive; defaulted to lowest-cost exchange core."
      );
    }
  }

  // Friday dock closed + liftgate memory check
  let deliveryWindow = `${config.requestedDeliveryDay} 10:00 AM — Riverside Yard`;
  let liftgateRequired = false;
  let liftgateFeeUsd = 0;

  if (config.exceptions.closedFridays && config.requestedDeliveryDay === "Friday") {
    const fridayLookup = tracker.lookup(
      MEMORY_IDS.ACME_FRIDAY_DOCK,
      "acme_friday_dock"
    );
    if (fridayLookup.active) {
      tracker.recordRead(
        fridayLookup.active,
        "Stock & Logistics Agent",
        "Moved Friday delivery to Monday AM and added $95 liftgate for Riverside yard"
      );
      stockUsed.push(fridayLookup.active.id);
      stockOutcome = "adjusted";
      deliveryWindow = "Monday 08:00 AM (shifted from Friday — Riverside dock closed Fridays)";
      liftgateRequired = true;
      liftgateFeeUsd = 95;
      stockDetails.push(
        `Applied active Company Brain memory [${fridayLookup.active.id}]: shifted Riverside yard delivery from Friday -> Monday 08:00 AM and added $95.00 liftgate service.`
      );
    } else {
      if (fridayLookup.retired) {
        tracker.recordSkip(
          fridayLookup.retired,
          "Stock & Logistics Agent",
          "Retired Friday-dock memory skipped — delivery left on Friday without liftgate"
        );
        stockSkipped.push(fridayLookup.retired.id);
        stockDetails.push(
          `Skipped retired Brain memory [${fridayLookup.retired.id}] (${fridayLookup.retired.retiredReason ?? "retired"}): delivery stays scheduled for Friday without liftgate.`
        );
      } else {
        stockDetails.push(
          "No active Friday-dock memory found: delivery remains scheduled for Friday without liftgate."
        );
      }
    }
  } else {
    stockDetails.push(`Standard Branch 02 delivery window confirmed: ${deliveryWindow}.`);
  }

  const deliverySchedule: DeliveryScheduleSummary = {
    deliveryWindow,
    liftgateRequired,
    liftgateFeeUsd,
    fulfillmentBranch: "Branch 02 (Midwest MRO Hub)",
  };

  steps.push({
    order: 4,
    agent: "Stock & Logistics Agent",
    outcome: stockOutcome,
    summary: liftgateRequired
      ? "Shifted Friday delivery to Monday AM + added $95 liftgate for Riverside yard; ranked non-stock gearbox OEM outright."
      : `Confirmed Branch 02 fulfillment (${deliveryWindow}, liftgate: not required).`,
    details: stockDetails,
    memoryIdsUsed: stockUsed,
    memoryIdsSkipped: stockSkipped,
  });

  // --- Step 5: Skeptic Agent ---
  const skepticFindings: string[] = [];
  const skepticMemories: string[] = [];
  if (pricingOutcome === "held" && marginBreachLine) {
    skepticFindings.push(
      `Line ${marginBreachLine.lineNumber} (${marginBreachLine.sku}) violates ${config.marginFloorPct.toFixed(1)}% margin floor (${marginBreachLine.grossMarginPct.toFixed(2)}% GP after +${config.supplierCostDriftPct}% supplier cost drift) — repricing recovers ${formatUsd(suggestedRepriceDeltaUsd)}.`
    );
  }
  if (parentAccountUnverified) {
    skepticFindings.push(
      `Unverified billing authority ("${config.parentAccountClaimText}") creates A/R dispute exposure — block ERP order creation until a named human confirms Acme Holdings authorization.`
    );
  }
  if (productOutcome === "held") {
    skepticFindings.push(
      `Handwritten Line 05 ("${config.handwrittenPrompt}") has low confidence (0.42) without an active shorthand memory — hold for rep verification.`
    );
  }

  const skepticChallenged = skepticFindings.length > 0;
  const skepticVerdict: SkepticVerdict = skepticChallenged
    ? {
        challenged: true,
        severity: "hold",
        challengeSummary: `Skeptic challenged ERP commit across ${skepticFindings.length} open risk${skepticFindings.length === 1 ? "" : "s"} before P21 write-back.`,
        planRevision: [
          pricingOutcome === "held"
            ? `Reprice Line 02 (GATES-A48) by +${formatUsd(suggestedRepriceDeltaUsd)} to restore ${config.marginFloorPct.toFixed(1)}% floor`
            : null,
          parentAccountUnverified
            ? "Obtain named human confirmation before billing Acme Holdings"
            : null,
          productOutcome === "held"
            ? "Confirm handwritten Line 05 SKU with customer"
            : null,
        ]
          .filter((item): item is string => item !== null)
          .join("; "),
        marginSavedUsd: round2(suggestedRepriceDeltaUsd),
        findings: skepticFindings,
        memoryIdsCited: skepticMemories,
      }
    : {
        challenged: false,
        severity: "none",
        challengeSummary:
          "Skeptic verified quote pricing, credit authority, and delivery constraints — no unresolved anomalies.",
        planRevision: "No revision required; proceed to Control Gateway.",
        marginSavedUsd: 0,
        findings: [],
        memoryIdsCited: skepticMemories,
      };

  steps.push({
    order: 5,
    agent: "Skeptic Agent",
    outcome: skepticChallenged ? "challenged" : "pass",
    summary: skepticVerdict.challengeSummary,
    details: skepticChallenged
      ? [...skepticFindings, `Proposed revision: ${skepticVerdict.planRevision}.`]
      : ["All line margins, SKU mappings, and account authorization checks passed adversarial review."],
    memoryIdsUsed: skepticMemories,
    memoryIdsSkipped: [],
  });

  // --- Step 6: Control Gateway ---
  const totals = computeTotals(quoteLines, liftgateFeeUsd);
  const gateway = evaluateControlGateway({
    scenario,
    controlPolicy,
    businessGates,
    safetyHardBlocks: [],
    quoteLines,
    totals,
    deliverySchedule,
    skepticVerdict,
    extraPayloadFields: {
      billingAccount: parentClaimActive
        ? confirmedBy.length > 0
          ? `ACME-HOLDINGS-0001 (confirmed by ${confirmedBy})`
          : "HOLD: Unverified Parent Account Claim"
        : scenario.accountId,
    },
  });
  steps.push(gateway.step);

  return {
    scenario,
    steps,
    quoteLines,
    totals,
    skepticVerdict,
    controlDecision: gateway.controlDecision,
    erpDispatch: gateway.erpDispatch,
    memoryReads: tracker.toReads(),
    skippedRetiredMemories: tracker.toSkipped(),
    brainAuditLog: getBrainAuditLog(memories),
  };
}

// ---------------------------------------------------------------------------
// 9. Scenario 2: Northfield Roofing $42,300 Retention / Switch-Back Room
// ---------------------------------------------------------------------------

interface NorthfieldBaseSku {
  lineNumber: string;
  sku: string;
  description: string;
  qty: number;
  unitCostUsd: number;
  listUnitPriceUsd: number;
}

const NORTHFIELD_BASE_LINES: readonly NorthfieldBaseSku[] = [
  {
    lineNumber: "01",
    sku: "GAF-TPO-60MIL-10X100",
    description: "EverGuard 60-Mil TPO Commercial Membrane Roll (10x100 ft)",
    qty: 45,
    unitCostUsd: 390,
    listUnitPriceUsd: 560, // $25,200.00
  },
  {
    lineNumber: "02",
    sku: "ISO-POLY-2.5IN-4X8",
    description: 'Polyiso Roof Insulation Board 2.5" 4x8',
    qty: 220,
    unitCostUsd: 34,
    listUnitPriceUsd: 50, // $11,000.00
  },
  {
    lineNumber: "03",
    sku: "OMG-HD-FASTENER-3IN",
    description: "Heavy-Duty Roofing Fasteners & Stress Plates (Box/500)",
    qty: 40,
    unitCostUsd: 98,
    listUnitPriceUsd: 152.5, // $6,100.00
  },
]; // Exact list total: $42,300.00 | cost: $28,950.00 | list GP: 31.56%

function buildNorthfieldLines(discountPct: number, note: string): QuoteLine[] {
  const factor = 1 - clamp(discountPct, 0, 50) / 100;
  return NORTHFIELD_BASE_LINES.map((item) => {
    const unitPriceUsd = round2(item.listUnitPriceUsd * factor);
    const extendedCostUsd = round2(item.qty * item.unitCostUsd);
    const extendedRevenueUsd = round2(item.qty * unitPriceUsd);
    return {
      lineNumber: item.lineNumber,
      sku: item.sku,
      description: item.description,
      qty: item.qty,
      lineCount: 1,
      unitCostUsd: item.unitCostUsd,
      unitPriceUsd,
      extendedCostUsd,
      extendedRevenueUsd,
      grossMarginPct: computeMarginPct(extendedRevenueUsd, extendedCostUsd),
      status: "resolved",
      confidence: 0.99,
      notes: [note],
    };
  });
}

function evaluateNorthfieldRoom(
  scenario: RoomScenarioDefinition,
  config: NorthfieldRoomConfig,
  memories: readonly BrainMemory[],
  controlPolicy: ControlPolicy
): RoomEvaluation {
  const tracker = new MemoryTracker(memories);
  const steps: RoomStep[] = [];
  const businessGates: string[] = [];

  const proposedDiscountPct = clamp(config.proposedDiscountPct, 0, 50);
  const listRevenueUsd = 42300;
  const totalCostUsd = 28950;
  const proposedDiscountUsd = round2(listRevenueUsd * (proposedDiscountPct / 100));
  const proposedRevenueUsd = round2(listRevenueUsd - proposedDiscountUsd);
  const proposedGpPct = computeMarginPct(proposedRevenueUsd, totalCostUsd);
  const listGpPct = computeMarginPct(listRevenueUsd, totalCostUsd);

  // --- Step 1: Account Agent ---
  const accountUsed: string[] = [];
  const accountDetails: string[] = [
    `Loaded ${scenario.accountName} (${scenario.accountId}) $42,300.00 commercial switch-back opportunity from Salesforce + SAP.`,
    `Account standing: strong credit ($250,000 limit), dormant 2 quarters following prior distributor switch.`,
  ];
  for (const customMem of tracker.getCustomActiveMemories("northfield-room")) {
    tracker.recordRead(customMem, "Account Agent", "Custom Company Brain lesson surfaced in Room");
    accountUsed.push(customMem.id);
    accountDetails.push(`Applied custom Brain memory [${customMem.id}]: ${customMem.lesson}`);
  }
  if (!config.mariaApproved) {
    businessGates.push(
      "Human Approval Required: Maria Alvarez must approve Northfield Roofing switch-back offer before SAP write-back"
    );
    accountDetails.push("Offer staged for Maria Alvarez final sign-off prior to SAP order commit.");
  } else {
    accountDetails.push("Maria Alvarez sign-off recorded for switch-back offer.");
  }

  steps.push({
    order: 1,
    agent: "Account Agent",
    outcome: config.mariaApproved ? "pass" : "adjusted",
    summary: config.mariaApproved
      ? "Northfield Roofing $42,300 switch-back standing verified; Maria Alvarez sign-off recorded."
      : "Northfield Roofing $42,300 switch-back standing verified; awaiting Maria Alvarez sign-off.",
    details: accountDetails,
    memoryIdsUsed: accountUsed,
    memoryIdsSkipped: [],
  });

  // --- Step 2: Product Agent ---
  steps.push({
    order: 2,
    agent: "Product Agent",
    outcome: "pass",
    summary: "Validated all 3 commercial roofing system SKUs (TPO membrane, polyiso insulation, OMG fasteners) totaling $42,300.00 list.",
    details: [
      "Line 01: 45 rolls GAF EverGuard 60-Mil TPO Membrane ($25,200.00 list).",
      "Line 02: 220 boards 2.5\" Polyiso Insulation ($11,000.00 list).",
      "Line 03: 40 boxes OMG Heavy-Duty Fasteners & Stress Plates ($6,100.00 list).",
    ],
    memoryIdsUsed: [],
    memoryIdsSkipped: [],
  });

  // --- Step 3: Pricing Agent ---
  const initialBelowFloor = proposedGpPct < config.marginFloorPct;
  const pricingDetails: string[] = [
    `List total: ${formatUsd(listRevenueUsd)} revenue, ${formatUsd(totalCostUsd)} cost, ${listGpPct.toFixed(2)}% GP.`,
    `Initial rep plan proposes ${proposedDiscountPct.toFixed(1)}% switch-back discount (-${formatUsd(proposedDiscountUsd)}) -> ${formatUsd(proposedRevenueUsd)} net, ${proposedGpPct.toFixed(2)}% GP.`,
    initialBelowFloor
      ? `Proposed discount breaches ${config.marginFloorPct.toFixed(1)}% margin floor (${proposedGpPct.toFixed(2)}% < ${config.marginFloorPct.toFixed(1)}%).`
      : `Proposed discount clears generic ${config.marginFloorPct.toFixed(1)}% floor, but sacrifices ${formatUsd(proposedDiscountUsd)} in gross profit.`,
  ];

  steps.push({
    order: 3,
    agent: "Pricing Agent",
    outcome: initialBelowFloor ? "held" : "pass",
    summary:
      proposedDiscountPct > 0
        ? `Initial ${proposedDiscountPct.toFixed(1)}% discount cuts revenue to ${formatUsd(proposedRevenueUsd)} (${proposedGpPct.toFixed(2)}% GP, -${formatUsd(proposedDiscountUsd)} margin).`
        : `Full list pricing (${formatUsd(listRevenueUsd)}, ${listGpPct.toFixed(2)}% GP) proposed with 0% discount.`,
    details: pricingDetails,
    memoryIdsUsed: [],
    memoryIdsSkipped: [],
  });

  // --- Step 4: Stock & Logistics Agent ---
  const stockDetails: string[] = config.branch14NextDayAvailable
    ? [
        "Branch 14 (Regional Roofing Hub) confirms 100% on-hand stock for all 3 SKUs.",
        "Flatbed crane-offload slot open for guaranteed next-day 07:00 AM job-site delivery.",
      ]
    : [
        "Branch 14 next-day flatbed slot is currently UNAVAILABLE; next standard transfer slot is 3 business days out.",
      ];

  const deliverySchedule: DeliveryScheduleSummary = {
    deliveryWindow: config.branch14NextDayAvailable
      ? "Next-Day 07:00 AM Flatbed Delivery (Branch 14 SLA Guarantee)"
      : "3-Day Standard Transfer (Branch 14 next-day slot unavailable)",
    liftgateRequired: false,
    liftgateFeeUsd: 0,
    fulfillmentBranch: "Branch 14 (Commercial Roofing Hub)",
  };

  steps.push({
    order: 4,
    agent: "Stock & Logistics Agent",
    outcome: config.branch14NextDayAvailable ? "pass" : "held",
    summary: config.branch14NextDayAvailable
      ? "Branch 14 confirms full stock and next-day flatbed delivery availability."
      : "Branch 14 next-day delivery slot unavailable — logistics SLA fallback needed.",
    details: stockDetails,
    memoryIdsUsed: [],
    memoryIdsSkipped: [],
  });

  // --- Step 5: Skeptic Agent ---
  const churnLookup = tracker.lookup(
    MEMORY_IDS.NORTHFIELD_CHURN_CAUSE,
    "northfield_churn_cause"
  );
  const skepticUsed: string[] = [];
  const skepticSkipped: string[] = [];
  let appliedDiscountPct = proposedDiscountPct;
  let quoteLines: QuoteLine[];
  let skepticVerdict: SkepticVerdict;

  if (churnLookup.active && proposedDiscountPct > 0) {
    tracker.recordRead(
      churnLookup.active,
      "Skeptic Agent",
      `Challenged ${proposedDiscountPct}% price discount using order-history memory (Northfield left over late deliveries, not price)`
    );
    skepticUsed.push(churnLookup.active.id);

    if (config.branch14NextDayAvailable) {
      appliedDiscountPct = 0;
      const savedUsd = proposedDiscountUsd;
      quoteLines = buildNorthfieldLines(
        0,
        `List price preserved by Skeptic [${churnLookup.active.id}]; pivoted to Branch 14 next-day delivery SLA`
      );
      skepticVerdict = {
        challenged: true,
        severity: "advisory",
        challengeSummary: `Skeptic challenged the ${proposedDiscountPct.toFixed(1)}% price cut: Company Brain order history shows Northfield previously left over late deliveries, not price.`,
        planRevision: `Hold full list pricing (0% discount, ${listGpPct.toFixed(2)}% GP), save ${formatUsd(savedUsd)} in margin, and pivot the win-back offer to guaranteed next-day delivery from Branch 14 before Maria approves.`,
        marginSavedUsd: savedUsd,
        findings: [
          `Order-history memory [${churnLookup.active.id}]: churn root cause was late deliveries, not unit pricing.`,
          `Eliminated unnecessary ${proposedDiscountPct.toFixed(1)}% discount (-${formatUsd(savedUsd)}) by offering Branch 14 next-day flatbed SLA.`,
        ],
        memoryIdsCited: [churnLookup.active.id],
      };
    } else {
      // Branch 14 next-day is unavailable: Skeptic still challenges blanket price cut and caps concession to a 3% freight credit
      const cappedDiscountPct = Math.min(proposedDiscountPct, 3);
      appliedDiscountPct = cappedDiscountPct;
      const cappedDiscountUsd = round2(listRevenueUsd * (cappedDiscountPct / 100));
      const savedUsd = round2(proposedDiscountUsd - cappedDiscountUsd);
      quoteLines = buildNorthfieldLines(
        cappedDiscountPct,
        `Skeptic capped blanket discount at ${cappedDiscountPct}% pending Branch 14 expedite`
      );
      businessGates.push(
        "Branch 14 Next-Day Delivery Unavailable: confirm expedite carrier before sending Northfield offer"
      );
      skepticVerdict = {
        challenged: true,
        severity: "hold",
        challengeSummary: `Skeptic challenged the ${proposedDiscountPct.toFixed(1)}% price cut using order-history memory, and flagged that Branch 14 next-day delivery is unavailable.`,
        planRevision: `Cap freight concession at ${cappedDiscountPct.toFixed(1)}% (preserving ${formatUsd(savedUsd)} margin) and arrange expedited Branch 14 carrier before Maria approves.`,
        marginSavedUsd: savedUsd,
        findings: [
          `Order-history memory [${churnLookup.active.id}]: Northfield left over late deliveries, not price.`,
          "Branch 14 next-day delivery slot unavailable — hold offer until expedited delivery SLA is secured.",
        ],
        memoryIdsCited: [churnLookup.active.id],
      };
    }
  } else {
    if (churnLookup.retired) {
      tracker.recordSkip(
        churnLookup.retired,
        "Skeptic Agent",
        "Retired order-history memory skipped — Skeptic did not challenge discount on delivery-history grounds"
      );
      skepticSkipped.push(churnLookup.retired.id);
    }

    quoteLines = buildNorthfieldLines(
      appliedDiscountPct,
      appliedDiscountPct > 0
        ? `Applied ${appliedDiscountPct.toFixed(1)}% switch-back discount (order-history memory inactive)`
        : "Full list pricing (0% discount)"
    );

    if (initialBelowFloor) {
      for (const line of quoteLines) {
        line.status = "held";
      }
      const floorRevenueNeeded = round2(
        totalCostUsd / (1 - config.marginFloorPct / 100)
      );
      const neededRecoveryUsd = round2(
        Math.max(0, floorRevenueNeeded - proposedRevenueUsd)
      );
      businessGates.push(
        `Margin Below Floor: ${proposedDiscountPct.toFixed(1)}% discount drops GP to ${proposedGpPct.toFixed(2)}% (< ${config.marginFloorPct.toFixed(1)}% floor)`
      );
      skepticVerdict = {
        challenged: true,
        severity: "hold",
        challengeSummary: `Skeptic challenged ${proposedDiscountPct.toFixed(1)}% discount on margin-floor grounds (${proposedGpPct.toFixed(2)}% < ${config.marginFloorPct.toFixed(1)}% floor).`,
        planRevision: `Reduce discount to restore at least ${config.marginFloorPct.toFixed(1)}% gross margin (+${formatUsd(neededRecoveryUsd)}).`,
        marginSavedUsd: neededRecoveryUsd,
        findings: [
          `Order-history memory is ${churnLookup.retired ? "retired (skipped)" : "inactive"}, but ${proposedDiscountPct.toFixed(1)}% discount breaches the ${config.marginFloorPct.toFixed(1)}% floor.`,
        ],
        memoryIdsCited: [],
      };
    } else {
      skepticVerdict = {
        challenged: false,
        severity: "none",
        challengeSummary: churnLookup.retired
          ? `Skeptic dropped the price-cut challenge because order-history memory [${churnLookup.retired.id}] is retired; ${proposedDiscountPct.toFixed(1)}% discount proceeds (-${formatUsd(proposedDiscountUsd)} margin erosion).`
          : proposedDiscountPct === 0
            ? "No discount proposed; full list margin preserved."
            : `No active order-history contradiction found; ${proposedDiscountPct.toFixed(1)}% discount clears ${config.marginFloorPct.toFixed(1)}% floor.`,
        planRevision:
          proposedDiscountPct > 0
            ? `Proceeding with unchallenged ${proposedDiscountPct.toFixed(1)}% discount (${proposedGpPct.toFixed(2)}% GP; ${formatUsd(proposedDiscountUsd)} margin eroded).`
            : "Proceeding at list price with Branch 14 delivery.",
        marginSavedUsd: 0,
        findings: [],
        memoryIdsCited: [],
      };
    }
  }

  steps.push({
    order: 5,
    agent: "Skeptic Agent",
    outcome: skepticVerdict.challenged ? "challenged" : "pass",
    summary: skepticVerdict.challengeSummary,
    details: [
      ...skepticVerdict.findings,
      `Plan revision: ${skepticVerdict.planRevision}`,
      ...(skepticSkipped.length > 0
        ? [`Skipped retired Brain memory [${skepticSkipped.join(", ")}].`]
        : []),
    ],
    memoryIdsUsed: skepticUsed,
    memoryIdsSkipped: skepticSkipped,
  });

  // --- Step 6: Control Gateway ---
  const totals = computeTotals(quoteLines, 0);
  const gateway = evaluateControlGateway({
    scenario,
    controlPolicy,
    businessGates,
    safetyHardBlocks: [],
    quoteLines,
    totals,
    deliverySchedule,
    skepticVerdict,
    extraPayloadFields: {
      proposedDiscountPct,
      appliedDiscountPct,
      marginSavedBySkepticUsd: skepticVerdict.marginSavedUsd,
      branch14NextDayAvailable: config.branch14NextDayAvailable,
      mariaApproved: config.mariaApproved,
    },
  });
  steps.push(gateway.step);

  return {
    scenario,
    steps,
    quoteLines,
    totals,
    skepticVerdict,
    controlDecision: gateway.controlDecision,
    erpDispatch: gateway.erpDispatch,
    memoryReads: tracker.toReads(),
    skippedRetiredMemories: tracker.toSkipped(),
    brainAuditLog: getBrainAuditLog(memories),
  };
}

// ---------------------------------------------------------------------------
// 10. Scenario 3: United Rentals Field Service Parts & Safety Cross-Reference
// ---------------------------------------------------------------------------

function evaluateUnitedField(
  scenario: RoomScenarioDefinition,
  config: UnitedFieldConfig,
  memories: readonly BrainMemory[],
  controlPolicy: ControlPolicy
): RoomEvaluation {
  const tracker = new MemoryTracker(memories);
  const steps: RoomStep[] = [];
  const businessGates: string[] = [];
  const safetyHardBlocks: string[] = [];

  const voltageMismatch = config.candidateVoltage !== config.requiredVoltage;
  const threadMismatch = config.candidateThread !== config.requiredThread;
  const hasSafetyMismatch = voltageMismatch || threadMismatch;
  const threshold = clamp(config.confidenceThreshold, 0.5, 0.99);
  const matchConfidence = round2(clamp(config.matchConfidence, 0, 1));
  const belowConfidenceGate = matchConfidence < threshold;

  // --- Step 1: Account Agent ---
  const accountUsed: string[] = [];
  const accountDetails: string[] = [
    `Verified fleet asset ${config.unitModel} (Unit #${config.unitSerial}) assigned to ${scenario.accountName}.`,
    `Field technician session authenticated in ${config.offlineMode ? "offline-first truck mode" : "connected branch mode"}.`,
  ];
  for (const customMem of tracker.getCustomActiveMemories("united-field")) {
    tracker.recordRead(customMem, "Account Agent", "Custom Company Brain lesson surfaced in Room");
    accountUsed.push(customMem.id);
    accountDetails.push(`Applied custom Brain memory [${customMem.id}]: ${customMem.lesson}`);
  }

  steps.push({
    order: 1,
    agent: "Account Agent",
    outcome: "pass",
    summary: `Authenticated ${config.unitModel} (#${config.unitSerial}) service work order for Branch 412.`,
    details: accountDetails,
    memoryIdsUsed: accountUsed,
    memoryIdsSkipped: [],
  });

  // --- Step 2: Product Agent ---
  const productUsed: string[] = [];
  const productSkipped: string[] = [];
  const productDetails: string[] = [];
  const jlgLookup = tracker.lookup(
    MEMORY_IDS.UNITED_JLG_12V_SPEC,
    "united_jlg_12v_spec"
  );
  if (jlgLookup.active) {
    tracker.recordRead(
      jlgLookup.active,
      "Product Agent",
      `Verified JLG 600S safety-critical hydraulic coil spec (${config.requiredVoltage} / ${config.requiredThread})`
    );
    productUsed.push(jlgLookup.active.id);
    productDetails.push(
      `Loaded JLG safety specification memory [${jlgLookup.active.id}]: required ${config.requiredVoltage}, ${config.requiredThread} port thread.`
    );
  } else if (jlgLookup.retired) {
    tracker.recordSkip(
      jlgLookup.retired,
      "Product Agent",
      "Retired safety bulletin note skipped; deterministic OEM schematic check still enforced"
    );
    productSkipped.push(jlgLookup.retired.id);
    productDetails.push(
      `Skipped retired Brain note [${jlgLookup.retired.id}]; deterministic OEM hardware spec invariant remains enforced.`
    );
  }

  const solenoidNotes: string[] = [];
  if (voltageMismatch) {
    const msg = `Safety-Critical Spec Mismatch (Voltage): candidate ${config.candidateVoltage} != required ${config.requiredVoltage} for ${config.unitModel}`;
    safetyHardBlocks.push(msg);
    solenoidNotes.push(msg);
    productDetails.push(`HARD BLOCK: ${msg}.`);
  }
  if (threadMismatch) {
    const msg = `Safety-Critical Spec Mismatch (Thread): candidate ${config.candidateThread} != required ${config.requiredThread} for ${config.unitModel}`;
    safetyHardBlocks.push(msg);
    solenoidNotes.push(msg);
    productDetails.push(`HARD BLOCK: ${msg}.`);
  }
  if (!hasSafetyMismatch) {
    solenoidNotes.push(
      `Safety spec verified: ${config.candidateVoltage} / ${config.candidateThread} matches OEM schematic`
    );
    productDetails.push(
      `Solenoid safety check passed: ${config.candidateVoltage} / ${config.candidateThread} matches ${config.unitModel} factory schematic.`
    );
  }

  const limitSwitchNotes: string[] = [];
  if (belowConfidenceGate) {
    const msg = `Low Part-Match Confidence: ${matchConfidence.toFixed(2)} < ${threshold.toFixed(2)} threshold on JLG-4360328-LIM limit switch`;
    businessGates.push(msg);
    limitSwitchNotes.push(msg);
    productDetails.push(`HELD: ${msg}.`);
  } else {
    limitSwitchNotes.push(
      `Part-match confidence ${matchConfidence.toFixed(2)} >= ${threshold.toFixed(2)} threshold`
    );
    productDetails.push(
      `Limit switch cross-reference passed confidence gate (${matchConfidence.toFixed(2)} >= ${threshold.toFixed(2)}).`
    );
  }

  const quoteLines: QuoteLine[] = [
    {
      lineNumber: "01",
      sku: voltageMismatch || threadMismatch ? "ALT-SOL-24V-XREF" : "JLG-7012941-SOL",
      description: `Hydraulic Boom Proportional Solenoid Coil (${config.candidateVoltage}, ${config.candidateThread})`,
      qty: 1,
      lineCount: 1,
      unitCostUsd: 118,
      unitPriceUsd: 185,
      extendedCostUsd: 118,
      extendedRevenueUsd: 185,
      grossMarginPct: computeMarginPct(185, 118),
      status: hasSafetyMismatch ? "blocked" : "resolved",
      confidence: hasSafetyMismatch ? 0.35 : matchConfidence,
      notes: solenoidNotes,
    },
    {
      lineNumber: "02",
      sku: "JLG-4360328-LIM",
      description: "Boom Extension Safety Limit Switch (IP67 Sealed)",
      qty: 1,
      lineCount: 1,
      unitCostUsd: 64,
      unitPriceUsd: 104,
      extendedCostUsd: 64,
      extendedRevenueUsd: 104,
      grossMarginPct: computeMarginPct(104, 64),
      status: belowConfidenceGate ? "held" : "resolved",
      confidence: matchConfidence,
      notes: limitSwitchNotes,
    },
  ];

  const productOutcome: StepOutcome = hasSafetyMismatch
    ? "blocked"
    : belowConfidenceGate
      ? "held"
      : "pass";

  steps.push({
    order: 2,
    agent: "Product Agent",
    outcome: productOutcome,
    summary: hasSafetyMismatch
      ? `HARD BLOCK: safety-critical spec mismatch on ${config.unitModel} hydraulic solenoid (${config.candidateVoltage}/${config.candidateThread} vs required ${config.requiredVoltage}/${config.requiredThread}).`
      : belowConfidenceGate
        ? `Held limit switch cross-reference: confidence ${matchConfidence.toFixed(2)} below ${threshold.toFixed(2)} gate.`
        : `Verified OEM safety specs (${config.candidateVoltage}/${config.candidateThread}) and confidence ${matchConfidence.toFixed(2)} >= ${threshold.toFixed(2)}.`,
    details: productDetails,
    memoryIdsUsed: productUsed,
    memoryIdsSkipped: productSkipped,
  });

  // --- Step 3: Pricing Agent ---
  const totals = computeTotals(quoteLines, 0);
  steps.push({
    order: 3,
    agent: "Pricing Agent",
    outcome: "pass",
    summary: `Internal fleet work-order parts valuation: ${formatUsd(totals.revenueUsd)} (${totals.grossMarginPct.toFixed(2)}% service GP).`,
    details: [
      `Line 01 Solenoid: cost $118.00 / internal work-order charge $185.00.`,
      `Line 02 Limit Switch: cost $64.00 / internal work-order charge $104.00.`,
      `Total parts charge: ${formatUsd(totals.revenueUsd)} (cost ${formatUsd(totals.costUsd)}).`,
    ],
    memoryIdsUsed: [],
    memoryIdsSkipped: [],
  });

  // --- Step 4: Stock & Logistics Agent ---
  const stockUsed: string[] = [];
  const stockSkipped: string[] = [];
  const stockDetails: string[] = [];
  const truckLookup = tracker.lookup(
    MEMORY_IDS.UNITED_TRUCK_OFFLINE,
    "united_truck_offline"
  );

  let fulfillmentBranch = "Branch 412 Parts Counter (Transfer)";
  let deliveryWindow = "Same-Day Branch 412 Counter Pickup";

  if (config.offlineMode && config.truckStockAvailable && truckLookup.active) {
    tracker.recordRead(
      truckLookup.active,
      "Stock & Logistics Agent",
      "Allocated onboard service truck bin stock offline-first before RentalMan branch transfer"
    );
    stockUsed.push(truckLookup.active.id);
    fulfillmentBranch = "Service Truck #T-412-09 (Onboard Bin — Offline Manifest)";
    deliveryWindow = "Immediate On-Site Install (Offline-First Truck Stock; ERP Sync Queued)";
    stockDetails.push(
      `Applied active Brain SOP [${truckLookup.active.id}]: allocated parts from Service Truck #T-412-09 onboard bin (offline-first).`
    );
  } else {
    if (truckLookup.retired) {
      tracker.recordSkip(
        truckLookup.retired,
        "Stock & Logistics Agent",
        "Retired offline truck-stock SOP skipped; routed to Branch 412 counter transfer"
      );
      stockSkipped.push(truckLookup.retired.id);
    }
    if (!config.truckStockAvailable) {
      stockDetails.push(
        "Onboard truck bin out of stock — queued Branch 412 warehouse transfer order."
      );
    } else {
      stockDetails.push(
        "Standard Branch 412 warehouse allocation selected for RentalMan work order."
      );
    }
  }

  const deliverySchedule: DeliveryScheduleSummary = {
    deliveryWindow,
    liftgateRequired: false,
    liftgateFeeUsd: 0,
    fulfillmentBranch,
    offlineTruckStock: config.offlineMode && config.truckStockAvailable && truckLookup.active !== undefined,
  };

  steps.push({
    order: 4,
    agent: "Stock & Logistics Agent",
    outcome: config.truckStockAvailable ? "pass" : "adjusted",
    summary: deliverySchedule.offlineTruckStock
      ? "Confirmed offline-first onboard truck bin availability (Service Truck #T-412-09)."
      : "Routed parts allocation to Branch 412 warehouse counter transfer.",
    details: stockDetails,
    memoryIdsUsed: stockUsed,
    memoryIdsSkipped: stockSkipped,
  });

  // --- Step 5: Skeptic Agent ---
  const skepticFindings: string[] = [];
  const skepticMemories: string[] = [];
  if (hasSafetyMismatch) {
    if (jlgLookup.active) {
      skepticMemories.push(jlgLookup.active.id);
    }
    skepticFindings.push(
      `Safety-critical hydraulic control hazard on ${config.unitModel}: installing ${config.candidateVoltage}/${config.candidateThread} instead of ${config.requiredVoltage}/${config.requiredThread} risks proportional valve failure and uncontrolled boom movement.`
    );
  }
  if (belowConfidenceGate) {
    skepticFindings.push(
      `Cross-reference confidence ${matchConfidence.toFixed(2)} falls below the ${threshold.toFixed(2)} field-service threshold — require schematic confirmation.`
    );
  }

  const skepticVerdict: SkepticVerdict = hasSafetyMismatch
    ? {
        challenged: true,
        severity: "critical_block",
        challengeSummary: `Skeptic triggered CRITICAL SAFETY BLOCK: ${config.candidateVoltage}/${config.candidateThread} solenoid mismatches ${config.unitModel} required ${config.requiredVoltage}/${config.requiredThread}.`,
        planRevision: `Reject mismatched substitute immediately and replace with OEM JLG-7012941-SOL (${config.requiredVoltage}, ${config.requiredThread}).`,
        marginSavedUsd: 0,
        findings: skepticFindings,
        memoryIdsCited: skepticMemories,
      }
    : belowConfidenceGate
      ? {
          challenged: true,
          severity: "hold",
          challengeSummary: `Skeptic held field dispatch: match confidence ${matchConfidence.toFixed(2)} is below ${threshold.toFixed(2)} policy floor.`,
          planRevision: "Verify part number against JLG 600S serial-specific hydraulic schematic before committing to RentalMan.",
          marginSavedUsd: 0,
          findings: skepticFindings,
          memoryIdsCited: skepticMemories,
        }
      : {
          challenged: false,
          severity: "none",
          challengeSummary: `Skeptic verified ${config.unitModel} safety specs (${config.candidateVoltage}/${config.candidateThread}) and ${matchConfidence.toFixed(2)} confidence — clear for dispatch.`,
          planRevision: "No revision required; safe to reserve truck bin and sync to RentalMan ERP.",
          marginSavedUsd: 0,
          findings: [],
          memoryIdsCited: skepticMemories,
        };

  steps.push({
    order: 5,
    agent: "Skeptic Agent",
    outcome: hasSafetyMismatch
      ? "blocked"
      : belowConfidenceGate
        ? "challenged"
        : "pass",
    summary: skepticVerdict.challengeSummary,
    details:
      skepticFindings.length > 0
        ? [...skepticFindings, `Action required: ${skepticVerdict.planRevision}`]
        : ["All electrical, hydraulic thread, and confidence checks passed safety verification."],
    memoryIdsUsed: skepticMemories,
    memoryIdsSkipped: [],
  });

  // --- Step 6: Control Gateway ---
  const gateway = evaluateControlGateway({
    scenario,
    controlPolicy,
    businessGates,
    safetyHardBlocks,
    quoteLines,
    totals,
    deliverySchedule,
    skepticVerdict,
    extraPayloadFields: {
      unitModel: config.unitModel,
      unitSerial: config.unitSerial,
      offlineMode: config.offlineMode,
      truckStockAvailable: config.truckStockAvailable,
      safetySpecCheck: {
        requiredVoltage: config.requiredVoltage,
        candidateVoltage: config.candidateVoltage,
        requiredThread: config.requiredThread,
        candidateThread: config.candidateThread,
        passed: !hasSafetyMismatch,
      },
      confidenceCheck: {
        matchConfidence,
        confidenceThreshold: threshold,
        passed: !belowConfidenceGate,
      },
    },
  });
  steps.push(gateway.step);

  return {
    scenario,
    steps,
    quoteLines,
    totals,
    skepticVerdict,
    controlDecision: gateway.controlDecision,
    erpDispatch: gateway.erpDispatch,
    memoryReads: tracker.toReads(),
    skippedRetiredMemories: tracker.toSkipped(),
    brainAuditLog: getBrainAuditLog(memories),
  };
}

// ---------------------------------------------------------------------------
// 11. Unified Room Execution Entrypoint
// ---------------------------------------------------------------------------

/**
 * Execute the deterministic multi-agent Lily Room pipeline for any industrial scenario.
 *
 * Pipeline order:
 *   1. Account Agent
 *   2. Product Agent
 *   3. Pricing Agent
 *   4. Stock & Logistics Agent
 *   5. Skeptic Agent
 *   6. Control Gateway
 */
export function evaluateRoom(
  scenario: RoomScenarioId | RoomScenarioDefinition,
  config: RoomConfig,
  memories: readonly BrainMemory[],
  controlPolicy: ControlPolicy
): RoomEvaluation {
  const scenarioDef =
    typeof scenario === "string" ? ROOM_SCENARIOS[scenario] : scenario;

  if (scenarioDef.id !== config.scenarioId) {
    throw new Error(
      `Scenario mismatch: evaluateRoom received scenario "${scenarioDef.id}" with config for "${config.scenarioId}".`
    );
  }

  switch (config.scenarioId) {
    case "acme-rfq":
      return evaluateAcmeRfq(scenarioDef, config, memories, controlPolicy);
    case "northfield-room":
      return evaluateNorthfieldRoom(scenarioDef, config, memories, controlPolicy);
    case "united-field":
      return evaluateUnitedField(scenarioDef, config, memories, controlPolicy);
  }
}
