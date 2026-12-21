# Rollback-Contract Verification Transcript (`Instalily/edge-connector@93e1056`)

- **Date:** 2026-12-21
- **Toolchain:** `go version go1.27.5 linux/amd64` (Ubuntu 20.04 WSL, `-race` detector enabled)
- **Pinned upstream commit:** `93e10560aef164926a3c8a1fe0f29584d7e9072e` (`fix(connector): renewal backoff, hub name check by IP, coarse DNS refusals (#29)`)
- **Command:** `bash scripts/verify-edge-connector-patch.sh`

## Gate 1 — Do-Nothing Baseline (Regression Tests Only -> Expected Behavioral FAIL)

```text
=== RUN   TestHubFailoverOnBusyConnector
    failover_test.go:82: read: read tcp 127.0.0.1:51356->127.0.0.1:32985: read: connection reset by peer
    failover_test.go:84: attempt 2: got "", want "failover" (hub stopped on busy replica instead of failing over)
    ...
    level=WARN msg="stream refused" component=connector-busy stream=6 reason=busy
    level=WARN msg="endpoint connection refused" component=hub endpoint=echo target=127.0.0.1:41085 client=127.0.0.1:51356 error="connector refused the stream: busy"
--- FAIL: TestHubFailoverOnBusyConnector (0.06s)
FAIL	github.com/Instalily/edge-connector/internal/e2e	0.082s

=== RUN   TestResolveRespectsDialTimeout
    serve_test.go:176: hanging DNS lookup ignored limits.dial_timeout: i/o deadline reached
--- FAIL: TestResolveRespectsDialTimeout (0.81s)
FAIL	github.com/Instalily/edge-connector/internal/connector	0.815s

Gate 1 confirmed: do-nothing baseline fails behaviorally (exit codes: 1, 1).
```

## Gate 2 — Surgical Fix Applied (`gofmt`, `go vet ./...`, `go test -race ./...` -> Expected PASS)

```text
=== RUN   TestHubFailoverOnBusyConnector
--- PASS: TestHubFailoverOnBusyConnector (0.16s)
PASS
ok  	github.com/Instalily/edge-connector/internal/e2e	1.193s

=== RUN   TestResolveRespectsDialTimeout
--- PASS: TestResolveRespectsDialTimeout (0.13s)
PASS
ok  	github.com/Instalily/edge-connector/internal/connector	1.161s

?   	github.com/Instalily/edge-connector/cmd/connector	[no test files]
?   	github.com/Instalily/edge-connector/cmd/edgectl	[no test files]
?   	github.com/Instalily/edge-connector/cmd/hub	[no test files]
ok  	github.com/Instalily/edge-connector/internal/allowlist	1.057s
ok  	github.com/Instalily/edge-connector/internal/connector	4.071s
ok  	github.com/Instalily/edge-connector/internal/e2e	22.830s
ok  	github.com/Instalily/edge-connector/internal/enroll	1.182s
?   	github.com/Instalily/edge-connector/internal/health	[no test files]
?   	github.com/Instalily/edge-connector/internal/hub	[no test files]
?   	github.com/Instalily/edge-connector/internal/pipe	[no test files]
?   	github.com/Instalily/edge-connector/internal/pki	[no test files]
ok  	github.com/Instalily/edge-connector/internal/protocol	1.045s
ok  	github.com/Instalily/edge-connector/internal/proxy	1.090s
?   	github.com/Instalily/edge-connector/internal/tlsconfig	[no test files]
?   	github.com/Instalily/edge-connector/internal/yamlfile	[no test files]

Gate 2 confirmed: gofmt, go vet, and full go test -race ./... passed.
```
