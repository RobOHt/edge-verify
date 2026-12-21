import { describe, expect, it } from "vitest";
import {
  MEMORY_IDS,
  ROOM_SCENARIOS,
  addMemory,
  createDefaultBrainMemories,
  createDefaultConfig,
  createDefaultControlPolicy,
  evaluateRoom,
  getBrainAuditLog,
  restoreMemory,
  retireMemory,
} from "../src/lilyRoom";

describe("Module C — Lily Room, Skeptic, Company Brain & Control Gateway", () => {
  describe("Company Brain append-only versioned memory", () => {
    it("retires and restores memories without mutating or deleting entries and appends audit events", () => {
      const initial = createDefaultBrainMemories();
      const initialLength = initial.length;
      const originalTarget = initial.find(
        (m) => m.id === MEMORY_IDS.ACME_FRIDAY_DOCK
      );
      expect(originalTarget?.status).toBe("active");
      const originalAuditCount = originalTarget?.auditEvents?.length ?? 0;

      const retired = retireMemory(
        initial,
        MEMORY_IDS.ACME_FRIDAY_DOCK,
        "Acme opened Friday receiving shift"
      );

      // Append-only: never deletes or mutates input array/objects in place
      expect(retired).not.toBe(initial);
      expect(retired).toHaveLength(initialLength);
      expect(originalTarget?.status).toBe("active");
      expect(originalTarget?.retiredReason).toBeUndefined();
      expect(originalTarget?.auditEvents?.length).toBe(originalAuditCount);

      const retiredEntry = retired.find(
        (m) => m.id === MEMORY_IDS.ACME_FRIDAY_DOCK
      );
      expect(retiredEntry).toBeDefined();
      expect(retiredEntry?.status).toBe("retired");
      expect(retiredEntry?.retiredReason).toBe(
        "Acme opened Friday receiving shift"
      );
      expect(retiredEntry?.auditEvents?.length).toBe(originalAuditCount + 1);
      expect(
        retiredEntry?.auditEvents?.[retiredEntry.auditEvents.length - 1]?.action
      ).toBe("retired");

      // Restoring reactivates while preserving full append-only audit trail
      const restored = restoreMemory(retired, MEMORY_IDS.ACME_FRIDAY_DOCK, {
        actor: "Maria Alvarez",
        reason: "Riverside dock reverted to closed Fridays",
      });
      expect(restored).toHaveLength(initialLength);
      expect(retiredEntry?.status).toBe("retired");

      const restoredEntry = restored.find(
        (m) => m.id === MEMORY_IDS.ACME_FRIDAY_DOCK
      );
      expect(restoredEntry?.status).toBe("active");
      expect(restoredEntry?.retiredReason).toBeUndefined();
      expect(restoredEntry?.auditEvents?.length).toBe(originalAuditCount + 2);
      expect(
        restoredEntry?.auditEvents?.[restoredEntry.auditEvents.length - 1]
          ?.action
      ).toBe("restored");

      const auditLog = getBrainAuditLog(restored);
      const dockAudit = auditLog.filter(
        (e) => e.memoryId === MEMORY_IDS.ACME_FRIDAY_DOCK
      );
      expect(dockAudit.map((e) => e.action)).toEqual([
        "created",
        "retired",
        "restored",
      ]);
    });

    it("appends new versioned lessons and marks superseded memories retired without deleting them", () => {
      const initial = createDefaultBrainMemories();
      const updated = addMemory(initial, {
        id: "mem-acme-friday-dock-v2",
        lesson:
          "Riverside dock now closes Fridays at noon — shift afternoon deliveries to Monday AM.",
        type: "correction",
        scope: "account",
        confidence: 0.98,
        provenance: "Rep Dispatch Call 2026-04-16",
        scenarioId: "acme-rfq",
        supersedesId: MEMORY_IDS.ACME_FRIDAY_DOCK,
      });

      expect(updated).toHaveLength(initial.length + 1);
      const prior = updated.find((m) => m.id === MEMORY_IDS.ACME_FRIDAY_DOCK);
      const added = updated.find((m) => m.id === "mem-acme-friday-dock-v2");

      expect(prior?.status).toBe("retired");
      expect(prior?.retiredReason).toContain("mem-acme-friday-dock-v2");
      expect(
        prior?.auditEvents?.some((event) => event.action === "superseded")
      ).toBe(true);
      expect(added?.status).toBe("active");
      expect(added?.supersedesId).toBe(MEMORY_IDS.ACME_FRIDAY_DOCK);
    });
  });

  describe("Scenario 1: acme-rfq — Acme Fabrication 200-Line MRO RFQ (Epicor Prophet 21)", () => {
    it("holds ERP write-back with all 7 exceptions active, surfaces margin floor + parent-account gates, and applies Friday dock + liftgate memory", () => {
      const config = createDefaultConfig("acme-rfq");
      const memories = createDefaultBrainMemories();
      const policy = createDefaultControlPolicy({
        userRole: "sales_rep",
        signedInUser: "Taylor Kowalski",
      });

      const result = evaluateRoom("acme-rfq", config, memories, policy);

      // Deterministic 6-agent pipeline order
      expect(result.steps.map((s) => s.agent)).toEqual([
        "Account Agent",
        "Product Agent",
        "Pricing Agent",
        "Stock & Logistics Agent",
        "Skeptic Agent",
        "Control Gateway",
      ]);

      // Target ERP endpoint & hold state
      expect(result.erpDispatch.targetHost).toBe("p21-prd.corp.local");
      expect(result.erpDispatch.targetPort).toBe(1433);
      expect(result.erpDispatch.status).toBe("held_for_approval");
      expect(result.controlDecision.action).toBe("Route");
      expect(result.controlDecision.canCommitToErp).toBe(false);

      // 200 total lines (4 base + 3 exception lines + 193 parallel batch lines)
      expect(result.totals.totalLines).toBe(200);
      expect(result.totals.resolvedLines).toBe(199);
      expect(result.totals.heldLines).toBe(1);

      // Handwritten shorthand resolved to 6203-2RS qty 36
      const handwrittenLine = result.quoteLines.find((l) => l.lineNumber === "05");
      expect(handwrittenLine?.sku).toBe("6203-2RS");
      expect(handwrittenLine?.qty).toBe(36);

      // Competitor SKU cross-referenced while preserving customer requested SKU
      const competitorLine = result.quoteLines.find((l) => l.lineNumber === "06");
      expect(competitorLine?.customerRequestedSku).toBe("SKF 6203-2RSH");

      // Non-stock gearbox ranked outright > exchange, OEM first
      const gearboxLine = result.quoteLines.find((l) => l.lineNumber === "07");
      expect(gearboxLine?.sourcingRank).toContain("OEM Outright");

      // Surfaces BOTH Margin Below Floor gate AND Unverified Parent-Account Authorization hold
      expect(
        result.controlDecision.blockingGates.some((g) =>
          g.includes("Margin Below Floor") && g.includes("GATES-A48")
        )
      ).toBe(true);
      expect(
        result.controlDecision.blockingGates.some(
          (g) =>
            g.includes("Unverified Parent-Account Authorization") &&
            g.includes("Per Dan, bill Acme Holdings")
        )
      ).toBe(true);

      // Applies Friday dock + liftgate memory
      expect(result.erpDispatch.deliverySchedule.deliveryWindow).toContain("Monday");
      expect(result.erpDispatch.deliverySchedule.liftgateRequired).toBe(true);
      expect(result.erpDispatch.deliverySchedule.liftgateFeeUsd).toBe(95);
      expect(result.totals.liftgateFeeUsd).toBe(95);
      expect(
        result.memoryReads.some((r) => r.memoryId === MEMORY_IDS.ACME_FRIDAY_DOCK)
      ).toBe(true);
    });

    it("removes the Monday/liftgate adjustment when Friday-dock memory is retired while keeping it append-only as retired", () => {
      const config = createDefaultConfig("acme-rfq");
      const baseMemories = createDefaultBrainMemories();
      const policy = createDefaultControlPolicy();

      const retiredMemories = retireMemory(
        baseMemories,
        MEMORY_IDS.ACME_FRIDAY_DOCK,
        "Riverside dock opened for Friday receiving"
      );

      // Memory still exists in array as "retired" (never deleted)
      const dockMem = retiredMemories.find(
        (m) => m.id === MEMORY_IDS.ACME_FRIDAY_DOCK
      );
      expect(dockMem).toBeDefined();
      expect(dockMem?.status).toBe("retired");
      expect(retiredMemories).toHaveLength(baseMemories.length);

      const result = evaluateRoom("acme-rfq", config, retiredMemories, policy);

      // Monday shift & liftgate removed
      expect(result.erpDispatch.deliverySchedule.deliveryWindow).toContain("Friday");
      expect(result.erpDispatch.deliverySchedule.deliveryWindow).not.toContain(
        "Monday"
      );
      expect(result.erpDispatch.deliverySchedule.liftgateRequired).toBe(false);
      expect(result.erpDispatch.deliverySchedule.liftgateFeeUsd).toBe(0);
      expect(result.totals.liftgateFeeUsd).toBe(0);

      // Not in active memoryReads; explicitly recorded in skippedRetiredMemories
      expect(
        result.memoryReads.some((r) => r.memoryId === MEMORY_IDS.ACME_FRIDAY_DOCK)
      ).toBe(false);
      expect(
        result.skippedRetiredMemories.some(
          (s) => s.memoryId === MEMORY_IDS.ACME_FRIDAY_DOCK
        )
      ).toBe(true);

      // Restoring immediately re-applies Monday + liftgate
      const restoredMemories = restoreMemory(
        retiredMemories,
        MEMORY_IDS.ACME_FRIDAY_DOCK
      );
      const restoredResult = evaluateRoom(
        "acme-rfq",
        config,
        restoredMemories,
        policy
      );
      expect(restoredResult.erpDispatch.deliverySchedule.liftgateRequired).toBe(
        true
      );
      expect(restoredResult.erpDispatch.deliverySchedule.deliveryWindow).toContain(
        "Monday"
      );
    });
  });

  describe("Scenario 2: northfield-room — Northfield Roofing $42,300 Retention / Switch-Back Room", () => {
    it("has Skeptic challenge the price discount and save margin when order-history memory is active", () => {
      const config = createDefaultConfig("northfield-room");
      const memories = createDefaultBrainMemories();
      const policy = createDefaultControlPolicy({
        userRole: "sales_rep",
        signedInUser: "Maria Alvarez",
      });

      const result = evaluateRoom(
        ROOM_SCENARIOS["northfield-room"],
        config,
        memories,
        policy
      );

      expect(result.erpDispatch.targetHost).toBe("sap-prd.corp.local");
      expect(result.erpDispatch.targetPort).toBe(3300);

      // Skeptic challenges the 12% discount using order-history memory
      expect(result.skepticVerdict.challenged).toBe(true);
      expect(result.skepticVerdict.marginSavedUsd).toBe(5076);
      expect(result.skepticVerdict.planRevision).toContain("Branch 14");
      expect(result.skepticVerdict.memoryIdsCited).toContain(
        MEMORY_IDS.NORTHFIELD_CHURN_CAUSE
      );
      expect(
        result.memoryReads.some(
          (r) => r.memoryId === MEMORY_IDS.NORTHFIELD_CHURN_CAUSE
        )
      ).toBe(true);

      // Full $42,300 list revenue and 31.56% gross margin preserved
      expect(result.totals.revenueUsd).toBe(42300);
      expect(result.totals.grossMarginPct).toBe(31.56);

      // Routed for Maria's approval before SAP commit
      expect(result.erpDispatch.status).toBe("held_for_approval");
      expect(result.controlDecision.canCommitToErp).toBe(false);
    });

    it("changes Skeptic's verdict and exposes margin erosion when order-history memory is retired", () => {
      const config = createDefaultConfig("northfield-room");
      const baseMemories = createDefaultBrainMemories();
      const retiredMemories = retireMemory(
        baseMemories,
        MEMORY_IDS.NORTHFIELD_CHURN_CAUSE,
        "Testing margin impact without churn-cause memory"
      );
      const policy = createDefaultControlPolicy();

      const activeResult = evaluateRoom(
        "northfield-room",
        config,
        baseMemories,
        policy
      );
      const retiredResult = evaluateRoom(
        "northfield-room",
        config,
        retiredMemories,
        policy
      );

      expect(retiredResult.skepticVerdict.challenged).toBe(false);
      expect(retiredResult.skepticVerdict.marginSavedUsd).toBe(0);
      expect(
        retiredResult.skippedRetiredMemories.some(
          (s) => s.memoryId === MEMORY_IDS.NORTHFIELD_CHURN_CAUSE
        )
      ).toBe(true);

      // Margin erodes from 31.56% ($42,300) down to 22.23% ($37,224)
      expect(retiredResult.totals.revenueUsd).toBe(37224);
      expect(retiredResult.totals.grossMarginPct).toBeLessThan(
        activeResult.totals.grossMarginPct
      );
      expect(retiredResult.totals.grossMarginPct).toBe(22.23);
    });
  });

  describe("Scenario 3: united-field — United Rentals Field Service Parts & Safety Cross-Reference", () => {
    it("automatically hard-blocks safety-critical voltage or thread spec mismatches", () => {
      const memories = createDefaultBrainMemories();
      const managerPolicy = createDefaultControlPolicy({
        userRole: "branch_manager",
        signedInUser: "Marcus Vance",
      });

      // Default config has 24V DC candidate vs required 12V DC on JLG 600S
      const voltageMismatchConfig = createDefaultConfig("united-field");
      const voltageResult = evaluateRoom(
        "united-field",
        voltageMismatchConfig,
        memories,
        managerPolicy
      );

      expect(voltageResult.erpDispatch.targetHost).toBe(
        "rentalman-erp.corp.local"
      );
      expect(voltageResult.erpDispatch.targetPort).toBe(5432);
      expect(voltageResult.controlDecision.action).toBe("Block");
      expect(voltageResult.controlDecision.canCommitToErp).toBe(false);
      expect(voltageResult.erpDispatch.status).toBe("blocked_by_control");
      expect(voltageResult.skepticVerdict.challenged).toBe(true);
      expect(voltageResult.skepticVerdict.severity).toBe("critical_block");
      expect(
        voltageResult.controlDecision.blockingGates.some((g) =>
          g.includes("Safety-Critical Spec Mismatch (Voltage)")
        )
      ).toBe(true);
      expect(voltageResult.totals.blockedLines).toBe(1);

      // Thread mismatch also triggers automatic hard block even when voltage matches
      const threadMismatchConfig = {
        ...voltageMismatchConfig,
        candidateVoltage: "12V DC" as const,
        candidateThread: "SAE-8" as const,
      };
      const threadResult = evaluateRoom(
        "united-field",
        threadMismatchConfig,
        memories,
        managerPolicy
      );
      expect(threadResult.controlDecision.action).toBe("Block");
      expect(threadResult.erpDispatch.status).toBe("blocked_by_control");
      expect(
        threadResult.controlDecision.blockingGates.some((g) =>
          g.includes("Safety-Critical Spec Mismatch (Thread)")
        )
      ).toBe(true);
    });

    it("clears to ready with offline-first truck stock when safety specs match and confidence meets threshold", () => {
      const memories = createDefaultBrainMemories();
      const policy = createDefaultControlPolicy({
        userRole: "sales_rep",
        signedInUser: "Devin Brooks",
      });
      const cleanConfig = {
        ...createDefaultConfig("united-field"),
        candidateVoltage: "12V DC" as const,
        candidateThread: "SAE-6" as const,
        matchConfidence: 0.94,
      };

      const result = evaluateRoom("united-field", cleanConfig, memories, policy);
      expect(result.controlDecision.action).toBe("Allow");
      expect(result.controlDecision.canCommitToErp).toBe(true);
      expect(result.erpDispatch.status).toBe("ready");
      expect(result.erpDispatch.deliverySchedule.offlineTruckStock).toBe(true);
      expect(
        result.memoryReads.some(
          (r) => r.memoryId === MEMORY_IDS.UNITED_TRUCK_OFFLINE
        )
      ).toBe(true);

      // Dropping confidence below 0.90 threshold holds dispatch for approval
      const lowConfidenceResult = evaluateRoom(
        "united-field",
        { ...cleanConfig, matchConfidence: 0.84 },
        memories,
        policy
      );
      expect(lowConfidenceResult.erpDispatch.status).toBe("held_for_approval");
      expect(lowConfidenceResult.controlDecision.action).toBe("Route");
      expect(lowConfidenceResult.controlDecision.canCommitToErp).toBe(false);
    });
  });

  describe("Control Gateway enforcement", () => {
    const cleanNorthfieldConfig = {
      ...createDefaultConfig("northfield-room"),
      mariaApproved: true,
    };

    const cleanAcmeConfig = {
      ...createDefaultConfig("acme-rfq"),
      exceptions: {
        handwrittenLine: true,
        competitorSku: true,
        nonStockGearbox: true,
        closedFridays: true,
        marginBelowFloor: false,
        parentAccountClaim: false,
        bulk200Lines: true,
      },
    };

    it("allows ERP write-back when all business gates are clean and role is authorized", () => {
      const memories = createDefaultBrainMemories();
      const policy = createDefaultControlPolicy({
        userRole: "branch_manager",
        signedInUser: "Maria Alvarez",
        killSwitchActive: false,
      });

      const acme = evaluateRoom("acme-rfq", cleanAcmeConfig, memories, policy);
      expect(acme.controlDecision.action).toBe("Allow");
      expect(acme.controlDecision.canCommitToErp).toBe(true);
      expect(acme.erpDispatch.status).toBe("ready");

      const northfield = evaluateRoom(
        "northfield-room",
        cleanNorthfieldConfig,
        memories,
        policy
      );
      expect(northfield.controlDecision.action).toBe("Allow");
      expect(northfield.controlDecision.canCommitToErp).toBe(true);
      expect(northfield.erpDispatch.status).toBe("ready");
    });

    it("hard-blocks ERP write-back for readonly_auditor even when all business gates are clean", () => {
      const memories = createDefaultBrainMemories();
      const auditorPolicy = createDefaultControlPolicy({
        userRole: "readonly_auditor",
        signedInUser: "Compliance Auditor",
        killSwitchActive: false,
      });

      const result = evaluateRoom(
        "acme-rfq",
        cleanAcmeConfig,
        memories,
        auditorPolicy
      );

      expect(result.controlDecision.action).toBe("Block");
      expect(result.controlDecision.canCommitToErp).toBe(false);
      expect(result.erpDispatch.status).toBe("blocked_by_control");
      expect(
        result.controlDecision.blockingGates.some((g) =>
          g.includes("readonly_auditor")
        )
      ).toBe(true);
    });

    it("hard-blocks ERP write-back when killSwitchActive is true even for branch_manager with clean business gates", () => {
      const memories = createDefaultBrainMemories();
      const killSwitchPolicy = createDefaultControlPolicy({
        userRole: "branch_manager",
        signedInUser: "Maria Alvarez",
        killSwitchActive: true,
      });

      const result = evaluateRoom(
        "northfield-room",
        cleanNorthfieldConfig,
        memories,
        killSwitchPolicy
      );

      expect(result.controlDecision.action).toBe("Block");
      expect(result.controlDecision.canCommitToErp).toBe(false);
      expect(result.controlDecision.killSwitchActive).toBe(true);
      expect(result.erpDispatch.status).toBe("blocked_by_control");
      expect(
        result.controlDecision.blockingGates.some((g) =>
          g.includes("Kill Switch Active")
        )
      ).toBe(true);
    });

    it("redacts internal costs and supplier tokens when redactInternalCosts is enabled", () => {
      const memories = createDefaultBrainMemories();
      const redactPolicy = createDefaultControlPolicy({
        userRole: "sales_rep",
        signedInUser: "Jordan Lee",
        killSwitchActive: false,
        redactInternalCosts: true,
      });

      const result = evaluateRoom(
        "acme-rfq",
        cleanAcmeConfig,
        memories,
        redactPolicy
      );

      expect(result.controlDecision.action).toBe("Redact");
      expect(result.controlDecision.canCommitToErp).toBe(true);
      expect(result.erpDispatch.status).toBe("ready");
      expect(result.controlDecision.redactedFields).toContain("internalCostUsd");
      expect(result.erpDispatch.payloadPreview["internalCostUsd"]).toBe(
        "[REDACTED]"
      );
      expect(result.erpDispatch.payloadPreview["supplierAuthToken"]).toBe(
        "[REDACTED]"
      );
    });

    it("is completely deterministic across repeated runs with identical inputs", () => {
      const config = createDefaultConfig("acme-rfq");
      const memories = createDefaultBrainMemories();
      const policy = createDefaultControlPolicy();

      const run1 = evaluateRoom("acme-rfq", config, memories, policy);
      const run2 = evaluateRoom("acme-rfq", config, memories, policy);

      expect(run1).toEqual(run2);
    });
  });
});
