# edge-verify

Multi-replica failover and shared dial-budget fixes for [`Instalily/edge-connector`](https://github.com/Instalily/edge-connector) (pinned at commit `93e1056`), paired with an interactive Rollback-Contract & Null-Band Eval Workbench and an executable Lily Room + Skeptic + Append-Only Company Brain simulator.

**Live interactive workbench:** [https://roboht.github.io/edge-verify/](https://roboht.github.io/edge-verify/)

Independent engineering prototype by Robin Zhong. Not affiliated with InstaLILY, Inc.

![edge-verify Edge Connector Lab comparing upstream 93e1056 against the patched multi-replica failover and shared DialTimeout behavior](docs/uat/01-edge-lab.png)

## Why I built this

On December 21, 2026, I walked InstaLILY's public surfaces (`instalily.ai`, the live Ask Lily streaming concierge, the `#northfield-roofing` Room, `/lily-for-sales/win`, and `sdc.instalily.ai`), read InstaLILY Engineering's July 2026 monograph (*Build the Environment, Then Optimize the Harness*), and audited all three public repositories under [`github.com/Instalily`](https://github.com/Instalily) line by line. Two concrete bugs stood out inside `Instalily/edge-connector@93e1056`:

1. **Multi-replica failover stops on replica-local `ErrBusy` and `ErrDialFailed` (`internal/hub/hub.go:311-324`).** `Hub.open` assumes every `*RefusedError` is an allowlist denial (*"A connector's refusal is final: every connector for a customer enforces the same allowlist"*). Because `Hub.request` wraps all four error codes (`denied`, `bad_request`, `busy`, `dial_failed`) in `*RefusedError`, when replica #1 hits its local `limits.max_streams` cap (`ErrBusy`), the hub immediately drops the client connection instead of failing over to an idle replica #2 in `h.candidates()`.
2. **CIDR-fallback DNS resolution ignores `limits.dial_timeout`, and multi-IP dials multiply it (`internal/connector/connector.go:361,397-405`).** `Connector.serve` passes the connector's lifetime `ctx` into `c.allow.Resolve(ctx, host, uint16(port))` so a hanging DNS lookup pins a `max_streams` slot indefinitely, and `Connector.dial` creates a fresh `DialTimeout` per resolved IP rather than sharing one total budget across resolve + dial.
3. **Documented MVP gap (`README.md:361-362`) and static website demos.** `edge-connector` logs JSON stdout only (no Prometheus exposition yet), while `/lily-for-sales/win` and `#northfield-roofing` are static scripts without editable line items, append-only Company Brain retirement controls, or live `edge-connector` allowlist verification.

## Rollback-contract Go verification (`go test -race ./...`)

Following InstaLILY's own rollback-contract invariant (*do-nothing scores 0 with a genuine behavioral failure, real fix scores 1*), [`scripts/verify-edge-connector-patch.sh`](scripts/verify-edge-connector-patch.sh) checks out `Instalily/edge-connector@93e10560aef164926a3c8a1fe0f29584d7e9072e` and was verified with `go1.27.5 linux/amd64` (full verbatim transcript in [`patches/edge-connector/VERIFICATION.md`](patches/edge-connector/VERIFICATION.md)):

- **Gate 1 (Do-Nothing Baseline = FAIL):** Applies only [`patches/edge-connector/01-regression-tests.patch`](patches/edge-connector/01-regression-tests.patch) and verifies both `TestHubFailoverOnBusyConnector` (`0.06s`, hub returns `connector refused the stream: busy` without trying replica 2) and `TestResolveRespectsDialTimeout` (`0.81s`, hanging DNS ignores `limits.dial_timeout`) fail behaviorally on upstream `93e1056`.
- **Gate 2 (Patched Oracle = PASS):** Applies [`patches/edge-connector/02-failover-and-dial-budget-fix.patch`](patches/edge-connector/02-failover-and-dial-budget-fix.patch) and verifies `gofmt`, `go vet ./...`, and the entire `go test -race ./...` suite across all 6 test packages pass cleanly (`TestHubFailoverOnBusyConnector` `0.16s`, `TestResolveRespectsDialTimeout` `0.13s`).

## What the live workbench does

1. **01 · `edge-connector` Lab:**
   - Side-by-side multi-replica tunnel simulator comparing **Upstream `93e1056`** against **Patched** across configurable replica saturation, draining, local dial errors, hanging CIDR-fallback DNS, and multi-IP blackholes.
   - Interactive **Allowlist Dry-Run Verifier** (exact TypeScript port of `internal/allowlist/allowlist.go`, tested against all 19 upstream `allowlist_test.go` vectors + 9 bad-entry rejections + coarse-error DNS non-disclosure).
   - Live **Prometheus `/metrics` Exposition** preview (`edge_hub_tunnels_active`, `edge_hub_failover_recoveries_total`, `edge_connector_streams_refused_total{reason=...}`, `edge_connector_bytes_total`) and exact surgical Go diff viewer.
2. **02 · Rollback-Contract & Null-Band Eval Workbench:**
   - **8 Automated PR Curation Gates** loaded with 4 accepted `edge-connector` tasks (`EC-01`..`EC-04`) and 4 rejected traps (`ImportError` existence-not-competence, mega-merge, umbrella UI refactor, formatting hygiene) with an editable plain-English leak detector.
   - **Live 10,000-Resample Split-Half Null-Band & Paired Bootstrap Engine** (`mulberry32` deterministic PRNG) with inline SVG histogram, Campaign 1 (Prompts: 0/3) vs Campaign 2 (Code Hooks: 2/15) replay, custom Two-Gate Promotion Tester, and held-out Codebase C 20-task cold transfer map (`8/20 -> 11/20`, `+37.5%`, `p = 0.026`).
   - **Execution-Forced Review Hook Debugger** (`A) EXECUTE`, `B) GREP, do not recall`, `C) VERDICT PASS/GAP`) across all 4 failure families (`Contract Precision`, `Scoping`, `Verification Theater`, `Genuinely Hard`).
3. **03 · Lily Room, Skeptic & Append-Only Company Brain:**
   - Executable multi-agent Rooms for **Acme Fabrication (200-line MRO RFQ on Epicor P21)**, **Northfield Roofing ($42,300 Retention Room on SAP + Salesforce)**, and **United Rentals (Field Parts & Safety Cross-Reference)**.
   - Append-only Company Brain memory ledger (`Retire`, `Restore`, `Add Lesson` — never deletes) showing how retiring an unwritten rule changes the **Skeptic** agent's challenge and gross margin live.
   - **Control Gateway** (`sales_rep` / `branch_manager` / `readonly_auditor`, global kill switch, cost redaction) wired directly into the `edge-connector` allowlist dispatch gate.
4. **04 · Field Audit Notes:**
   - Firsthand December 21, 2026 findings across `instalily.ai`, Ask Lily, `/lily-for-sales/win`, `sdc.instalily.ai`, and `Instalily/edge-connector@93e1056`, plus explicit honest limits.

## UAT screenshots

Executed end-to-end against the live GitHub Pages deployment across desktop and 390px mobile viewports (saved in [`docs/uat/`](docs/uat/)):

- `docs/uat/01-edge-lab.png` — `edge-connector` multi-replica failover comparison, allowlist dry-run verifier, and Go diff
- `docs/uat/02-eval-harness.png` — Live split-half null-band histogram, Campaign 1 vs 2 two-gate tester, and 8 PR curation gates
- `docs/uat/03-lily-room.png` — Interactive Acme 200-line RFQ / Northfield Roofing Room, Skeptic challenge, append-only Brain, and `edge-connector` dispatch
- `docs/uat/04-audit-notes.png` — Field audit notes and honest limits
- `docs/uat/05-mobile-view.png` — Responsive 390px mobile viewport check

## Honest limits

- **Real Go vs. deterministic browser simulation:** The two `edge-connector` fixes and regression tests run against real Go code (`scripts/verify-edge-connector-patch.sh`, verified with `go1.27.5 linux/amd64` and `go test -race ./...`, transcript in [`patches/edge-connector/VERIFICATION.md`](patches/edge-connector/VERIFICATION.md)). The web workbench runs deterministic TypeScript ports and simulators in the browser with zero API keys so any reviewer can inspect every state transition immediately.
- **No live customer ERPs:** Production ERP schemas, multi-tenant customer deployments, and live model harnesses are the hard part this prototype only models from outside.

## Local commands

```bash
npm install
npm run typecheck   # Strict TypeScript check across src, web, tests
npm test            # 52 Vitest unit, allowlist parity, bootstrap, and Room tests
npm run dev         # Local dev server on http://localhost:5199
npm run build       # Production static bundle in web/dist/
```
