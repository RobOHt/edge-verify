import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALLOWLIST_ENTRIES,
  DEFAULT_DNS_MAP,
  DEFAULT_REPLICAS,
  DEFAULT_SCENARIO_REQUESTS,
  formatAllowlistRules,
  parseAllowlist,
  resolveTarget,
  runTunnelSimulation,
  type AllowlistEntry,
  type ConnectorReplica,
  type SimRequest,
} from "../src/edgeConnector";

describe("edge-connector allowlist parity (all 19 upstream allowlist_test.go vectors)", () => {
  const rules = parseAllowlist(DEFAULT_ALLOWLIST_ENTRIES);

  const vectors: Array<{
    host: string;
    port: number;
    want: string[] | null;
  }> = [
    { host: "sap-prd.corp.local", port: 3300, want: ["sap-prd.corp.local:3300"] },
    { host: "SAP-PRD.CORP.LOCAL.", port: 3300, want: ["sap-prd.corp.local:3300"] },
    { host: "sap-prd.corp.local", port: 3301, want: null },
    { host: "orders.db.corp.local", port: 5432, want: ["orders.db.corp.local:5432"] },
    { host: "a.b.db.corp.local", port: 5432, want: ["a.b.db.corp.local:5432"] },
    { host: "db.corp.local", port: 5432, want: null },
    { host: "evil-db.corp.local", port: 5432, want: null },
    { host: "10.20.3.4", port: 1433, want: ["10.20.3.4:1433"] },
    { host: "10.21.3.4", port: 1433, want: null },
    { host: "::ffff:10.20.3.4", port: 1433, want: ["10.20.3.4:1433"] },
    { host: "172.16.0.9", port: 443, want: ["172.16.0.9:443"] },
    { host: "172.16.0.10", port: 443, want: null },
    { host: "db.internal", port: 5432, want: ["10.20.1.5:5432"] },
    { host: "split.internal", port: 5432, want: ["10.20.1.6:5432"] },
    { host: "outside.internal", port: 5432, want: null },
    { host: "metadata.local", port: 5432, want: null },
    { host: "db.internal", port: 22, want: null },
    { host: "bad host", port: 5432, want: null },
    { host: "", port: 5432, want: null },
  ];

  for (const tc of vectors) {
    it(`resolves ${tc.host || "<empty>"}:${tc.port} -> ${tc.want ? tc.want.join(",") : "denied"}`, () => {
      const dec = resolveTarget(rules, tc.host, tc.port, DEFAULT_DNS_MAP);
      if (tc.want === null) {
        expect(dec.allowed).toBe(false);
        expect(dec.code).toBe("denied");
        expect(dec.dialTargets).toEqual([]);
      } else {
        expect(dec.allowed).toBe(true);
        expect(dec.code).toBe("ok");
        expect(dec.dialTargets).toEqual(tc.want);
      }
    });
  }

  it("formats rules identically to List.Rules()", () => {
    expect(formatAllowlistRules(rules)).toEqual([
      "sap-prd.corp.local ports [3300]",
      "*.db.corp.local ports [5432]",
      "10.20.0.0/16 ports [1433 5432]",
      "172.16.0.9/32 ports [443]",
    ]);
  });

  it("rejects all 9 bad entry cases from TestNewRejectsBadEntries", () => {
    const badLists: AllowlistEntry[][] = [
      [],
      [{ host: "a.local", ports: [] }],
      [{ host: "a.local", ports: [0] }],
      [{ host: "a.local", cidr: "10.0.0.0/8", ports: [1] }],
      [{ ports: [1] }],
      [{ host: "10.0.0.1", ports: [1] }],
      [{ host: "a.*.local", ports: [1] }],
      [{ host: "*", ports: [1] }],
      [{ cidr: "10.0.0.0/33", ports: [1] }],
    ];
    for (const entries of badLists) {
      expect(() => parseAllowlist(entries)).toThrow();
    }
  });

  it("enforces coarse DNS non-disclosure (missing host vs outside-CIDR host both return denied to hub)", () => {
    const cidrOnly = parseAllowlist([{ cidr: "10.20.0.0/16", ports: [5432] }]);
    const existsOutside = resolveTarget(cidrOnly, "exists.corp.local", 5432, {
      "exists.corp.local": ["192.168.7.9"],
    });
    const missing = resolveTarget(cidrOnly, "no-such-host.corp.local", 5432, {
      "exists.corp.local": ["192.168.7.9"],
    });
    expect(existsOutside.code).toBe("denied");
    expect(missing.code).toBe("denied");
    expect(missing.dnsLookupPerformed).toBe(true);
    expect(missing.localLogDetail).toContain("resolve no-such-host.corp.local");
  });

  it("rejects zoned IPv6 addresses", () => {
    const v6Rules = parseAllowlist([{ cidr: "fe80::/10", ports: [5432] }]);
    const dec = resolveTarget(v6Rules, "fe80::1%eth0", 5432, {});
    expect(dec.allowed).toBe(false);
    expect(dec.code).toBe("denied");
  });
});

describe("edge-connector multi-replica failover & shared DialTimeout simulator", () => {
  const twoReplicas: ConnectorReplica[] = [
    { id: "connector-busy", maxStreams: 2, activeStreams: 2 },
    { id: "connector-idle", maxStreams: 8, activeStreams: 0 },
  ];

  const sapRequests: SimRequest[] = [
    { id: "r1", endpoint: "sap", target: "sap-prd.corp.local:3300" },
    { id: "r2", endpoint: "sap", target: "sap-prd.corp.local:3300" },
    { id: "r3", endpoint: "sap", target: "sap-prd.corp.local:3300" },
    { id: "r4", endpoint: "sap", target: "sap-prd.corp.local:3300" },
  ];

  it("reproduces the upstream 93e1056 ErrBusy drop bug and fixes it via failover", () => {
    const upstream = runTunnelSimulation({
      mode: "upstream_93e1056",
      replicas: twoReplicas,
      requests: sapRequests,
    });
    const patched = runTunnelSimulation({
      mode: "patched",
      replicas: twoReplicas,
      requests: sapRequests,
    });

    expect(upstream.summary.busyDrops).toBe(2);
    expect(upstream.summary.failoverRecoveries).toBe(0);
    expect(upstream.summary.succeeded).toBe(2);

    expect(patched.summary.busyDrops).toBe(0);
    expect(patched.summary.failoverRecoveries).toBe(2);
    expect(patched.summary.succeeded).toBe(4);
  });

  it("keeps allowlist denied refusals final in both upstream and patched modes", () => {
    const deniedReqs: SimRequest[] = [
      { id: "ssrf", endpoint: "postgres", target: "metadata.local:5432" },
    ];
    const upstream = runTunnelSimulation({
      mode: "upstream_93e1056",
      replicas: [
        { id: "c1", maxStreams: 8, activeStreams: 0 },
        { id: "c2", maxStreams: 8, activeStreams: 0 },
      ],
      requests: deniedReqs,
    });
    const patched = runTunnelSimulation({
      mode: "patched",
      replicas: [
        { id: "c1", maxStreams: 8, activeStreams: 0 },
        { id: "c2", maxStreams: 8, activeStreams: 0 },
      ],
      requests: deniedReqs,
    });

    expect(upstream.outcomes[0]?.refusalCode).toBe("denied");
    expect(upstream.outcomes[0]?.attempts.length).toBe(1);
    expect(patched.outcomes[0]?.refusalCode).toBe("denied");
    expect(patched.outcomes[0]?.attempts.length).toBe(1);
  });

  it("bounds hanging CIDR-fallback DNS lookup under limits.dial_timeout in patched mode", () => {
    const dnsHangReq: SimRequest[] = [
      {
        id: "dns-hang",
        endpoint: "postgres",
        target: "slow-erp.internal:5432",
        dnsLatencyMs: 4500,
      },
    ];
    const idleReplica: ConnectorReplica[] = [
      { id: "c1", maxStreams: 8, activeStreams: 0 },
    ];
    const upstream = runTunnelSimulation({
      mode: "upstream_93e1056",
      replicas: idleReplica,
      requests: dnsHangReq,
      dialTimeoutMs: 1000,
    });
    const patched = runTunnelSimulation({
      mode: "patched",
      replicas: idleReplica,
      requests: dnsHangReq,
      dialTimeoutMs: 1000,
    });

    expect(upstream.summary.timeoutViolations).toBe(1);
    expect(upstream.outcomes[0]?.totalElapsedMs).toBeGreaterThan(1000);

    expect(patched.summary.timeoutViolations).toBe(0);
    expect(patched.outcomes[0]?.totalElapsedMs).toBeLessThanOrEqual(1000);
    expect(patched.outcomes[0]?.refusalCode).toBe("denied");
  });

  it("bounds multi-IP blackhole dials under one shared DialTimeout budget", () => {
    const blackholeReq: SimRequest[] = [
      {
        id: "multi-ip",
        endpoint: "postgres",
        target: "blackhole-db.internal:5432",
        dialIps: [
          { ip: "10.20.9.1", latencyMs: 1500, reachable: false },
          { ip: "10.20.9.2", latencyMs: 1500, reachable: false },
          { ip: "10.20.9.3", latencyMs: 1500, reachable: false },
        ],
      },
    ];
    const idleReplica: ConnectorReplica[] = [
      { id: "c1", maxStreams: 8, activeStreams: 0 },
    ];
    const upstream = runTunnelSimulation({
      mode: "upstream_93e1056",
      replicas: idleReplica,
      requests: blackholeReq,
      dialTimeoutMs: 1000,
    });
    const patched = runTunnelSimulation({
      mode: "patched",
      replicas: idleReplica,
      requests: blackholeReq,
      dialTimeoutMs: 1000,
    });

    expect(upstream.summary.timeoutViolations).toBe(1);
    expect(upstream.outcomes[0]?.totalElapsedMs).toBeGreaterThan(2500);

    expect(patched.summary.timeoutViolations).toBe(0);
    expect(patched.outcomes[0]?.totalElapsedMs).toBeLessThanOrEqual(1000);
    expect(patched.outcomes[0]?.refusalCode).toBe("dial_failed");
  });

  it("emits Prometheus metrics exposition covering tunnels, streams, bytes, and refusals by reason", () => {
    const report = runTunnelSimulation({
      mode: "patched",
      replicas: DEFAULT_REPLICAS,
      requests: DEFAULT_SCENARIO_REQUESTS,
    });

    expect(report.prometheusText).toContain("edge_hub_tunnels_active");
    expect(report.prometheusText).toContain("edge_hub_failover_recoveries_total");
    expect(report.prometheusText).toContain("edge_connector_streams_refused_total");
    expect(report.prometheusText).toContain('reason="denied"');
    expect(report.prometheusText).toContain("edge_connector_bytes_total");
  });
});
