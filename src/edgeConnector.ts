// Pure TypeScript port of Instalily/edge-connector's allowlist engine and
// Hub.open + Connector.serve + Connector.dial tunnel simulator comparing
// upstream commit 93e1056 against the multi-replica failover & shared
// dial-budget patch. Zero external runtime dependencies.

export interface AllowlistEntry {
  host?: string;
  cidr?: string;
  ports: number[];
}

export interface AllowlistDecision {
  allowed: boolean;
  code: "ok" | "denied";
  dialTargets: string[];
  matchedRule: string | null;
  localLogDetail: string;
  dnsLookupPerformed: boolean;
}

export type IpFamily = 4 | 6;

export interface ParsedIp {
  family: IpFamily;
  value: bigint;
}

export interface ParsedPrefix {
  family: IpFamily;
  network: bigint;
  bits: number;
}

export interface ParsedAllowlistRule {
  kind: "host" | "wildcard" | "cidr";
  name?: string;
  suffix?: string;
  prefix?: ParsedPrefix;
  ports: ReadonlySet<number>;
}

export type SimulationMode = "upstream_93e1056" | "patched";

export type RefusalCode =
  | "denied"
  | "busy"
  | "dial_failed"
  | "bad_request"
  | "no_tunnel";

export interface ConnectorReplica {
  id: string;
  maxStreams: number;
  activeStreams: number;
  draining?: boolean;
  localDialError?: boolean;
}

export interface SimDialIp {
  ip: string;
  latencyMs: number;
  reachable: boolean;
}

export interface SimRequest {
  id: string;
  endpoint: string;
  target: string;
  dnsLatencyMs?: number;
  dialIps?: SimDialIp[];
}

export interface StreamAttempt {
  replicaId: string;
  result: string;
  elapsedMs: number;
}

export interface StreamOutcome {
  requestId: string;
  endpoint: string;
  target: string;
  status: "ok" | "refused";
  refusalCode?: RefusalCode;
  servedBy: string | null;
  attempts: StreamAttempt[];
  totalElapsedMs: number;
  timedOutDnsOrDial: boolean;
  bytesToTarget: number;
  bytesFromTarget: number;
}

export interface SimulationSummary {
  total: number;
  succeeded: number;
  failed: number;
  failoverRecoveries: number;
  busyDrops: number;
  deniedStops: number;
  timeoutViolations: number;
}

export interface SimulationReport {
  mode: SimulationMode;
  dialTimeoutMs: number;
  hubOpenTimeoutMs: number;
  outcomes: StreamOutcome[];
  summary: SimulationSummary;
  prometheusText: string;
}

export interface TunnelSimulationParams {
  mode: SimulationMode;
  replicas: readonly ConnectorReplica[];
  requests: readonly SimRequest[];
  allowlistEntries?: readonly AllowlistEntry[];
  dnsMap?: Readonly<Record<string, readonly string[]>>;
  dialTimeoutMs?: number;
  hubOpenTimeoutMs?: number;
}

export const DEFAULT_DIAL_TIMEOUT_MS = 1000;
export const DEFAULT_HUB_OPEN_TIMEOUT_MS = 15000;

const IPV4_MASK = 0xffffffffn;
const IPV6_MASK = (1n << 128n) - 1n;
const IPV4_MAPPED_PREFIX = 0xffffn;

const DEFAULT_FAST_DNS_MS = 5;
const DEFAULT_HEALTHY_DIAL_MS = 15;
const DEFAULT_LOCAL_DIAL_ERROR_MS = 25;
const DEFAULT_FAST_REFUSAL_MS = 1;

// ---------------------------------------------------------------------------
// IP & CIDR primitives (matching Go's net/netip semantics)
// ---------------------------------------------------------------------------

function parseIPv4Number(input: string): number | null {
  const parts = input.split(".");
  if (parts.length !== 4) {
    return null;
  }
  let value = 0;
  for (const part of parts) {
    if (part.length === 0 || part.length > 3) {
      return null;
    }
    if (part.length > 1 && part.startsWith("0")) {
      return null;
    }
    for (let i = 0; i < part.length; i++) {
      const code = part.charCodeAt(i);
      if (code < 48 || code > 57) {
        return null;
      }
    }
    const octet = Number(part);
    if (octet < 0 || octet > 255) {
      return null;
    }
    value = (value * 256) + octet;
  }
  return value >>> 0;
}

function parseIPv6Half(segment: string, allowIPv4Tail: boolean): number[] | null {
  if (segment === "") {
    return [];
  }
  const tokens = segment.split(":");
  const groups: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined || token.length === 0) {
      return null;
    }
    if (token.includes(".")) {
      if (!allowIPv4Tail || i !== tokens.length - 1) {
        return null;
      }
      const v4 = parseIPv4Number(token);
      if (v4 === null) {
        return null;
      }
      groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
    } else {
      if (token.length > 4) {
        return null;
      }
      for (let j = 0; j < token.length; j++) {
        const c = token.charCodeAt(j);
        const isDigit = c >= 48 && c <= 57;
        const isLowerHex = c >= 97 && c <= 102;
        const isUpperHex = c >= 65 && c <= 70;
        if (!isDigit && !isLowerHex && !isUpperHex) {
          return null;
        }
      }
      groups.push(parseInt(token, 16));
    }
  }
  return groups;
}

function parseIPv6BigInt(input: string): bigint | null {
  if (!input.includes(":")) {
    return null;
  }
  const halves = input.split("::");
  if (halves.length > 2) {
    return null;
  }

  let groups: number[];
  if (halves.length === 1) {
    const parsed = parseIPv6Half(halves[0] ?? "", true);
    if (parsed === null || parsed.length !== 8) {
      return null;
    }
    groups = parsed;
  } else {
    const left = parseIPv6Half(halves[0] ?? "", false);
    const right = parseIPv6Half(halves[1] ?? "", true);
    if (left === null || right === null) {
      return null;
    }
    const missing = 8 - (left.length + right.length);
    if (missing < 1) {
      return null;
    }
    groups = [...left, ...new Array<number>(missing).fill(0), ...right];
  }

  let value = 0n;
  for (const g of groups) {
    value = (value << 16n) | BigInt(g);
  }
  return value;
}

interface ParsedIpWithZone {
  addr: ParsedIp;
  zone: string;
}

function parseIpWithZone(raw: string): ParsedIpWithZone | null {
  if (raw.length === 0) {
    return null;
  }
  let addrPart = raw;
  let zone = "";
  const pctIndex = raw.indexOf("%");
  if (pctIndex !== -1) {
    addrPart = raw.slice(0, pctIndex);
    zone = raw.slice(pctIndex + 1);
    if (zone.length === 0) {
      return null;
    }
  }

  const v4 = parseIPv4Number(addrPart);
  if (v4 !== null) {
    if (zone !== "") {
      // IPv4 addresses cannot carry a zone in net/netip, but we still detect
      // zoned inputs cleanly where rejected.
      return { addr: { family: 4, value: BigInt(v4) }, zone };
    }
    return { addr: { family: 4, value: BigInt(v4) }, zone: "" };
  }

  const v6 = parseIPv6BigInt(addrPart);
  if (v6 !== null) {
    return { addr: { family: 6, value: v6 }, zone };
  }

  return null;
}

function unmapIp(addr: ParsedIp): ParsedIp {
  if (addr.family === 6 && (addr.value >> 32n) === IPV4_MAPPED_PREFIX) {
    return { family: 4, value: addr.value & IPV4_MASK };
  }
  return addr;
}

function formatIPv4(value: bigint): string {
  const n = Number(value & IPV4_MASK);
  return `${(n >>> 24) & 0xff}.${(n >>> 16) & 0xff}.${(n >>> 8) & 0xff}.${n & 0xff}`;
}

function formatIPv6(value: bigint): string {
  const groups: number[] = new Array<number>(8);
  for (let i = 7; i >= 0; i--) {
    groups[i] = Number((value >> BigInt((7 - i) * 16)) & 0xffffn);
  }

  // RFC 5952 IPv4-mapped form ::ffff:a.b.c.d
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    return `::ffff:${formatIPv4(value & IPV4_MASK)}`;
  }

  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === 0) {
      if (curStart === -1) {
        curStart = i;
        curLen = 1;
      } else {
        curLen++;
      }
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  if (bestLen < 2) {
    return groups.map((g) => g.toString(16)).join(":");
  }

  const left = groups
    .slice(0, bestStart)
    .map((g) => g.toString(16))
    .join(":");
  const right = groups
    .slice(bestStart + bestLen)
    .map((g) => g.toString(16))
    .join(":");
  return `${left}::${right}`;
}

function formatIp(addr: ParsedIp): string {
  return addr.family === 4 ? formatIPv4(addr.value) : formatIPv6(addr.value);
}

function formatAddrPort(addr: ParsedIp, port: number): string {
  const host = formatIp(addr);
  return addr.family === 6 ? `[${host}]:${port}` : `${host}:${port}`;
}

function maskAddress(addr: ParsedIp, bits: number): bigint {
  if (addr.family === 4) {
    if (bits === 0) return 0n;
    const mask = (IPV4_MASK << BigInt(32 - bits)) & IPV4_MASK;
    return addr.value & mask;
  }
  if (bits === 0) return 0n;
  const mask = (IPV6_MASK << BigInt(128 - bits)) & IPV6_MASK;
  return addr.value & mask;
}

function parsePrefix(raw: string): ParsedPrefix {
  if (raw.includes("%")) {
    throw new Error(`invalid cidr "${raw}": zoned IP addresses are not allowed`);
  }

  const slashIndex = raw.indexOf("/");
  if (slashIndex === -1) {
    const parsed = parseIpWithZone(raw);
    if (parsed === null || parsed.zone !== "") {
      throw new Error(`invalid cidr "${raw}"`);
    }
    const unmapped = unmapIp(parsed.addr);
    const bitLen = unmapped.family === 4 ? 32 : 128;
    return {
      family: unmapped.family,
      network: maskAddress(unmapped, bitLen),
      bits: bitLen,
    };
  }

  const addrPart = raw.slice(0, slashIndex);
  const bitsPart = raw.slice(slashIndex + 1);
  if (bitsPart.includes("/") || bitsPart.length === 0) {
    throw new Error(`invalid cidr "${raw}"`);
  }
  if (bitsPart.length > 1 && bitsPart.startsWith("0")) {
    throw new Error(`invalid cidr "${raw}"`);
  }
  for (let i = 0; i < bitsPart.length; i++) {
    const c = bitsPart.charCodeAt(i);
    if (c < 48 || c > 57) {
      throw new Error(`invalid cidr "${raw}"`);
    }
  }

  const parsed = parseIpWithZone(addrPart);
  if (parsed === null || parsed.zone !== "") {
    throw new Error(`invalid cidr "${raw}"`);
  }

  const maxBits = parsed.addr.family === 4 ? 32 : 128;
  const bits = Number(bitsPart);
  if (!Number.isInteger(bits) || bits < 0 || bits > maxBits) {
    throw new Error(`invalid cidr "${raw}": prefix length out of range`);
  }

  return {
    family: parsed.addr.family,
    network: maskAddress(parsed.addr, bits),
    bits,
  };
}

function prefixContains(prefix: ParsedPrefix, addr: ParsedIp): boolean {
  if (prefix.family !== addr.family) {
    return false;
  }
  return maskAddress(addr, prefix.bits) === prefix.network;
}

function formatPrefix(prefix: ParsedPrefix): string {
  return `${formatIp({ family: prefix.family, value: prefix.network })}/${prefix.bits}`;
}

// ---------------------------------------------------------------------------
// Hostname normalization & validation (matching internal/allowlist/allowlist.go)
// ---------------------------------------------------------------------------

function normalizeHost(host: string): string {
  const trimmed = host.trim().toLowerCase();
  return trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
}

function validName(host: string): boolean {
  if (host.length === 0 || host.length > 253) {
    return false;
  }
  const labels = host.split(".");
  for (const label of labels) {
    if (label.length === 0 || label.length > 63) {
      return false;
    }
    for (let i = 0; i < label.length; i++) {
      const c = label.charCodeAt(i);
      const isLower = c >= 97 && c <= 122;
      const isDigit = c >= 48 && c <= 57;
      const isHyphenOrUnderscore = c === 45 || c === 95;
      if (!isLower && !isDigit && !isHyphenOrUnderscore) {
        return false;
      }
    }
  }
  return true;
}

function matchesName(rule: ParsedAllowlistRule, host: string): boolean {
  if (rule.kind === "host" && rule.name !== undefined) {
    return host === rule.name;
  }
  if (rule.kind === "wildcard" && rule.suffix !== undefined) {
    return host.endsWith(rule.suffix);
  }
  return false;
}

function formatRule(rule: ParsedAllowlistRule): string {
  let target = "";
  if (rule.kind === "host" && rule.name !== undefined) {
    target = rule.name;
  } else if (rule.kind === "wildcard" && rule.suffix !== undefined) {
    target = `*${rule.suffix}`;
  } else if (rule.kind === "cidr" && rule.prefix !== undefined) {
    target = formatPrefix(rule.prefix);
  }
  const sortedPorts = Array.from(rule.ports).sort((a, b) => a - b);
  return `${target} ports [${sortedPorts.join(" ")}]`;
}

// ---------------------------------------------------------------------------
// Allowlist API (exact port of internal/allowlist/allowlist.go)
// ---------------------------------------------------------------------------

export function parseAllowlist(
  entries: readonly AllowlistEntry[],
): ParsedAllowlistRule[] {
  if (entries.length === 0) {
    throw new Error("allowlist: no entries");
  }

  const parsedRules: ParsedAllowlistRule[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry === undefined) {
      throw new Error(`allowlist entry ${i + 1}: entry is missing`);
    }

    const ports = new Set<number>();
    if (!Array.isArray(entry.ports) || entry.ports.length === 0) {
      throw new Error(`allowlist entry ${i + 1}: ports are required`);
    }
    for (const port of entry.ports) {
      if (port === 0) {
        throw new Error(`allowlist entry ${i + 1}: port 0 is not a port`);
      }
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(
          `allowlist entry ${i + 1}: port ${port} is out of range (1..65535)`,
        );
      }
      ports.add(port);
    }

    const hasHost = entry.host !== undefined && entry.host !== "";
    const hasCidr = entry.cidr !== undefined && entry.cidr !== "";

    if (hasHost && hasCidr) {
      throw new Error(
        `allowlist entry ${i + 1}: set host or cidr, not both`,
      );
    }
    if (!hasHost && !hasCidr) {
      throw new Error(`allowlist entry ${i + 1}: host or cidr is required`);
    }

    if (hasHost && entry.host !== undefined) {
      const normalized = normalizeHost(entry.host);
      if (parseIpWithZone(normalized) !== null) {
        throw new Error(
          `allowlist entry ${i + 1}: "${entry.host}" is an address; use cidr`,
        );
      }
      if (normalized.startsWith("*.")) {
        const rest = normalized.slice(2);
        if (!validName(rest)) {
          throw new Error(
            `allowlist entry ${i + 1}: invalid wildcard "${entry.host}"`,
          );
        }
        parsedRules.push({
          kind: "wildcard",
          suffix: `.${rest}`,
          ports,
        });
      } else {
        if (!validName(normalized)) {
          throw new Error(
            `allowlist entry ${i + 1}: invalid hostname "${entry.host}"`,
          );
        }
        parsedRules.push({
          kind: "host",
          name: normalized,
          ports,
        });
      }
    } else if (hasCidr && entry.cidr !== undefined) {
      try {
        const prefix = parsePrefix(entry.cidr);
        parsedRules.push({
          kind: "cidr",
          prefix,
          ports,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`allowlist entry ${i + 1}: ${msg}`);
      }
    }
  }

  return parsedRules;
}

export function formatAllowlistRules(
  rules: readonly ParsedAllowlistRule[],
): string[] {
  return rules.map((ru) => formatRule(ru));
}

function findMatchingCidrRule(
  rules: readonly ParsedAllowlistRule[],
  addr: ParsedIp,
  port: number,
): ParsedAllowlistRule | null {
  for (const ru of rules) {
    if (
      ru.kind === "cidr" &&
      ru.prefix !== undefined &&
      ru.ports.has(port) &&
      prefixContains(ru.prefix, addr)
    ) {
      return ru;
    }
  }
  return null;
}

export function resolveTarget(
  rules: readonly ParsedAllowlistRule[],
  targetHost: string,
  port: number,
  dnsMap: Readonly<Record<string, readonly string[]>>,
): AllowlistDecision {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return {
      allowed: false,
      code: "denied",
      dialTargets: [],
      matchedRule: null,
      localLogDetail: "target not allowed",
      dnsLookupPerformed: false,
    };
  }

  const host = normalizeHost(targetHost);

  // 1. Literal IP target checked directly against CIDR rules.
  const literalIp = parseIpWithZone(host);
  if (literalIp !== null) {
    if (literalIp.zone !== "") {
      return {
        allowed: false,
        code: "denied",
        dialTargets: [],
        matchedRule: null,
        localLogDetail: "target not allowed",
        dnsLookupPerformed: false,
      };
    }
    const unmapped = unmapIp(literalIp.addr);
    const matched = findMatchingCidrRule(rules, unmapped, port);
    if (matched === null) {
      return {
        allowed: false,
        code: "denied",
        dialTargets: [],
        matchedRule: null,
        localLogDetail: "target not allowed",
        dnsLookupPerformed: false,
      };
    }
    const ruleLabel = formatRule(matched);
    return {
      allowed: true,
      code: "ok",
      dialTargets: [formatAddrPort(unmapped, port)],
      matchedRule: ruleLabel,
      localLogDetail: `literal IP ${formatIp(unmapped)} matched ${ruleLabel}`,
      dnsLookupPerformed: false,
    };
  }

  // 2. Reject syntactically invalid DNS names before scanning rules.
  if (!validName(host)) {
    return {
      allowed: false,
      code: "denied",
      dialTargets: [],
      matchedRule: null,
      localLogDetail: "target not allowed",
      dnsLookupPerformed: false,
    };
  }

  // 3. Check exact hostname & wildcard rules first (no DNS lookup).
  for (const ru of rules) {
    if (ru.ports.has(port) && matchesName(ru, host)) {
      const ruleLabel = formatRule(ru);
      return {
        allowed: true,
        code: "ok",
        dialTargets: [`${host}:${port}`],
        matchedRule: ruleLabel,
        localLogDetail: `hostname ${host} matched ${ruleLabel}`,
        dnsLookupPerformed: false,
      };
    }
  }

  // 4. Only perform DNS lookup if at least one CIDR rule allows this port.
  const hasCidrForPort = rules.some(
    (ru) => ru.kind === "cidr" && ru.prefix !== undefined && ru.ports.has(port),
  );
  if (!hasCidrForPort) {
    return {
      allowed: false,
      code: "denied",
      dialTargets: [],
      matchedRule: null,
      localLogDetail: "target not allowed",
      dnsLookupPerformed: false,
    };
  }

  // 5. CIDR fallback DNS resolution (coarse-error non-disclosure: hub sees
  //    "denied" whether DNS failed or resolved outside CIDR).
  const resolvedStrings = dnsMap[host];
  if (resolvedStrings === undefined || resolvedStrings.length === 0) {
    return {
      allowed: false,
      code: "denied",
      dialTargets: [],
      matchedRule: null,
      localLogDetail: `resolve ${host}: no such host`,
      dnsLookupPerformed: true,
    };
  }

  const dialTargets: string[] = [];
  let matchedRule: string | null = null;
  for (const ipStr of resolvedStrings) {
    const parsed = parseIpWithZone(ipStr.trim());
    if (parsed === null || parsed.zone !== "") {
      continue;
    }
    const unmapped = unmapIp(parsed.addr);
    const matched = findMatchingCidrRule(rules, unmapped, port);
    if (matched !== null) {
      dialTargets.push(formatAddrPort(unmapped, port));
      if (matchedRule === null) {
        matchedRule = formatRule(matched);
      }
    }
  }

  if (dialTargets.length === 0) {
    return {
      allowed: false,
      code: "denied",
      dialTargets: [],
      matchedRule: null,
      localLogDetail: "target not allowed",
      dnsLookupPerformed: true,
    };
  }

  return {
    allowed: true,
    code: "ok",
    dialTargets,
    matchedRule,
    localLogDetail: `resolved ${host} -> ${dialTargets.join(", ")} matched ${matchedRule ?? "cidr"}`,
    dnsLookupPerformed: true,
  };
}

// ---------------------------------------------------------------------------
// Target splitting (matching net.SplitHostPort + ParseUint16 + port != 0)
// ---------------------------------------------------------------------------

function splitHostPort(target: string): { host: string; port: number } | null {
  if (target.length === 0) {
    return null;
  }

  let host: string;
  let portStr: string;

  if (target.startsWith("[")) {
    const closeIdx = target.indexOf("]");
    if (closeIdx === -1 || target[closeIdx + 1] !== ":") {
      return null;
    }
    host = target.slice(1, closeIdx);
    portStr = target.slice(closeIdx + 2);
    if (host.includes("[") || host.includes("]")) {
      return null;
    }
    if (portStr.includes(":") || portStr.includes("[") || portStr.includes("]")) {
      return null;
    }
  } else {
    const colonIdx = target.lastIndexOf(":");
    if (colonIdx === -1) {
      return null;
    }
    host = target.slice(0, colonIdx);
    portStr = target.slice(colonIdx + 1);
    if (
      host.includes(":") ||
      host.includes("[") ||
      host.includes("]") ||
      portStr.includes("[") ||
      portStr.includes("]")
    ) {
      return null;
    }
  }

  if (portStr.length === 0) {
    return null;
  }
  for (let i = 0; i < portStr.length; i++) {
    const c = portStr.charCodeAt(i);
    if (c < 48 || c > 57) {
      return null;
    }
  }
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  return { host, port };
}

function extractTargetHost(addrPort: string): string {
  const split = splitHostPort(addrPort);
  return split === null ? addrPort : split.host;
}

// ---------------------------------------------------------------------------
// Deterministic stream byte sizing & Prometheus metrics renderer
// ---------------------------------------------------------------------------

function deterministicStreamBytes(
  req: SimRequest,
): { bytesToTarget: number; bytesFromTarget: number } {
  const seed = `${req.id}|${req.endpoint}|${req.target}`;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const u = h >>> 0;
  const bytesToTarget = 512 + (u % 4096);
  const bytesFromTarget = 2048 + (((u >>> 8) * 17) % 32768);
  return { bytesToTarget, bytesFromTarget };
}

function escapePromLabel(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n");
}

export function renderPrometheusMetrics(
  report: Pick<SimulationReport, "outcomes" | "summary">,
  replicas: readonly ConnectorReplica[],
): string {
  const refusals: Record<RefusalCode, number> = {
    denied: 0,
    busy: 0,
    dial_failed: 0,
    bad_request: 0,
    no_tunnel: 0,
  };

  let totalToTarget = 0;
  let totalFromTarget = 0;

  for (const outcome of report.outcomes) {
    totalToTarget += outcome.bytesToTarget;
    totalFromTarget += outcome.bytesFromTarget;

    if (outcome.status === "refused" && outcome.refusalCode === "no_tunnel") {
      refusals.no_tunnel++;
    }

    for (const attempt of outcome.attempts) {
      switch (attempt.result) {
        case "denied":
          refusals.denied++;
          break;
        case "busy":
          refusals.busy++;
          break;
        case "dial_failed":
        case "hub_open_timeout":
          refusals.dial_failed++;
          break;
        case "bad_request":
          refusals.bad_request++;
          break;
        default:
          break;
      }
    }
  }

  const lines: string[] = [
    "# HELP edge_hub_tunnels_active Number of open connector tunnels registered on the hub.",
    "# TYPE edge_hub_tunnels_active gauge",
    `edge_hub_tunnels_active ${replicas.length}`,
    "",
    "# HELP edge_hub_failover_recoveries_total Total streams recovered by failing over to another connector replica.",
    "# TYPE edge_hub_failover_recoveries_total counter",
    `edge_hub_failover_recoveries_total ${report.summary.failoverRecoveries}`,
    "",
    "# HELP edge_connector_streams_active Number of active streams per connector replica.",
    "# TYPE edge_connector_streams_active gauge",
  ];

  if (replicas.length === 0) {
    lines.push('edge_connector_streams_active{replica="none"} 0');
  } else {
    for (const replica of replicas) {
      lines.push(
        `edge_connector_streams_active{replica="${escapePromLabel(replica.id)}"} ${replica.activeStreams}`,
      );
    }
  }

  lines.push(
    "",
    "# HELP edge_connector_streams_refused_total Total connector stream refusals by coarse reason.",
    "# TYPE edge_connector_streams_refused_total counter",
    `edge_connector_streams_refused_total{reason="denied"} ${refusals.denied}`,
    `edge_connector_streams_refused_total{reason="busy"} ${refusals.busy}`,
    `edge_connector_streams_refused_total{reason="dial_failed"} ${refusals.dial_failed}`,
    `edge_connector_streams_refused_total{reason="bad_request"} ${refusals.bad_request}`,
    `edge_connector_streams_refused_total{reason="no_tunnel"} ${refusals.no_tunnel}`,
    "",
    "# HELP edge_connector_bytes_total Total proxied stream bytes by direction.",
    "# TYPE edge_connector_bytes_total counter",
    `edge_connector_bytes_total{direction="to_target"} ${totalToTarget}`,
    `edge_connector_bytes_total{direction="from_target"} ${totalFromTarget}`,
  );

  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// Hub.open + Connector.serve + Connector.dial simulator
// ---------------------------------------------------------------------------

function isFinalRefusal(mode: SimulationMode, code: RefusalCode): boolean {
  if (mode === "upstream_93e1056") {
    // Upstream hub.go:285 treats EVERY RefusedError as final.
    return (
      code === "denied" ||
      code === "busy" ||
      code === "dial_failed" ||
      code === "bad_request"
    );
  }
  // Patched hub.go: only allowlist denial and malformed request are final;
  // per-replica busy and dial_failed fail over to the next candidate tunnel.
  return code === "denied" || code === "bad_request";
}

interface ReplicaAttemptSimulation {
  ok: boolean;
  refusalCode?: RefusalCode;
  attemptResult: string;
  hubElapsedMs: number;
  connectorElapsedMs: number;
  timedOutDnsOrDial: boolean;
  violatedDialBudget: boolean;
  transportTimeout: boolean;
}

function buildDialPlan(
  decision: AllowlistDecision,
  dialIps: readonly SimDialIp[] | undefined,
): SimDialIp[] {
  if (dialIps !== undefined && dialIps.length > 0) {
    // Index caller-supplied dial IP specs by normalized/unmapped IP.
    const byIp = new Map<string, SimDialIp>();
    for (const spec of dialIps) {
      const parsed = parseIpWithZone(spec.ip.trim());
      if (parsed !== null && parsed.zone === "") {
        byIp.set(formatIp(unmapIp(parsed.addr)), spec);
      } else {
        byIp.set(spec.ip.trim().toLowerCase(), spec);
      }
    }

    // If allowlist returned literal IP targets (CIDR fallback or literal IP),
    // dial those exact targets in order using matching dialIps metadata.
    const firstTarget = decision.dialTargets[0];
    const firstHost =
      firstTarget !== undefined ? extractTargetHost(firstTarget) : "";
    const targetsAreLiteralIps =
      firstHost !== "" && parseIpWithZone(firstHost) !== null;

    if (targetsAreLiteralIps) {
      return decision.dialTargets.map((target) => {
        const host = extractTargetHost(target);
        const parsed = parseIpWithZone(host);
        const key =
          parsed !== null && parsed.zone === ""
            ? formatIp(unmapIp(parsed.addr))
            : host.toLowerCase();
        const found = byIp.get(key);
        if (found !== undefined) {
          return found;
        }
        return {
          ip: host,
          latencyMs: DEFAULT_HEALTHY_DIAL_MS,
          reachable: true,
        };
      });
    }

    // Hostname-rule match with caller-supplied multi-IP dial targets.
    return [...dialIps];
  }

  return decision.dialTargets.map((target) => ({
    ip: extractTargetHost(target),
    latencyMs: DEFAULT_HEALTHY_DIAL_MS,
    reachable: true,
  }));
}

function simulateConnectorAttempt(
  mode: SimulationMode,
  replica: ConnectorReplica,
  req: SimRequest,
  rules: readonly ParsedAllowlistRule[],
  dnsMap: Readonly<Record<string, readonly string[]>>,
  dialTimeoutMs: number,
  hubOpenTimeoutMs: number,
): ReplicaAttemptSimulation {
  // 1. Capacity check (connector.go:296-303)
  if (replica.activeStreams >= replica.maxStreams) {
    return {
      ok: false,
      refusalCode: "busy",
      attemptResult: "busy",
      hubElapsedMs: DEFAULT_FAST_REFUSAL_MS,
      connectorElapsedMs: DEFAULT_FAST_REFUSAL_MS,
      timedOutDnsOrDial: false,
      violatedDialBudget: false,
      transportTimeout: false,
    };
  }

  // 2. Request target host:port parsing (connector.go:314-320)
  const parsedTarget = splitHostPort(req.target);
  if (parsedTarget === null) {
    return {
      ok: false,
      refusalCode: "bad_request",
      attemptResult: "bad_request",
      hubElapsedMs: DEFAULT_FAST_REFUSAL_MS,
      connectorElapsedMs: DEFAULT_FAST_REFUSAL_MS,
      timedOutDnsOrDial: false,
      violatedDialBudget: false,
      transportTimeout: false,
    };
  }

  // 3. Allowlist + optional CIDR-fallback DNS (connector.go:361-378)
  const decision = resolveTarget(
    rules,
    parsedTarget.host,
    parsedTarget.port,
    dnsMap,
  );

  let connectorElapsedMs = 0;
  let timedOutDnsOrDial = false;

  if (decision.dnsLookupPerformed) {
    const dnsLatency = Math.max(0, req.dnsLatencyMs ?? DEFAULT_FAST_DNS_MS);
    if (mode === "upstream_93e1056") {
      // Upstream passes unbounded ctx to allow.Resolve(ctx, host, port).
      connectorElapsedMs += dnsLatency;
      if (dnsLatency > dialTimeoutMs) {
        timedOutDnsOrDial = true;
      }
    } else {
      // Patched wraps allow.Resolve + dial in a single dialTimeoutMs budget.
      if (dnsLatency > dialTimeoutMs) {
        connectorElapsedMs = dialTimeoutMs;
        timedOutDnsOrDial = true;
        const hubTimedOut = connectorElapsedMs > hubOpenTimeoutMs;
        return {
          ok: false,
          refusalCode: hubTimedOut ? "dial_failed" : "denied",
          attemptResult: hubTimedOut ? "hub_open_timeout" : "denied",
          hubElapsedMs: Math.min(connectorElapsedMs, hubOpenTimeoutMs),
          connectorElapsedMs,
          timedOutDnsOrDial: true,
          violatedDialBudget: connectorElapsedMs > dialTimeoutMs,
          transportTimeout: hubTimedOut,
        };
      }
      connectorElapsedMs += dnsLatency;
    }
  }

  if (!decision.allowed) {
    const elapsed = Math.max(connectorElapsedMs, DEFAULT_FAST_REFUSAL_MS);
    const hubTimedOut = elapsed > hubOpenTimeoutMs;
    return {
      ok: false,
      refusalCode: hubTimedOut ? "dial_failed" : "denied",
      attemptResult: hubTimedOut ? "hub_open_timeout" : "denied",
      hubElapsedMs: Math.min(elapsed, hubOpenTimeoutMs),
      connectorElapsedMs: elapsed,
      timedOutDnsOrDial,
      violatedDialBudget: elapsed > dialTimeoutMs,
      transportTimeout: hubTimedOut,
    };
  }

  // 4. Replica-local network fault before/during target dial
  if (replica.localDialError) {
    const remainingBudget = Math.max(0, dialTimeoutMs - connectorElapsedMs);
    const errMs =
      mode === "patched"
        ? Math.min(DEFAULT_LOCAL_DIAL_ERROR_MS, remainingBudget)
        : DEFAULT_LOCAL_DIAL_ERROR_MS;
    connectorElapsedMs += errMs;
    const hubTimedOut = connectorElapsedMs > hubOpenTimeoutMs;
    return {
      ok: false,
      refusalCode: "dial_failed",
      attemptResult: hubTimedOut ? "hub_open_timeout" : "dial_failed",
      hubElapsedMs: Math.min(connectorElapsedMs, hubOpenTimeoutMs),
      connectorElapsedMs,
      timedOutDnsOrDial,
      violatedDialBudget: connectorElapsedMs > dialTimeoutMs,
      transportTimeout: hubTimedOut,
    };
  }

  // 5. Dial resolved target address(es) (connector.go:337-364)
  const dialPlan = buildDialPlan(decision, req.dialIps);
  let dialed = false;

  if (mode === "upstream_93e1056") {
    // Upstream connector.go:355 creates a fresh WithTimeout(ctx, DialTimeout)
    // for EVERY address sequentially.
    for (const ipAttempt of dialPlan) {
      const attemptLatency = Math.max(0, ipAttempt.latencyMs);
      if (attemptLatency > dialTimeoutMs) {
        connectorElapsedMs += dialTimeoutMs;
        timedOutDnsOrDial = true;
        continue;
      }
      connectorElapsedMs += attemptLatency;
      if (ipAttempt.reachable) {
        dialed = true;
        break;
      }
    }
  } else {
    // Patched connector.go shares a single dialTimeoutMs deadline across
    // DNS resolution and every candidate IP dial.
    for (const ipAttempt of dialPlan) {
      const remainingBudget = dialTimeoutMs - connectorElapsedMs;
      if (remainingBudget <= 0) {
        timedOutDnsOrDial = true;
        break;
      }
      const attemptLatency = Math.max(0, ipAttempt.latencyMs);
      if (attemptLatency > remainingBudget) {
        connectorElapsedMs = dialTimeoutMs;
        timedOutDnsOrDial = true;
        break;
      }
      connectorElapsedMs += attemptLatency;
      if (ipAttempt.reachable) {
        dialed = true;
        break;
      }
    }
  }

  const violatedDialBudget = connectorElapsedMs > dialTimeoutMs;
  if (violatedDialBudget) {
    timedOutDnsOrDial = true;
  }

  const hubTimedOut = connectorElapsedMs > hubOpenTimeoutMs;
  if (hubTimedOut) {
    return {
      ok: false,
      refusalCode: "dial_failed",
      attemptResult: "hub_open_timeout",
      hubElapsedMs: hubOpenTimeoutMs,
      connectorElapsedMs,
      timedOutDnsOrDial: true,
      violatedDialBudget,
      transportTimeout: true,
    };
  }

  if (!dialed) {
    return {
      ok: false,
      refusalCode: "dial_failed",
      attemptResult: "dial_failed",
      hubElapsedMs: connectorElapsedMs,
      connectorElapsedMs,
      timedOutDnsOrDial,
      violatedDialBudget,
      transportTimeout: false,
    };
  }

  return {
    ok: true,
    attemptResult: "ok",
    hubElapsedMs: connectorElapsedMs,
    connectorElapsedMs,
    timedOutDnsOrDial,
    violatedDialBudget,
    transportTimeout: false,
  };
}

function getOrderedCandidates(
  replicas: readonly ConnectorReplica[],
  nextIndex: number,
): ConnectorReplica[] {
  const staying: ConnectorReplica[] = [];
  const draining: ConnectorReplica[] = [];
  const count = replicas.length;
  for (let i = 0; i < count; i++) {
    const replica = replicas[(nextIndex + i) % count];
    if (replica === undefined) {
      continue;
    }
    if (replica.draining) {
      draining.push(replica);
    } else {
      staying.push(replica);
    }
  }
  return [...staying, ...draining];
}

export function runTunnelSimulation(
  params: TunnelSimulationParams,
): SimulationReport {
  const dialTimeoutMs = params.dialTimeoutMs ?? DEFAULT_DIAL_TIMEOUT_MS;
  const hubOpenTimeoutMs =
    params.hubOpenTimeoutMs ?? DEFAULT_HUB_OPEN_TIMEOUT_MS;
  if (dialTimeoutMs <= 0) {
    throw new Error("dialTimeoutMs must be positive");
  }
  if (hubOpenTimeoutMs <= 0) {
    throw new Error("hubOpenTimeoutMs must be positive");
  }

  const rules = parseAllowlist(
    params.allowlistEntries ?? DEFAULT_ALLOWLIST_ENTRIES,
  );
  const dnsMap = params.dnsMap ?? DEFAULT_DNS_MAP;
  const simReplicas = params.replicas.map((r) => ({ ...r }));

  let next = 0;
  const outcomes: StreamOutcome[] = [];
  let succeeded = 0;
  let failed = 0;
  let failoverRecoveries = 0;
  let busyDrops = 0;
  let deniedStops = 0;
  let timeoutViolations = 0;

  for (const req of params.requests) {
    const candidates = getOrderedCandidates(simReplicas, next);
    next++;

    if (candidates.length === 0) {
      failed++;
      outcomes.push({
        requestId: req.id,
        endpoint: req.endpoint,
        target: req.target,
        status: "refused",
        refusalCode: "no_tunnel",
        servedBy: null,
        attempts: [],
        totalElapsedMs: 0,
        timedOutDnsOrDial: false,
        bytesToTarget: 0,
        bytesFromTarget: 0,
      });
      continue;
    }

    const attempts: StreamAttempt[] = [];
    let totalElapsedMs = 0;
    let anyTimedOutDnsOrDial = false;
    let anyTimeoutViolation = false;
    let servedBy: string | null = null;
    let lastRefusal: RefusalCode = "no_tunnel";

    for (const replica of candidates) {
      const attempt = simulateConnectorAttempt(
        params.mode,
        replica,
        req,
        rules,
        dnsMap,
        dialTimeoutMs,
        hubOpenTimeoutMs,
      );

      attempts.push({
        replicaId: replica.id,
        result: attempt.attemptResult,
        elapsedMs: attempt.hubElapsedMs,
      });
      totalElapsedMs += attempt.hubElapsedMs;
      if (attempt.timedOutDnsOrDial) {
        anyTimedOutDnsOrDial = true;
      }
      if (attempt.violatedDialBudget) {
        anyTimeoutViolation = true;
      }

      if (attempt.ok) {
        servedBy = replica.id;
        break;
      }

      lastRefusal = attempt.refusalCode ?? "dial_failed";
      if (!attempt.transportTimeout && isFinalRefusal(params.mode, lastRefusal)) {
        break;
      }
    }

    if (anyTimeoutViolation) {
      timeoutViolations++;
    }

    if (servedBy !== null) {
      succeeded++;
      if (attempts.length > 1) {
        failoverRecoveries++;
      }
      const { bytesToTarget, bytesFromTarget } = deterministicStreamBytes(req);
      outcomes.push({
        requestId: req.id,
        endpoint: req.endpoint,
        target: req.target,
        status: "ok",
        servedBy,
        attempts,
        totalElapsedMs,
        timedOutDnsOrDial: anyTimedOutDnsOrDial,
        bytesToTarget,
        bytesFromTarget,
      });
    } else {
      failed++;
      if (lastRefusal === "busy") {
        busyDrops++;
      } else if (lastRefusal === "denied") {
        deniedStops++;
      }
      outcomes.push({
        requestId: req.id,
        endpoint: req.endpoint,
        target: req.target,
        status: "refused",
        refusalCode: lastRefusal,
        servedBy: null,
        attempts,
        totalElapsedMs,
        timedOutDnsOrDial: anyTimedOutDnsOrDial,
        bytesToTarget: 0,
        bytesFromTarget: 0,
      });
    }
  }

  const summary: SimulationSummary = {
    total: outcomes.length,
    succeeded,
    failed,
    failoverRecoveries,
    busyDrops,
    deniedStops,
    timeoutViolations,
  };

  const prometheusText = renderPrometheusMetrics(
    { outcomes, summary },
    simReplicas,
  );

  return {
    mode: params.mode,
    dialTimeoutMs,
    hubOpenTimeoutMs,
    outcomes,
    summary,
    prometheusText,
  };
}

// ---------------------------------------------------------------------------
// Default fixtures & exact upstream Go patch diffs for UI display
// ---------------------------------------------------------------------------

export const DEFAULT_ALLOWLIST_ENTRIES: AllowlistEntry[] = [
  { host: "SAP-PRD.corp.local.", ports: [3300] },
  { host: "*.db.corp.local", ports: [5432] },
  { cidr: "10.20.0.0/16", ports: [5432, 1433] },
  { cidr: "172.16.0.9", ports: [443] },
];

export const DEFAULT_DNS_MAP: Record<string, string[]> = {
  "db.internal": ["10.20.1.5"],
  "split.internal": ["10.20.1.6", "192.168.1.1"],
  "outside.internal": ["192.168.1.1"],
  "metadata.local": ["169.254.169.254"],
  "db.corp.local": ["192.168.5.5"],
  "evil-db.corp.local": ["192.168.5.6"],
  "slow-erp.internal": ["10.20.4.20"],
  "blackhole-db.internal": ["10.20.9.1", "10.20.9.2", "10.20.9.3"],
};

export const DEFAULT_REPLICAS: ConnectorReplica[] = [
  {
    id: "connector-az1",
    maxStreams: 256,
    activeStreams: 256,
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

export const DEFAULT_SCENARIO_REQUESTS: SimRequest[] = [
  {
    id: "req-1-sap-busy-failover",
    endpoint: "sap",
    target: "sap-prd.corp.local:3300",
  },
  {
    id: "req-2-ssrf-metadata-denied",
    endpoint: "postgres",
    target: "metadata.local:5432",
  },
  {
    id: "req-3-hanging-cidr-dns",
    endpoint: "postgres",
    target: "slow-erp.internal:5432",
    dnsLatencyMs: 4500,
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
    id: "req-6-multi-ip-blackhole",
    endpoint: "postgres",
    target: "blackhole-db.internal:5432",
    dialIps: [
      { ip: "10.20.9.1", latencyMs: 1500, reachable: false },
      { ip: "10.20.9.2", latencyMs: 1500, reachable: false },
      { ip: "10.20.9.3", latencyMs: 1500, reachable: false },
    ],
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
];

export const GO_PATCH_DIFFS = {
  hubFailover: `--- a/internal/hub/hub.go (93e1056:311-324)
+++ b/internal/hub/hub.go (patched)
@@ -309,21 +309,29 @@ func (h *Hub) handleClient(ctx context.Context, ep *endpoint, conn net.Conn) {
 }
 
 // open opens a stream to target, trying each tunnel in turn until one
-// carries it. A connector's refusal is final: every connector for a
-// customer enforces the same allowlist.
+// carries it. Allowlist and malformed-request refusals are final because
+// every connector for a customer enforces the same allowlist; busy and
+// dial_failed are replica-local and fail over to the next candidate tunnel.
 func (h *Hub) open(ctx context.Context, target string) (*yamux.Stream, string, error) {
 \tvar lastErr error = ErrNoTunnel
 \tfor _, t := range h.candidates() {
 \t\tstream, err := h.request(ctx, t, target)
+\t\tif err == nil {
+\t\t\treturn stream, t.identity, nil
+\t\t}
 \t\tvar refused *RefusedError
-\t\tif err == nil || errors.As(err, &refused) {
-\t\t\treturn stream, t.identity, err
+\t\tif errors.As(err, &refused) && isFinalRefusal(refused.Code) {
+\t\t\treturn nil, t.identity, err
 \t\t}
 \t\tlastErr = err
 \t}
 \treturn nil, "", lastErr
 }
+
+func isFinalRefusal(code string) bool {
+\treturn code == protocol.ErrDenied || code == protocol.ErrBadRequest
+}`,
  connectorDialBudget: `--- a/internal/connector/connector.go (93e1056:361,397-405)
+++ b/internal/connector/connector.go (patched)
@@ -358,7 +358,14 @@ func (c *Connector) serve(ctx context.Context, stream *yamux.Stream) {
 \t\treturn
 \t}
 
-\taddrs, err := c.allow.Resolve(ctx, host, uint16(port))
+\tdctx := ctx
+\tvar cancel context.CancelFunc
+\tif c.cfg.Limits.DialTimeout > 0 {
+\t\tdctx, cancel = context.WithTimeout(ctx, c.cfg.Limits.DialTimeout)
+\t\tdefer cancel()
+\t}
+
+\taddrs, err := c.allow.Resolve(dctx, host, uint16(port))
@@ -373,7 +380,7 @@ func (c *Connector) serve(ctx context.Context, stream *yamux.Stream) {
 \t\treply(stream, protocol.ErrDenied)
 \t\treturn
 \t}
-\ttarget, err := c.dial(ctx, addrs)
+\ttarget, err := c.dial(dctx, addrs)
@@ -395,11 +402,18 @@ func (c *Connector) serve(ctx context.Context, stream *yamux.Stream) {
 }
 
 func (c *Connector) dial(ctx context.Context, addrs []string) (net.Conn, error) {
+\tif _, ok := ctx.Deadline(); !ok && c.cfg.Limits.DialTimeout > 0 {
+\t\tvar cancel context.CancelFunc
+\t\tctx, cancel = context.WithTimeout(ctx, c.cfg.Limits.DialTimeout)
+\t\tdefer cancel()
+\t}
 \tvar errs []error
 \tfor _, a := range addrs {
-\t\tdctx, cancel := context.WithTimeout(ctx, c.cfg.Limits.DialTimeout)
-\t\tconn, err := (&net.Dialer{}).DialContext(dctx, "tcp", a)
-\t\tcancel()
+\t\tif err := ctx.Err(); err != nil {
+\t\t\terrs = append(errs, err)
+\t\t\tbreak
+\t\t}
+\t\tconn, err := (&net.Dialer{}).DialContext(ctx, "tcp", a)
 \t\tif err == nil {
 \t\t\treturn conn, nil
 \t\t}
 \t\terrs = append(errs, err)
 \t}
 \treturn nil, errors.Join(errs...)
 }`,
} as const;
