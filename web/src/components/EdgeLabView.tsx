import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_ALLOWLIST_ENTRIES,
  DEFAULT_DIAL_TIMEOUT_MS,
  DEFAULT_DNS_MAP,
  DEFAULT_HUB_OPEN_TIMEOUT_MS,
  DEFAULT_REPLICAS,
  DEFAULT_SCENARIO_REQUESTS,
  GO_PATCH_DIFFS,
  formatAllowlistRules,
  parseAllowlist,
  resolveTarget,
  runTunnelSimulation,
  type ConnectorReplica,
  type SimDialIp,
  type SimRequest,
  type StreamAttempt,
  type StreamOutcome,
} from "../../../src/edgeConnector";

type PresetId =
  | "all_8"
  | "saturated_busy"
  | "hanging_dns"
  | "multi_ip_blackhole"
  | "allowlist_ssrf";

type TraceViewMode = "diff" | "patched" | "upstream";
type MetricsMode = "patched" | "upstream";
type DiffTabId = "hub" | "connector";

interface ScenarioPreset {
  id: PresetId;
  label: string;
  dialTimeoutMs: number;
  replicas: ConnectorReplica[];
  requests: SimRequest[];
  injectDnsHang: boolean;
  injectMultiIpBlackhole: boolean;
  dryRunHost?: string;
  dryRunPort?: string;
}

const BLACKHOLE_DIAL_IPS: readonly SimDialIp[] = [
  { ip: "10.20.9.1", latencyMs: 1500, reachable: false },
  { ip: "10.20.9.2", latencyMs: 1500, reachable: false },
  { ip: "10.20.9.3", latencyMs: 1500, reachable: false },
];

const HANGING_DNS_REQUEST: SimRequest = {
  id: "req-3-hanging-cidr-dns",
  endpoint: "postgres",
  target: "slow-erp.internal:5432",
  dnsLatencyMs: 4500,
};

const MULTI_IP_BLACKHOLE_REQUEST: SimRequest = {
  id: "req-6-multi-ip-blackhole",
  endpoint: "postgres",
  target: "blackhole-db.internal:5432",
  dialIps: BLACKHOLE_DIAL_IPS.map((ip) => ({ ...ip })),
};

const HEALTHY_REPLICAS: ConnectorReplica[] = [
  {
    id: "connector-az1",
    maxStreams: 256,
    activeStreams: 24,
    draining: false,
    localDialError: false,
  },
  {
    id: "connector-az2",
    maxStreams: 256,
    activeStreams: 18,
    draining: false,
    localDialError: false,
  },
  {
    id: "connector-az3",
    maxStreams: 256,
    activeStreams: 12,
    draining: false,
    localDialError: false,
  },
  {
    id: "connector-az4-drain",
    maxStreams: 256,
    activeStreams: 4,
    draining: true,
    localDialError: false,
  },
];

const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: "all_8",
    label: "All 8 Mixed Streams",
    dialTimeoutMs: DEFAULT_DIAL_TIMEOUT_MS,
    replicas: DEFAULT_REPLICAS,
    requests: DEFAULT_SCENARIO_REQUESTS,
    injectDnsHang: true,
    injectMultiIpBlackhole: true,
  },
  {
    id: "saturated_busy",
    label: "Saturated Replica #1 (ErrBusy Failover)",
    dialTimeoutMs: DEFAULT_DIAL_TIMEOUT_MS,
    replicas: DEFAULT_REPLICAS,
    requests: [
      {
        id: "req-1-sap-busy-failover",
        endpoint: "sap",
        target: "sap-prd.corp.local:3300",
      },
      {
        id: "req-4-wildcard-db-failover",
        endpoint: "postgres",
        target: "orders.db.corp.local:5432",
      },
      {
        id: "req-5-split-dns-cidr-filter",
        endpoint: "postgres",
        target: "split.internal:5432",
      },
      {
        id: "req-7-bare-ip-https",
        endpoint: "internal-api",
        target: "172.16.0.9:443",
      },
      {
        id: "req-8-ipv4-mapped-v6-unmap",
        endpoint: "mssql",
        target: "[::ffff:10.20.3.4]:1433",
      },
    ],
    injectDnsHang: false,
    injectMultiIpBlackhole: false,
  },
  {
    id: "hanging_dns",
    label: "Hanging CIDR DNS (4500ms Stall)",
    dialTimeoutMs: DEFAULT_DIAL_TIMEOUT_MS,
    replicas: HEALTHY_REPLICAS,
    requests: [
      HANGING_DNS_REQUEST,
      {
        id: "req-5-split-dns-cidr-filter",
        endpoint: "postgres",
        target: "split.internal:5432",
      },
      {
        id: "req-1-sap-busy-failover",
        endpoint: "sap",
        target: "sap-prd.corp.local:3300",
      },
    ],
    injectDnsHang: true,
    injectMultiIpBlackhole: false,
  },
  {
    id: "multi_ip_blackhole",
    label: "Multi-IP Blackhole (3 IPs)",
    dialTimeoutMs: DEFAULT_DIAL_TIMEOUT_MS,
    replicas: HEALTHY_REPLICAS,
    requests: [
      MULTI_IP_BLACKHOLE_REQUEST,
      {
        id: "req-1-sap-busy-failover",
        endpoint: "sap",
        target: "sap-prd.corp.local:3300",
      },
      {
        id: "req-5-split-dns-cidr-filter",
        endpoint: "postgres",
        target: "split.internal:5432",
      },
    ],
    injectDnsHang: false,
    injectMultiIpBlackhole: true,
  },
  {
    id: "allowlist_ssrf",
    label: "Allowlist SSRF Check (169.254.169.254)",
    dialTimeoutMs: DEFAULT_DIAL_TIMEOUT_MS,
    replicas: DEFAULT_REPLICAS,
    requests: [
      {
        id: "req-ssrf-imds-denied",
        endpoint: "postgres",
        target: "metadata.local:5432",
      },
      {
        id: "req-ssrf-nxdomain-denied",
        endpoint: "postgres",
        target: "missing.internal:5432",
      },
      {
        id: "req-ssrf-outside-cidr",
        endpoint: "postgres",
        target: "outside.internal:5432",
      },
      {
        id: "req-ssrf-apex-wildcard",
        endpoint: "postgres",
        target: "db.corp.local:5432",
      },
      {
        id: "req-ssrf-split-filter",
        endpoint: "postgres",
        target: "split.internal:5432",
      },
      {
        id: "req-ssrf-v4mapped-unmap",
        endpoint: "mssql",
        target: "[::ffff:10.20.3.4]:1433",
      },
    ],
    injectDnsHang: false,
    injectMultiIpBlackhole: false,
    dryRunHost: "metadata.local",
    dryRunPort: "5432",
  },
];

interface AllowlistChipSpec {
  label: string;
  host: string;
  port: string;
}

const ALLOWLIST_QUICK_CHIPS: readonly AllowlistChipSpec[] = [
  { label: "sap-prd.corp.local:3300", host: "sap-prd.corp.local", port: "3300" },
  { label: "::ffff:10.20.3.4:1433", host: "::ffff:10.20.3.4", port: "1433" },
  { label: "db.corp.local:5432", host: "db.corp.local", port: "5432" },
  { label: "metadata.local:5432", host: "metadata.local", port: "5432" },
  { label: "missing.internal:5432", host: "missing.internal", port: "5432" },
  { label: "split.internal:5432", host: "split.internal", port: "5432" },
];

function cloneReplicas(replicas: readonly ConnectorReplica[]): ConnectorReplica[] {
  return replicas.map((replica) => ({ ...replica }));
}

function cloneRequests(requests: readonly SimRequest[]): SimRequest[] {
  return requests.map((req) => ({
    ...req,
    dialIps: req.dialIps ? req.dialIps.map((ip) => ({ ...ip })) : undefined,
  }));
}

function violatedReplicaDialBudget(
  outcome: StreamOutcome,
  dialTimeoutMs: number,
): boolean {
  return outcome.attempts.some(
    (attempt) =>
      attempt.elapsedMs > dialTimeoutMs || attempt.result === "hub_open_timeout",
  );
}

function statusBadgeClass(outcome: StreamOutcome): string {
  if (outcome.status === "ok") {
    return "badge badge-ok";
  }
  if (outcome.refusalCode === "denied") {
    return "badge badge-warn";
  }
  return "badge badge-err";
}

function attemptResultStyle(result: string): { color: string; fontWeight: number } {
  if (result === "ok") {
    return { color: "var(--ok)", fontWeight: 600 };
  }
  if (result === "denied") {
    return { color: "var(--warn)", fontWeight: 600 };
  }
  return { color: "var(--err)", fontWeight: 600 };
}

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function diffLineClass(line: string): string {
  if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) {
    return "diff-line diff-hunk";
  }
  if (line.startsWith("+")) {
    return "diff-line diff-add";
  }
  if (line.startsWith("-")) {
    return "diff-line diff-del";
  }
  return "diff-line";
}

function renderHopTrace(attempts: readonly StreamAttempt[]) {
  if (attempts.length === 0) {
    return (
      <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
        no candidate tunnels
      </span>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 4,
        marginTop: 5,
      }}
    >
      {attempts.map((attempt, idx) => (
        <span
          key={`${attempt.replicaId}-${idx}`}
          className="mono"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            fontSize: 11,
            padding: "1px 6px",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg-subtle)",
          }}
        >
          {idx > 0 && (
            <span style={{ color: "var(--ink-muted)", marginRight: 2 }} aria-hidden="true">
              →
            </span>
          )}
          <span>{attempt.replicaId}</span>
          <span style={attemptResultStyle(attempt.result)}>{attempt.result}</span>
          <span style={{ color: "var(--ink-muted)" }}>{attempt.elapsedMs}ms</span>
        </span>
      ))}
    </div>
  );
}

export function EdgeLabView() {
  const [activePreset, setActivePreset] = useState<PresetId>("all_8");
  const [dialTimeoutMs, setDialTimeoutMs] = useState<number>(DEFAULT_DIAL_TIMEOUT_MS);
  const [replicas, setReplicas] = useState<ConnectorReplica[]>(() =>
    cloneReplicas(DEFAULT_REPLICAS),
  );
  const [baseRequests, setBaseRequests] = useState<SimRequest[]>(() =>
    cloneRequests(DEFAULT_SCENARIO_REQUESTS),
  );
  const [injectDnsHang, setInjectDnsHang] = useState<boolean>(true);
  const [injectMultiIpBlackhole, setInjectMultiIpBlackhole] = useState<boolean>(true);

  // Allowlist dry-run state
  const [dryRunHost, setDryRunHost] = useState<string>("metadata.local");
  const [dryRunPort, setDryRunPort] = useState<string>("5432");
  const [showRules, setShowRules] = useState<boolean>(false);

  // Right-hand visualization toggles
  const [traceViewMode, setTraceViewMode] = useState<TraceViewMode>("diff");
  const [metricsMode, setMetricsMode] = useState<MetricsMode>("patched");
  const [diffTab, setDiffTab] = useState<DiffTabId>("hub");
  const [copiedMetrics, setCopiedMetrics] = useState<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const parsedAllowlist = useMemo(
    () => parseAllowlist(DEFAULT_ALLOWLIST_ENTRIES),
    [],
  );
  const formattedRules = useMemo(
    () => formatAllowlistRules(parsedAllowlist),
    [parsedAllowlist],
  );

  // Apply interactive fault injectors dynamically to the active request batch.
  const activeRequests = useMemo(() => {
    let hasSlowErp = false;
    let hasBlackhole = false;

    const mapped: SimRequest[] = baseRequests.map((req) => {
      if (req.target.startsWith("slow-erp.internal:")) {
        hasSlowErp = true;
        return {
          ...req,
          dnsLatencyMs: injectDnsHang ? 4500 : 8,
        };
      }
      if (req.target.startsWith("blackhole-db.internal:")) {
        hasBlackhole = true;
        return {
          ...req,
          dialIps: injectMultiIpBlackhole
            ? BLACKHOLE_DIAL_IPS.map((ip) => ({ ...ip }))
            : undefined,
        };
      }
      return req;
    });

    if (injectDnsHang && !hasSlowErp) {
      mapped.push({ ...HANGING_DNS_REQUEST, dnsLatencyMs: 4500 });
    }
    if (injectMultiIpBlackhole && !hasBlackhole) {
      mapped.push({
        ...MULTI_IP_BLACKHOLE_REQUEST,
        dialIps: BLACKHOLE_DIAL_IPS.map((ip) => ({ ...ip })),
      });
    }

    return mapped;
  }, [baseRequests, injectDnsHang, injectMultiIpBlackhole]);

  const upstreamReport = useMemo(
    () =>
      runTunnelSimulation({
        mode: "upstream_93e1056",
        replicas,
        requests: activeRequests,
        allowlistEntries: DEFAULT_ALLOWLIST_ENTRIES,
        dnsMap: DEFAULT_DNS_MAP,
        dialTimeoutMs,
        hubOpenTimeoutMs: DEFAULT_HUB_OPEN_TIMEOUT_MS,
      }),
    [replicas, activeRequests, dialTimeoutMs],
  );

  const patchedReport = useMemo(
    () =>
      runTunnelSimulation({
        mode: "patched",
        replicas,
        requests: activeRequests,
        allowlistEntries: DEFAULT_ALLOWLIST_ENTRIES,
        dnsMap: DEFAULT_DNS_MAP,
        dialTimeoutMs,
        hubOpenTimeoutMs: DEFAULT_HUB_OPEN_TIMEOUT_MS,
      }),
    [replicas, activeRequests, dialTimeoutMs],
  );

  // Allowlist Dry-Run Verifier calculation
  const dryRunNormalizedHost = useMemo(() => {
    const trimmed = dryRunHost.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      return trimmed.slice(1, -1);
    }
    return trimmed;
  }, [dryRunHost]);

  const dryRunPortNum = useMemo(() => {
    if (!/^\d+$/.test(dryRunPort.trim())) {
      return NaN;
    }
    return Number(dryRunPort.trim());
  }, [dryRunPort]);

  const dryRunDecision = useMemo(
    () =>
      resolveTarget(
        parsedAllowlist,
        dryRunNormalizedHost,
        dryRunPortNum,
        DEFAULT_DNS_MAP,
      ),
    [parsedAllowlist, dryRunNormalizedHost, dryRunPortNum],
  );

  const dryRunMockDnsRecords = useMemo(() => {
    const key = dryRunNormalizedHost.toLowerCase().replace(/\.$/, "");
    return DEFAULT_DNS_MAP[key];
  }, [dryRunNormalizedHost]);

  function applyPreset(preset: ScenarioPreset) {
    setActivePreset(preset.id);
    setDialTimeoutMs(preset.dialTimeoutMs);
    setReplicas(cloneReplicas(preset.replicas));
    setBaseRequests(cloneRequests(preset.requests));
    setInjectDnsHang(preset.injectDnsHang);
    setInjectMultiIpBlackhole(preset.injectMultiIpBlackhole);
    if (preset.dryRunHost !== undefined) {
      setDryRunHost(preset.dryRunHost);
    }
    if (preset.dryRunPort !== undefined) {
      setDryRunPort(preset.dryRunPort);
    }
  }

  function updateReplica(
    replicaId: string,
    patch: Partial<ConnectorReplica>,
  ) {
    setReplicas((prev) =>
      prev.map((replica) =>
        replica.id === replicaId ? { ...replica, ...patch } : replica,
      ),
    );
  }

  function resetCurrentFleet() {
    const preset = SCENARIO_PRESETS.find((item) => item.id === activePreset);
    setReplicas(cloneReplicas(preset ? preset.replicas : DEFAULT_REPLICAS));
  }

  const activePrometheusText =
    metricsMode === "patched"
      ? patchedReport.prometheusText
      : upstreamReport.prometheusText;

  async function handleCopyMetrics() {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(activePrometheusText);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = activePrometheusText;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "absolute";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedMetrics(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMetrics(false);
      }, 1800);
    } catch {
      setCopiedMetrics(false);
    }
  }

  const activeDiffText =
    diffTab === "hub"
      ? GO_PATCH_DIFFS.hubFailover
      : GO_PATCH_DIFFS.connectorDialBudget;

  const totalStreams = patchedReport.summary.total;
  const successDelta =
    patchedReport.summary.succeeded - upstreamReport.summary.succeeded;

  return (
    <div className="stack">
      {/* 1. Top Intro & One-Click Scenario Presets */}
      <section className="page-intro" style={{ marginBottom: 0 }}>
        <div>
          <h2>
            <code>edge-connector</code> Multi-Replica Failover, Dial-Budget &amp;
            Allowlist Lab
          </h2>
          <p>
            Interactive verification of two production bugs in{" "}
            <code>Instalily/edge-connector@93e1056</code>:{" "}
            <code>Hub.open</code> stops retrying on replica-local{" "}
            <code>ErrBusy</code> / <code>ErrDialFailed</code> refusals, and{" "}
            <code>Connector.serve</code> / <code>dial</code> leave CIDR-fallback
            DNS lookups unbounded while multiplying{" "}
            <code>limits.dial_timeout</code> across every resolved IP.
          </p>
        </div>
        <div className="row" role="group" aria-label="Scenario presets">
          {SCENARIO_PRESETS.map((preset) => {
            const isActive = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`chip${isActive ? " active" : ""}`}
                aria-pressed={isActive}
                onClick={() => applyPreset(preset)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Side-by-Side Comparison KPI Strip */}
      <section className="grid-4" aria-label="Upstream vs Patched comparison metrics">
        <div className="stat-card">
          <div className="stat-label">Streams Succeeded</div>
          <div
            className="stat-value"
            style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}
          >
            <span
              style={{
                color:
                  upstreamReport.summary.succeeded < patchedReport.summary.succeeded
                    ? "var(--warn)"
                    : "var(--ink-secondary)",
              }}
              title="Upstream 93e1056"
            >
              {upstreamReport.summary.succeeded}/{totalStreams}
            </span>
            <span style={{ fontSize: 13, color: "var(--ink-muted)", fontWeight: 500 }}>
              vs
            </span>
            <span
              style={{
                color:
                  patchedReport.summary.succeeded > 0 ? "var(--ok)" : "var(--ink)",
              }}
              title="Patched"
            >
              {patchedReport.summary.succeeded}/{totalStreams}
            </span>
          </div>
          <div className="stat-detail">
            Upstream <code>93e1056</code> vs Patched
            {successDelta > 0 ? ` (+${successDelta} rescued)` : ""}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Busy Replica Drops</div>
          <div
            className="stat-value"
            style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}
          >
            <span
              style={{
                color:
                  upstreamReport.summary.busyDrops > 0 ? "var(--err)" : "var(--ok)",
              }}
              title="Upstream 93e1056"
            >
              {upstreamReport.summary.busyDrops}
            </span>
            <span style={{ fontSize: 13, color: "var(--ink-muted)", fontWeight: 500 }}>
              vs
            </span>
            <span
              style={{
                color:
                  patchedReport.summary.busyDrops === 0 ? "var(--ok)" : "var(--err)",
              }}
              title="Patched"
            >
              {patchedReport.summary.busyDrops}
            </span>
          </div>
          <div className="stat-detail">
            Upstream stops on <code>ErrBusy</code>; patched fails over
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Failover Recoveries</div>
          <div
            className="stat-value"
            style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}
          >
            <span style={{ color: "var(--ink-muted)" }}>
              {upstreamReport.summary.failoverRecoveries}
            </span>
            <span style={{ fontSize: 13, color: "var(--ink-muted)", fontWeight: 500 }}>
              vs
            </span>
            <span
              style={{
                color:
                  patchedReport.summary.failoverRecoveries > 0
                    ? "var(--ok)"
                    : "var(--ink-secondary)",
              }}
            >
              +{patchedReport.summary.failoverRecoveries}
            </span>
          </div>
          <div className="stat-detail">
            Streams saved by trying next healthy connector tunnel
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">DialTimeout Violations</div>
          <div
            className="stat-value"
            style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}
          >
            <span
              style={{
                color:
                  upstreamReport.summary.timeoutViolations > 0
                    ? "var(--err)"
                    : "var(--ok)",
              }}
            >
              {upstreamReport.summary.timeoutViolations}
            </span>
            <span style={{ fontSize: 13, color: "var(--ink-muted)", fontWeight: 500 }}>
              vs
            </span>
            <span
              style={{
                color:
                  patchedReport.summary.timeoutViolations === 0
                    ? "var(--ok)"
                    : "var(--err)",
              }}
            >
              {patchedReport.summary.timeoutViolations}
            </span>
          </div>
          <div className="stat-detail">
            Attempts exceeding <code>{dialTimeoutMs}ms</code> single-replica cap
          </div>
        </div>
      </section>

      {/* 3. Interactive Controls + Live Simulation & Patch Analysis */}
      <section className="grid-sidebar">
        {/* Left Column: Interactive Controls */}
        <aside className="card stack" style={{ gap: 14 }}>
          {/* DialTimeout Slider */}
          <div>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <label
                htmlFor="dial-timeout-slider"
                className="field-label"
                style={{ marginBottom: 0 }}
              >
                <code>limits.dial_timeout</code>
              </label>
              <span className="badge badge-accent mono">{dialTimeoutMs}ms</span>
            </div>
            <input
              id="dial-timeout-slider"
              type="range"
              min={250}
              max={2500}
              step={50}
              value={dialTimeoutMs}
              onChange={(e) => setDialTimeoutMs(Number(e.target.value))}
              style={{ width: "100%", accentColor: "var(--accent)" }}
            />
            <div
              className="row-between mono"
              style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 2 }}
            >
              <span>250ms</span>
              <span>1000ms default</span>
              <span>2500ms</span>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: 0 }} />

          {/* Replica Fleet Controls */}
          <div>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div>
                <h3 className="card-title">Replica Fleet Controls</h3>
                <p className="card-sub" style={{ marginBottom: 0 }}>
                  Round-robin candidates prefer non-draining replicas first.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={resetCurrentFleet}
              >
                Reset
              </button>
            </div>

            <div className="stack" style={{ gap: 8 }}>
              {replicas.map((replica) => {
                const isSaturated = replica.activeStreams >= replica.maxStreams;
                const isDraining = Boolean(replica.draining);
                const hasDialErr = Boolean(replica.localDialError);

                return (
                  <div key={replica.id} className="card-subtle">
                    <div className="row-between" style={{ marginBottom: 6 }}>
                      <span
                        className="mono"
                        style={{ fontSize: 12, fontWeight: 700 }}
                      >
                        {replica.id}
                      </span>
                      <div className="row" style={{ gap: 4 }}>
                        {isSaturated ? (
                          <span className="badge badge-err">BUSY</span>
                        ) : hasDialErr ? (
                          <span className="badge badge-err">DIAL ERR</span>
                        ) : isDraining ? (
                          <span className="badge badge-warn">DRAIN</span>
                        ) : (
                          <span className="badge badge-ok">READY</span>
                        )}
                      </div>
                    </div>

                    <div className="row-between" style={{ marginBottom: 3 }}>
                      <label
                        htmlFor={`replica-streams-${replica.id}`}
                        style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}
                      >
                        Streams
                      </label>
                      <span
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          color: isSaturated ? "var(--err)" : "var(--ink)",
                          fontWeight: isSaturated ? 700 : 500,
                        }}
                      >
                        {replica.activeStreams} / {replica.maxStreams}
                      </span>
                    </div>
                    <input
                      id={`replica-streams-${replica.id}`}
                      type="range"
                      min={0}
                      max={replica.maxStreams}
                      step={1}
                      value={replica.activeStreams}
                      onChange={(e) =>
                        updateReplica(replica.id, {
                          activeStreams: Number(e.target.value),
                        })
                      }
                      style={{
                        width: "100%",
                        accentColor: isSaturated ? "var(--err)" : "var(--accent)",
                      }}
                    />

                    <div
                      className="row-between"
                      style={{ marginTop: 6, gap: 6 }}
                    >
                      <div className="row" style={{ gap: 10 }}>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            fontSize: 11.5,
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isDraining}
                            onChange={(e) =>
                              updateReplica(replica.id, {
                                draining: e.target.checked,
                              })
                            }
                          />
                          Draining
                        </label>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            fontSize: 11.5,
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={hasDialErr}
                            onChange={(e) =>
                              updateReplica(replica.id, {
                                localDialError: e.target.checked,
                              })
                            }
                          />
                          Local Dial Error
                        </label>
                      </div>

                      <div className="row" style={{ gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: "2px 6px", fontSize: 11 }}
                          onClick={() =>
                            updateReplica(replica.id, {
                              activeStreams: isSaturated ? 16 : replica.maxStreams,
                            })
                          }
                        >
                          {isSaturated ? "Free" : "Saturate"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: "2px 6px", fontSize: 11 }}
                          onClick={() =>
                            updateReplica(replica.id, { draining: !isDraining })
                          }
                        >
                          {isDraining ? "Undrain" : "Drain"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: 0 }} />

          {/* Toggleable Fault Injectors */}
          <div>
            <h3 className="card-title">Fault Injectors</h3>
            <p className="card-sub" style={{ marginBottom: 8 }}>
              Exercise unbounded CIDR DNS and per-IP dial timeout multiplication.
            </p>
            <div className="stack" style={{ gap: 8 }}>
              <label
                className="card-subtle"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  cursor: "pointer",
                  padding: "9px 10px",
                }}
              >
                <input
                  type="checkbox"
                  checked={injectDnsHang}
                  onChange={(e) => setInjectDnsHang(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span style={{ fontSize: 12.5 }}>
                  Inject <strong>4500ms DNS hang</strong> on{" "}
                  <code>slow-erp.internal</code>
                </span>
              </label>

              <label
                className="card-subtle"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  cursor: "pointer",
                  padding: "9px 10px",
                }}
              >
                <input
                  type="checkbox"
                  checked={injectMultiIpBlackhole}
                  onChange={(e) => setInjectMultiIpBlackhole(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span style={{ fontSize: 12.5 }}>
                  Inject <strong>3-IP blackhole</strong> on{" "}
                  <code>blackhole-db.internal</code>
                </span>
              </label>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: 0 }} />

          {/* Allowlist Dry-Run Verifier */}
          <div>
            <div className="row-between" style={{ marginBottom: 4 }}>
              <h3 className="card-title" style={{ marginBottom: 0 }}>
                Allowlist Dry-Run Verifier
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: "2px 7px", fontSize: 11 }}
                onClick={() => setShowRules((v) => !v)}
              >
                {showRules ? "Hide Rules" : `Rules (${formattedRules.length})`}
              </button>
            </div>
            <p className="card-sub" style={{ marginBottom: 8 }}>
              Tests Go <code>internal/allowlist</code> parity, IPv4-mapped IPv6
              unmapping, and DNS non-disclosure.
            </p>

            {showRules && (
              <pre
                className="code-block"
                style={{ fontSize: 11, padding: "8px 10px", marginBottom: 10 }}
              >
                {formattedRules.join("\n")}
              </pre>
            )}

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) 82px",
                gap: 8,
                marginBottom: 8,
              }}
            >
              <div>
                <label htmlFor="allowlist-host" className="field-label">
                  Target Host / IP
                </label>
                <input
                  id="allowlist-host"
                  type="text"
                  className="input mono"
                  style={{ fontSize: 12 }}
                  value={dryRunHost}
                  onChange={(e) => setDryRunHost(e.target.value)}
                  placeholder="metadata.local"
                />
              </div>
              <div>
                <label htmlFor="allowlist-port" className="field-label">
                  Port
                </label>
                <input
                  id="allowlist-port"
                  type="text"
                  inputMode="numeric"
                  className="input mono"
                  style={{ fontSize: 12 }}
                  value={dryRunPort}
                  onChange={(e) => setDryRunPort(e.target.value)}
                  placeholder="5432"
                />
              </div>
            </div>

            <div className="row" style={{ gap: 5, marginBottom: 10 }}>
              {ALLOWLIST_QUICK_CHIPS.map((chip) => {
                const isSelected =
                  dryRunNormalizedHost.toLowerCase() === chip.host.toLowerCase() &&
                  dryRunPort.trim() === chip.port;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    className={`chip mono${isSelected ? " active" : ""}`}
                    aria-pressed={isSelected}
                    style={{ fontSize: 11, padding: "3px 8px" }}
                    onClick={() => {
                      setDryRunHost(chip.host);
                      setDryRunPort(chip.port);
                    }}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {/* Hub-Visible vs Local Customer Audit Log Split */}
            <div className="stack" style={{ gap: 8 }}>
              <div
                className={
                  dryRunDecision.allowed ? "banner banner-ok" : "banner banner-err"
                }
              >
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <strong style={{ fontSize: 12 }}>Hub-Visible Response</strong>
                  <span
                    className={
                      dryRunDecision.allowed
                        ? "badge badge-ok mono"
                        : "badge badge-err mono"
                    }
                  >
                    {dryRunDecision.code}
                  </span>
                </div>
                <div style={{ fontSize: 12 }}>
                  {dryRunDecision.allowed ? (
                    <>
                      Stream accepted (<code>protocol.OK</code>); dialing{" "}
                      <code>{dryRunDecision.dialTargets.join(", ")}</code>.
                    </>
                  ) : (
                    <>
                      Coarse refusal <code>protocol.ErrDenied (&quot;denied&quot;)</code>{" "}
                      only — hub cannot distinguish NXDOMAIN, SSRF IP, or port
                      mismatch.
                    </>
                  )}
                </div>
              </div>

              <div className="card-subtle">
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <strong style={{ fontSize: 12 }}>
                    Local Customer Audit Log (stdout)
                  </strong>
                  <span className="badge mono" style={{ fontSize: 10.5 }}>
                    {dryRunDecision.dnsLookupPerformed ? "CIDR DNS lookup" : "no DNS"}
                  </span>
                </div>
                <div
                  className="mono"
                  style={{
                    fontSize: 11.5,
                    color: "var(--ink)",
                    wordBreak: "break-word",
                  }}
                >
                  {dryRunDecision.localLogDetail}
                </div>
                {dryRunDecision.dnsLookupPerformed && (
                  <div
                    className="mono"
                    style={{
                      fontSize: 11,
                      color: "var(--ink-muted)",
                      marginTop: 5,
                    }}
                  >
                    DNS record:{" "}
                    {dryRunMockDnsRecords && dryRunMockDnsRecords.length > 0
                      ? dryRunMockDnsRecords.join(", ")
                      : "NXDOMAIN (no record)"}
                    {dryRunDecision.matchedRule
                      ? ` | rule: ${dryRunDecision.matchedRule}`
                      : ""}
                  </div>
                )}
                {!dryRunDecision.allowed && dryRunDecision.dnsLookupPerformed && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "var(--ink-secondary)",
                      marginTop: 6,
                      paddingTop: 6,
                      borderTop: "1px dashed var(--border-strong)",
                    }}
                  >
                    <strong>DNS Non-Disclosure:</strong> Both{" "}
                    <code>missing.internal</code> (NXDOMAIN) and{" "}
                    <code>metadata.local</code> (<code>169.254.169.254</code>)
                    return identical <code>&quot;denied&quot;</code> to the hub;
                    only local connector logs record the resolution detail.
                  </div>
                )}
              </div>
            </div>
          </div>
        </aside>

        {/* Right Column: Trace Table, Live Prometheus Metrics, Surgical Go Diffs */}
        <div className="stack">
          {/* Side-by-Side Stream Execution Trace Table */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <div>
                <h3 className="card-title">Stream Execution Trace</h3>
                <p className="card-sub" style={{ marginBottom: 0 }}>
                  Live round-robin replay across{" "}
                  <code>{replicas.length}</code> connector replicas with{" "}
                  <code>dial_timeout={dialTimeoutMs}ms</code>.
                </p>
              </div>
              <div className="row" role="group" aria-label="Trace view mode">
                {(
                  [
                    { id: "diff", label: "Side-by-Side Diff" },
                    { id: "patched", label: "Patched Only" },
                    { id: "upstream", label: "Upstream 93e1056 Only" },
                  ] as const
                ).map((modeOption) => (
                  <button
                    key={modeOption.id}
                    type="button"
                    className={`chip${traceViewMode === modeOption.id ? " active" : ""}`}
                    aria-pressed={traceViewMode === modeOption.id}
                    onClick={() => setTraceViewMode(modeOption.id)}
                  >
                    {modeOption.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Request</th>
                    {traceViewMode !== "patched" && <th>Upstream 93e1056</th>}
                    {traceViewMode !== "upstream" && <th>Patched</th>}
                    <th>
                      {traceViewMode === "diff"
                        ? "Elapsed & Verdict"
                        : "Elapsed & Telemetry"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeRequests.map((req, idx) => {
                    const upstream = upstreamReport.outcomes[idx];
                    const patched = patchedReport.outcomes[idx];
                    if (!upstream || !patched) {
                      return null;
                    }

                    const upstreamViolated = violatedReplicaDialBudget(
                      upstream,
                      dialTimeoutMs,
                    );
                    const patchedViolated = violatedReplicaDialBudget(
                      patched,
                      dialTimeoutMs,
                    );

                    const isFailoverRecovered =
                      patched.status === "ok" && patched.attempts.length > 1;
                    const isBusyDrop =
                      upstream.status === "refused" &&
                      upstream.refusalCode === "busy";
                    const isBudgetFixed = upstreamViolated && !patchedViolated;
                    const isDeniedFinal =
                      upstream.status === "refused" &&
                      upstream.refusalCode === "denied" &&
                      patched.status === "refused" &&
                      patched.refusalCode === "denied" &&
                      patched.attempts.length === 1;

                    const singleOutcome =
                      traceViewMode === "upstream" ? upstream : patched;

                    return (
                      <tr key={`${req.id}-${idx}`}>
                        <td style={{ minWidth: 180 }}>
                          <div className="row" style={{ gap: 6, marginBottom: 3 }}>
                            <span className="badge badge-info mono">
                              {req.endpoint}
                            </span>
                            <span
                              className="mono"
                              style={{ fontSize: 11, color: "var(--ink-muted)" }}
                            >
                              #{idx + 1}
                            </span>
                          </div>
                          <div
                            className="mono"
                            style={{ fontWeight: 600, fontSize: 12, wordBreak: "break-all" }}
                          >
                            {req.target}
                          </div>
                          <div
                            className="mono"
                            style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 2 }}
                          >
                            {req.id}
                          </div>
                        </td>

                        {traceViewMode !== "patched" && (
                          <td style={{ minWidth: 210 }}>
                            <div className="row" style={{ gap: 6 }}>
                              <span className={`${statusBadgeClass(upstream)} mono`}>
                                {upstream.status === "ok"
                                  ? "ok"
                                  : upstream.refusalCode ?? "refused"}
                              </span>
                              <span
                                className="mono"
                                style={{
                                  fontSize: 11.5,
                                  color: upstreamViolated
                                    ? "var(--err)"
                                    : "var(--ink-secondary)",
                                  fontWeight: upstreamViolated ? 700 : 500,
                                }}
                              >
                                {upstream.totalElapsedMs}ms
                              </span>
                              {upstreamViolated && (
                                <span className="badge badge-err">
                                  &gt;{dialTimeoutMs}ms
                                </span>
                              )}
                            </div>
                            {renderHopTrace(upstream.attempts)}
                          </td>
                        )}

                        {traceViewMode !== "upstream" && (
                          <td style={{ minWidth: 210 }}>
                            <div className="row" style={{ gap: 6 }}>
                              <span className={`${statusBadgeClass(patched)} mono`}>
                                {patched.status === "ok"
                                  ? "ok"
                                  : patched.refusalCode ?? "refused"}
                              </span>
                              <span
                                className="mono"
                                style={{
                                  fontSize: 11.5,
                                  color: patchedViolated
                                    ? "var(--err)"
                                    : "var(--ink-secondary)",
                                  fontWeight: patchedViolated ? 700 : 500,
                                }}
                              >
                                {patched.totalElapsedMs}ms
                              </span>
                              {patched.servedBy && (
                                <span
                                  className="mono"
                                  style={{ fontSize: 11, color: "var(--ink-muted)" }}
                                >
                                  via {patched.servedBy}
                                </span>
                              )}
                            </div>
                            {renderHopTrace(patched.attempts)}
                          </td>
                        )}

                        <td style={{ minWidth: 165 }}>
                          {traceViewMode === "diff" ? (
                            <div className="stack" style={{ gap: 5 }}>
                              <div
                                className="mono"
                                style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}
                              >
                                {upstream.totalElapsedMs}ms → {patched.totalElapsedMs}ms
                              </div>
                              <div className="row" style={{ gap: 4 }}>
                                {isFailoverRecovered && (
                                  <span className="badge badge-ok">
                                    FAILOVER RECOVERED
                                  </span>
                                )}
                                {isBusyDrop && (
                                  <span className="badge badge-err">BUSY DROP</span>
                                )}
                                {isBudgetFixed && (
                                  <span className="badge badge-info">
                                    BUDGET FIXED
                                  </span>
                                )}
                                {isDeniedFinal && (
                                  <span className="badge badge-warn">
                                    DENIED FINAL
                                  </span>
                                )}
                                {!isFailoverRecovered &&
                                  !isBusyDrop &&
                                  !isBudgetFixed &&
                                  !isDeniedFinal && (
                                    <span className="badge">PARITY</span>
                                  )}
                              </div>
                            </div>
                          ) : (
                            <div className="stack" style={{ gap: 4 }}>
                              <div className="mono" style={{ fontSize: 12 }}>
                                {singleOutcome.totalElapsedMs}ms
                              </div>
                              <div
                                className="mono"
                                style={{ fontSize: 11, color: "var(--ink-muted)" }}
                              >
                                {singleOutcome.status === "ok"
                                  ? `↑${formatBytesCompact(singleOutcome.bytesToTarget)} ↓${formatBytesCompact(singleOutcome.bytesFromTarget)}`
                                  : `0 B proxied`}
                              </div>
                              <div className="row" style={{ gap: 4 }}>
                                {traceViewMode === "patched" && isFailoverRecovered && (
                                  <span className="badge badge-ok">
                                    FAILOVER RECOVERED
                                  </span>
                                )}
                                {traceViewMode === "upstream" && isBusyDrop && (
                                  <span className="badge badge-err">BUSY DROP</span>
                                )}
                                {traceViewMode === "patched" && isBudgetFixed && (
                                  <span className="badge badge-info">
                                    BUDGET FIXED
                                  </span>
                                )}
                                {isDeniedFinal && (
                                  <span className="badge badge-warn">
                                    DENIED FINAL
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Live Prometheus /metrics Exposition Card */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <div>
                <div className="row" style={{ gap: 8, marginBottom: 3 }}>
                  <h3 className="card-title" style={{ marginBottom: 0 }}>
                    Live Prometheus <code>/metrics</code> Exposition
                  </h3>
                  <span className="badge badge-accent">
                    README.md MVP Gap Addressed
                  </span>
                </div>
                <p className="card-sub" style={{ marginBottom: 0 }}>
                  Live scrape output rendered from the active simulation state —
                  tracks tunnel gauges, failover recoveries, coarse refusals, and
                  proxied bytes.
                </p>
              </div>

              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`chip${metricsMode === "patched" ? " active" : ""}`}
                  aria-pressed={metricsMode === "patched"}
                  onClick={() => setMetricsMode("patched")}
                >
                  Patched
                </button>
                <button
                  type="button"
                  className={`chip${metricsMode === "upstream" ? " active" : ""}`}
                  aria-pressed={metricsMode === "upstream"}
                  onClick={() => setMetricsMode("upstream")}
                >
                  Upstream 93e1056
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleCopyMetrics}
                >
                  {copiedMetrics ? "Copied!" : "Copy /metrics"}
                </button>
              </div>
            </div>

            <pre
              className="code-block"
              style={{ maxHeight: 260, overflowY: "auto" }}
            >
              {activePrometheusText}
            </pre>
          </section>

          {/* Exact Surgical Go Patch Diff Viewer */}
          <section className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <div>
                <h3 className="card-title">Exact Surgical Go Patch Diffs</h3>
                <p className="card-sub" style={{ marginBottom: 0 }}>
                  Minimal patches against{" "}
                  <code>Instalily/edge-connector@93e1056</code> keeping wire
                  protocol and coarse refusal semantics intact.
                </p>
              </div>

              <div className="row" role="tablist" aria-label="Go patch files">
                <button
                  type="button"
                  role="tab"
                  aria-selected={diffTab === "hub"}
                  className={`chip${diffTab === "hub" ? " active" : ""}`}
                  onClick={() => setDiffTab("hub")}
                >
                  <code>internal/hub/hub.go</code> (Failover)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={diffTab === "connector"}
                  className={`chip${diffTab === "connector" ? " active" : ""}`}
                  onClick={() => setDiffTab("connector")}
                >
                  <code>internal/connector/connector.go</code> (DialTimeout)
                </button>
              </div>
            </div>

            <pre className="code-block" style={{ padding: "10px 6px" }}>
              {activeDiffText.split("\n").map((line, index) => (
                <span key={`${diffTab}-${index}`} className={diffLineClass(line)}>
                  {line}
                </span>
              ))}
            </pre>
          </section>
        </div>
      </section>
    </div>
  );
}
