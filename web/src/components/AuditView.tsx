interface TestedSurface {
  name: string;
  scope: string;
  summary: string;
  tag: string;
}

interface AuditFinding {
  target: string;
  location: string;
  severity: "Bug Fix" | "MVP Gap" | "UX / Surface" | "Extension";
  badgeClass: string;
  finding: string;
  evidence: string;
}

const TESTED_SURFACES: readonly TestedSurface[] = [
  {
    name: "www.instalily.ai",
    scope: "Ask Lily live streaming chat & #northfield-roofing Room",
    summary:
      "Tested live Ask Lily concierge streaming responses, floating widget DOM behavior, and the #northfield-roofing multi-agent Room narrative featuring the Skeptic agent.",
    tag: "Web Surface",
  },
  {
    name: "www.instalily.ai/lily-for-sales/win",
    scope: "7-Exception MRO RFQ Simulator",
    summary:
      "Walked through the Acme Fabrication 200-line MRO RFQ interactive toggle showcase (handwritten shorthand, competitor SKU, non-stock gearbox, Friday dock, margin floor, parent-account claim, bulk lines).",
    tag: "Product Demo",
  },
  {
    name: "sdc.instalily.ai",
    scope: "Small Data Center Microsite",
    summary:
      "Reviewed InstaLILY's on-premise / customer-side Small Data Center deployment model and network isolation boundary.",
    tag: "Architecture",
  },
  {
    name: "Instalily/edge-connector@93e1056",
    scope: "Go mTLS + yamux Outbound Tunnel Hub & Connector",
    summary:
      "Audited hub failover, connector allowlist/CIDR resolution, dial timeout propagation, concurrency limits, and observability in upstream Go source.",
    tag: "Open Source Go",
  },
  {
    name: "Instalily/lily-pr-demo",
    scope: "Public PR Workflow Demo Repository",
    summary:
      "Reviewed public repository structure, agent workflow conventions, and verification practices.",
    tag: "Open Source Repo",
  },
  {
    name: "build-the-environment-optimize-the-harness",
    scope: "July 2026 Technical Monograph",
    summary:
      "Implemented the monograph's Rollback-Contract evaluation discipline and Null-Band paired bootstrap methodology in Tab 02.",
    tag: "Monograph",
  },
];

const AUDIT_FINDINGS: readonly AuditFinding[] = [
  {
    target: "Instalily/edge-connector",
    location: "internal/hub/hub.go:311-324",
    severity: "Bug Fix",
    badgeClass: "badge-err",
    finding:
      "Hub.open treats every *RefusedError as final and short-circuits on replica-local ErrBusy and ErrDialFailed instead of failing over to healthy connector replicas.",
    evidence:
      "Patched to fail fast only on policy/syntax refusals (ErrDenied, ErrBadRequest) while failing over on replica-local ErrBusy & ErrDialFailed. Verified via scripts/verify-edge-connector-patch.sh with Go test TestHubFailoverOnBusyConnector (-race).",
  },
  {
    target: "Instalily/edge-connector",
    location: "internal/connector/connector.go:361,397-405",
    severity: "Bug Fix",
    badgeClass: "badge-err",
    finding:
      "allow.Resolve receives the unbounded stream lifetime ctx rather than a bounded timeout, and dial creates a fresh DialTimeout per resolved IP instead of sharing one budget.",
    evidence:
      "Patched to wrap allow.Resolve and dial in a single shared context.WithTimeout(ctx, DialTimeout) budget. Verified via scripts/verify-edge-connector-patch.sh with Go test TestResolveRespectsDialTimeout (-race).",
  },
  {
    target: "Instalily/edge-connector",
    location: "README.md:361-362",
    severity: "MVP Gap",
    badgeClass: "badge-warn",
    finding:
      "Documented MVP observability gap: connector and hub emit JSON structured logs to stdout only, with no Prometheus metrics endpoint yet.",
    evidence:
      "Acknowledged directly in upstream README.md:361-362; Tab 01 renders a concrete Prometheus exposition preview covering active tunnels, failover recoveries, coarse refusals, and proxied byte counters.",
  },
  {
    target: "www.instalily.ai",
    location: "DOM .yXgF7W_chat & Ask Lily Concierge",
    severity: "UX / Surface",
    badgeClass: "badge-info",
    finding:
      "Two .yXgF7W_chat floating chat widgets were mounted simultaneously at coordinates (1580, 964). In live queries, the Ask Lily concierge did not index Instalily/edge-connector or explain the Skeptic agent pattern highlighted on #northfield-roofing.",
    evidence:
      "Observed during live browser inspection on December 21, 2026 while testing Ask Lily streaming responses against public InstaLILY technical documentation and repositories.",
  },
  {
    target: "www.instalily.ai/lily-for-sales/win",
    location: "Quote-to-Win 7-Exception Simulator",
    severity: "Extension",
    badgeClass: "badge-accent",
    finding:
      "Public page demonstrates the 7 industrial MRO RFQ exceptions via static toggles rather than an interactive multi-agent state machine.",
    evidence:
      "Extended in Tab 03 into an editable 6-agent Room (Account, Product, Pricing, Stock & Logistics, Skeptic, Control Gateway) backed by an append-only Company Brain ledger and live edge-connector allowlist dispatch verification.",
  },
];

export function AuditView() {
  return (
    <div className="stack">
      <section className="page-intro">
        <div>
          <h2>Field Audit Notes &amp; Honest Limits</h2>
          <p>
            Respectful, concrete engineering notes from hands-on testing of
            InstaLILY&apos;s public web surfaces, open-source Go tunnel code,
            and July 2026 evaluation monograph.
          </p>
        </div>
        <div className="row">
          <span className="badge badge-accent">Audit Date: December 21, 2026</span>
          <span className="badge mono">edge-connector@93e1056</span>
        </div>
      </section>

      {/* 1. Hands-On Surfaces Tested */}
      <section className="card">
        <div className="row-between" style={{ marginBottom: 4 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            1. Hands-On Surfaces Tested
          </h3>
          <span className="badge">{TESTED_SURFACES.length} surfaces reviewed</span>
        </div>
        <p className="card-sub">
          Every module in <code>edge-verify</code> maps directly to artifacts
          inspected firsthand on December 21, 2026.
        </p>

        <div className="grid-3">
          {TESTED_SURFACES.map((surface) => (
            <div key={surface.name} className="card-subtle">
              <div className="row-between" style={{ marginBottom: 6 }}>
                <strong className="mono" style={{ fontSize: 12.5 }}>
                  {surface.name}
                </strong>
                <span className="badge">{surface.tag}</span>
              </div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--accent)",
                  marginBottom: 4,
                }}
              >
                {surface.scope}
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: 12.5,
                  color: "var(--ink-secondary)",
                }}
              >
                {surface.summary}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Concrete Findings & Evidence Table */}
      <section className="card">
        <div className="row-between" style={{ marginBottom: 4 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            2. Concrete Findings &amp; Evidence
          </h3>
          <span className="badge badge-ok">
            Go Patches Verified with go test -race ./...
          </span>
        </div>
        <p className="card-sub">
          Exact file lines, observed behaviors, and reproducible test cases
          underlying this workbench.
        </p>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Surface / Target</th>
                <th>Location</th>
                <th>Category</th>
                <th>Concrete Observation</th>
                <th>Verification / Workbench Follow-Up</th>
              </tr>
            </thead>
            <tbody>
              {AUDIT_FINDINGS.map((item) => (
                <tr key={`${item.target}-${item.location}`}>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                    <code>{item.target}</code>
                  </td>
                  <td className="mono" style={{ whiteSpace: "nowrap" }}>
                    {item.location}
                  </td>
                  <td>
                    <span className={`badge ${item.badgeClass}`}>
                      {item.severity}
                    </span>
                  </td>
                  <td>{item.finding}</td>
                  <td style={{ color: "var(--ink-secondary)" }}>
                    {item.evidence}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Honest Limits Card */}
      <section className="card">
        <div className="row-between" style={{ marginBottom: 4 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            3. Honest Limits: Real Go Tests vs. Deterministic Browser Simulation
          </h3>
          <span className="badge badge-info">Scope Transparency</span>
        </div>
        <p className="card-sub">
          Clear boundary between compiled Go patches tested against upstream
          code and deterministic browser-side models built for interactive
          inspection.
        </p>

        <div className="grid-2" style={{ marginBottom: 14 }}>
          <div className="card-subtle">
            <div className="row-between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: 13 }}>
                Runs Against Real Go Code (go test -race ./...)
              </strong>
              <span className="badge badge-ok">Go 1.27 · -race</span>
            </div>
            <ul
              style={{
                margin: 0,
                paddingLeft: 18,
                fontSize: 12.5,
                color: "var(--ink-secondary)",
              }}
            >
              <li>
                Direct patches applied cleanly onto{" "}
                <code>Instalily/edge-connector@93e1056</code> (
                <code>internal/hub/hub.go</code> and{" "}
                <code>internal/connector/connector.go</code>).
              </li>
              <li>
                Full upstream Go suite plus regression tests{" "}
                <code>TestHubFailoverOnBusyConnector</code> and{" "}
                <code>TestResolveRespectsDialTimeout</code> executed under{" "}
                <code>go test -race ./...</code>.
              </li>
            </ul>
          </div>

          <div className="card-subtle">
            <div className="row-between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: 13 }}>
                Runs Deterministically in TypeScript in the Browser
              </strong>
              <span className="badge badge-accent">Zero Backend / Pure TS</span>
            </div>
            <ul
              style={{
                margin: 0,
                paddingLeft: 18,
                fontSize: 12.5,
                color: "var(--ink-secondary)",
              }}
            >
              <li>
                Pure TypeScript port of <code>edge-connector</code>&apos;s
                allowlist, CIDR, and IPv4-mapped IPv6 unmapping logic alongside
                the multi-replica tunnel simulator.
              </li>
              <li>
                10,000-resample paired bootstrapper for Null-Band &amp;
                Rollback-Contract evaluation (Tab 02) and the 6-agent Lily Room
                + append-only Company Brain scenarios (Tab 03).
              </li>
            </ul>
          </div>
        </div>

        <div className="banner banner-info">
          <strong>Why this matters:</strong> A self-contained static workbench
          can verify transport primitives, statistical harnesses, and control
          invariants cleanly, but it does not substitute for live enterprise ERP
          connectors (SAP, Epicor Prophet 21, RentalMan), real customer schemas,
          messy field data, and zero-downtime production rollouts. Those real
          deployment problems are the hard engineering work Robin Zhong wants to
          tackle with the InstaLILY Toronto team.
        </div>
      </section>
    </div>
  );
}
