import { Router } from "express";
import type { Response } from "express";
import { randomInt } from "crypto";
import { createSocket } from "dgram";
import { Socket } from "net";
import * as mosdnsService from "../services/mosdns-service";
import { execCommand, execLine } from "../exec/shell";
import { isServiceError, type ErrorCode } from "../errors";
import type { DnsConfig } from "../services/mosdns-service";

const router = Router();

type ServiceModule = typeof mosdnsService & Record<string, unknown>;
type DnsStatus = {
  enabled: boolean;
  running: boolean;
  uptime: string;
  queries: number;
  cacheHits: number;
  cacheMisses: number;
  serviceEnabled?: boolean;
  activeState?: string;
  unitExists?: boolean;
  mode?: DnsConfig["mode"];
  listenAddress?: string;
  listenAddresses?: string[];
  listenPort?: number;
  hostResolverAddress?: string | null;
  hostResolverAddresses?: string[];
  configPath?: string;
  webuiConfigPath?: string;
  degraded?: boolean;
  error?: string;
};
type SyncResult = {
  success: boolean;
  message: string;
  timestamp: string;
  lastSyncTime?: string | null;
  failedAssets?: string[];
};
type CacheEntry = {
  domain: string;
  type: string;
  value: string;
  ttl: number;
};
type DnsTestResult = {
  success: boolean;
  domain: string;
  server: string;
  port: number;
  transport: "udp" | "tcp";
  recordType: string;
  status: string;
  outcome: DnsTestOutcome;
  latencyMs: number;
  answers: string[];
  raw: string;
  error?: string;
};
type DnsTestOutcome = "answered" | "no_data" | "nxdomain" | "server_error" | "refused" | "transport_error";
type ToggleResult = Partial<DnsStatus> & { enabled: boolean };
type CronResult = {
  syncEnabled: boolean;
  syncCron?: string;
  config?: DnsConfig;
};
type SaveConfigResult = DnsConfig | { config: DnsConfig; status?: DnsStatus } | void;

const service = mosdnsService as ServiceModule;
const DNS_STATUS_ERROR_MESSAGE = "DNS 状态读取失败";

let dnsConfig: DnsConfig = cloneConfig(mosdnsService.DEFAULT_DNS_CONFIG);
let lastSyncTime: string | null = dnsConfig.smart.lastSyncTime;

function cloneConfig(config: DnsConfig): DnsConfig {
  return JSON.parse(JSON.stringify(config)) as DnsConfig;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "未知错误";
}

function sendData<T>(res: Response, data: T): void {
  res.json({ success: true, data });
}

function sendError(
  res: Response,
  status: number,
  code: ErrorCode,
  message: string,
): void {
  res.status(status).json({ success: false, error: { code, message } });
}

function sendCaughtError(res: Response, fallbackMessage: string, err: unknown): void {
  if (isServiceError(err)) {
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  console.error(`${fallbackMessage}:`, err);
  sendError(res, 500, "SYSTEM_ERROR", fallbackMessage);
}

function serviceFn<T extends (...args: never[]) => unknown>(name: string): T | null {
  let fn: unknown;
  try {
    fn = service[name];
  } catch {
    return null;
  }
  return typeof fn === "function" ? (fn as T) : null;
}

function isDnsConfig(value: unknown): value is DnsConfig {
  const candidate = value as Partial<DnsConfig> | null;
  return !!candidate
    && (candidate.mode === "smart" || candidate.mode === "proxy")
    && typeof candidate.enabled === "boolean"
    && (typeof candidate.listenAddress === "string" || Array.isArray(candidate.listenAddresses))
    && typeof candidate.listenPort === "number"
    && !!candidate.smart
    && !!candidate.proxy;
}

function isCronExpression(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.includes("\n") || value.includes("\r")) return false;
  const validateCronExpression = serviceFn<(cronExpr: string) => boolean>("validateCronExpression");
  if (validateCronExpression) {
    return validateCronExpression(value);
  }
  return value.trim().split(/\s+/).length === 5;
}

function isValidTestDomain(value: string): boolean {
  const domain = value.trim().replace(/\.$/, "");
  if (!domain || domain.length > 253) return false;
  return domain.split(".").every((label) =>
    label.length > 0
    && label.length <= 63
    && /^[a-zA-Z0-9_](?:[a-zA-Z0-9_-]*[a-zA-Z0-9_])?$/.test(label),
  );
}

function unsupportedResolverProtocol(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const protocol = value.trim().match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1]?.toLowerCase();
  return protocol && !["udp", "tcp"].includes(protocol) ? protocol : null;
}

function normalizeResolver(value: unknown): { server: string; port: number; transport: "udp" | "tcp" } | null {
  if (typeof value !== "string") return null;

  const protocolMatch = value.trim().match(/^(udp|tcp):\/\//i);
  const transport = protocolMatch?.[1]?.toLowerCase() === "tcp" ? "tcp" : "udp";
  let server = value.trim().replace(/^(udp|tcp):\/\//i, "");
  let port = 53;

  if (!server || /[\s/\\]/.test(server)) return null;

  const bracketMatch = server.match(/^\[([^\]]+)](?::(\d+))?$/);
  if (bracketMatch) {
    server = bracketMatch[1] ?? "";
    if (bracketMatch[2]) port = Number(bracketMatch[2]);
  } else {
    const hostPortMatch = server.match(/^([^:]+):(\d+)$/);
    if (hostPortMatch) {
      server = hostPortMatch[1] ?? "";
      port = Number(hostPortMatch[2]);
    }
  }

  if (!server || !/^[a-zA-Z0-9_.:-]+$/.test(server)) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

  return { server, port, transport };
}

function classifyDnsTestOutcome(exitCode: number, status: string, answers: string[]): DnsTestOutcome {
  if (exitCode !== 0 || status === "FAILED") return "transport_error";
  if (status === "NOERROR") return answers.length > 0 ? "answered" : "no_data";
  if (status === "NXDOMAIN") return "nxdomain";
  if (status === "REFUSED") return "refused";
  return "server_error";
}

function dnsTestErrorMessage(outcome: DnsTestOutcome, status: string, recordType: string, raw: string): string | undefined {
  if (outcome === "answered") return undefined;
  if (outcome === "no_data") return `上游返回 NOERROR，但没有 ${recordType} 记录`;
  if (outcome === "nxdomain") return "域名不存在 (NXDOMAIN)";
  if (outcome === "refused") return "上游拒绝查询 (REFUSED)";
  if (outcome === "transport_error") return raw || "DNS 查询失败";
  return `上游返回 ${status}`;
}

const DNS_TYPE_CODES: Record<string, number> = {
  A: 1,
  CNAME: 5,
  TXT: 16,
  AAAA: 28,
};

const DNS_STATUS_BY_RCODE: Record<number, string> = {
  0: "NOERROR",
  1: "FORMERR",
  2: "SERVFAIL",
  3: "NXDOMAIN",
  4: "NOTIMP",
  5: "REFUSED",
};

interface DnsWireResult {
  status: string;
  answers: string[];
  raw: string;
}

function dnsTypeName(type: number): string {
  const found = Object.entries(DNS_TYPE_CODES).find(([, code]) => code === type);
  return found?.[0] ?? `TYPE${type}`;
}

function buildDnsQuery(domain: string, recordType: string): { id: number; packet: Buffer } {
  const id = randomInt(0, 0x10000);
  const labels = domain.replace(/\.$/, "").split(".");
  const qnameLength = labels.reduce((total, label) => total + 1 + Buffer.byteLength(label, "ascii"), 1);
  const packet = Buffer.alloc(12 + qnameLength + 4);

  packet.writeUInt16BE(id, 0);
  packet.writeUInt16BE(0x0100, 2);
  packet.writeUInt16BE(1, 4);
  packet.writeUInt16BE(0, 6);
  packet.writeUInt16BE(0, 8);
  packet.writeUInt16BE(0, 10);

  let offset = 12;
  for (const label of labels) {
    const labelLength = Buffer.byteLength(label, "ascii");
    packet[offset++] = labelLength;
    packet.write(label, offset, labelLength, "ascii");
    offset += labelLength;
  }
  packet[offset++] = 0;
  packet.writeUInt16BE(DNS_TYPE_CODES[recordType] ?? DNS_TYPE_CODES.A, offset);
  offset += 2;
  packet.writeUInt16BE(1, offset);

  return { id, packet };
}

function readDnsName(packet: Buffer, offset: number): { name: string; nextOffset: number } | null {
  const labels: string[] = [];
  let cursor = offset;
  let nextOffset = offset;
  let jumped = false;
  let pointerCount = 0;

  while (cursor < packet.length) {
    const length = packet[cursor];
    if (length === undefined) return null;

    if ((length & 0xc0) === 0xc0) {
      if (cursor + 1 >= packet.length) return null;
      const pointer = ((length & 0x3f) << 8) | packet[cursor + 1]!;
      if (pointer >= packet.length || pointerCount++ > 32) return null;
      if (!jumped) nextOffset = cursor + 2;
      cursor = pointer;
      jumped = true;
      continue;
    }

    if ((length & 0xc0) !== 0) return null;

    if (length === 0) {
      if (!jumped) nextOffset = cursor + 1;
      return { name: labels.join("."), nextOffset };
    }

    const labelStart = cursor + 1;
    const labelEnd = labelStart + length;
    if (labelEnd > packet.length) return null;
    labels.push(packet.subarray(labelStart, labelEnd).toString("ascii"));
    cursor = labelEnd;
    if (!jumped) nextOffset = cursor;
  }

  return null;
}

function formatIpv6(bytes: Buffer): string {
  const groups: string[] = [];
  for (let index = 0; index < 16; index += 2) {
    groups.push(bytes.readUInt16BE(index).toString(16));
  }
  return groups.join(":");
}

function parseDnsRdata(packet: Buffer, type: number, rdataOffset: number, rdLength: number): string | null {
  const rdata = packet.subarray(rdataOffset, rdataOffset + rdLength);

  if (type === DNS_TYPE_CODES.A && rdata.length === 4) {
    return [...rdata].join(".");
  }

  if (type === DNS_TYPE_CODES.AAAA && rdata.length === 16) {
    return formatIpv6(rdata);
  }

  if (type === DNS_TYPE_CODES.CNAME) {
    return readDnsName(packet, rdataOffset)?.name ?? null;
  }

  if (type === DNS_TYPE_CODES.TXT) {
    const chunks: string[] = [];
    let offset = 0;
    while (offset < rdata.length) {
      const length = rdata[offset];
      if (length === undefined || offset + 1 + length > rdata.length) return null;
      chunks.push(rdata.subarray(offset + 1, offset + 1 + length).toString("utf8"));
      offset += 1 + length;
    }
    return chunks.map((chunk) => `"${chunk.replace(/"/g, '\\"')}"`).join(" ");
  }

  return null;
}

function parseDnsResponse(packet: Buffer, expectedId: number): DnsWireResult {
  if (packet.length < 12) {
    throw new Error("DNS 响应过短");
  }

  const id = packet.readUInt16BE(0);
  if (id !== expectedId) {
    throw new Error("DNS 响应 ID 不匹配");
  }

  const flags = packet.readUInt16BE(2);
  const status = DNS_STATUS_BY_RCODE[flags & 0x0f] ?? `RCODE_${flags & 0x0f}`;
  const questionCount = packet.readUInt16BE(4);
  const answerCount = packet.readUInt16BE(6);
  const answers: string[] = [];
  let offset = 12;

  for (let index = 0; index < questionCount; index += 1) {
    const name = readDnsName(packet, offset);
    if (!name || name.nextOffset + 4 > packet.length) {
      throw new Error("DNS Question 区解析失败");
    }
    offset = name.nextOffset + 4;
  }

  for (let index = 0; index < answerCount; index += 1) {
    const name = readDnsName(packet, offset);
    if (!name || name.nextOffset + 10 > packet.length) break;
    offset = name.nextOffset;

    const type = packet.readUInt16BE(offset);
    const rrClass = packet.readUInt16BE(offset + 2);
    const ttl = packet.readUInt32BE(offset + 4);
    const rdLength = packet.readUInt16BE(offset + 8);
    const rdataOffset = offset + 10;
    offset = rdataOffset + rdLength;
    if (offset > packet.length) break;

    const value = parseDnsRdata(packet, type, rdataOffset, rdLength);
    if (!value) continue;

    const className = rrClass === 1 ? "IN" : `CLASS${rrClass}`;
    answers.push(`${name.name || "."}\t${ttl}\t${className}\t${dnsTypeName(type)}\t${value}`);
  }

  return {
    status,
    answers,
    raw: [`status: ${status}`, `answers: ${answers.length}`, ...answers].join("\n"),
  };
}

async function queryDnsUdp(server: string, port: number, packet: Buffer, id: number): Promise<DnsWireResult> {
  const socketType = server.includes(":") && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(server) ? "udp6" : "udp4";

  return new Promise((resolve, reject) => {
    const socket = createSocket(socketType);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("DNS UDP 查询超时"));
    }, 5_000);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.close();
    };

    socket.on("message", (message) => {
      if (message.length >= 2 && message.readUInt16BE(0) !== id) return;
      try {
        const result = parseDnsResponse(message, id);
        cleanup();
        resolve(result);
      } catch (error) {
        cleanup();
        reject(error);
      }
    });

    socket.on("error", (error) => {
      cleanup();
      reject(error);
    });

    socket.send(packet, port, server, (error) => {
      if (!error) return;
      cleanup();
      reject(error);
    });
  });
}

async function queryDnsTcp(server: string, port: number, packet: Buffer, id: number): Promise<DnsWireResult> {
  const frame = Buffer.alloc(packet.length + 2);
  frame.writeUInt16BE(packet.length, 0);
  packet.copy(frame, 2);

  return new Promise((resolve, reject) => {
    const socket = new Socket();
    const chunks: Buffer[] = [];
    let totalLength = 0;
    let expectedLength: number | null = null;

    const cleanup = () => {
      socket.removeAllListeners();
      socket.destroy();
    };

    socket.setTimeout(5_000);
    socket.on("timeout", () => {
      cleanup();
      reject(new Error("DNS TCP 查询超时"));
    });

    socket.on("error", (error) => {
      cleanup();
      reject(error);
    });

    socket.on("data", (chunk) => {
      chunks.push(chunk);
      totalLength += chunk.length;
      const buffer = Buffer.concat(chunks, totalLength);
      if (expectedLength === null && buffer.length >= 2) {
        expectedLength = buffer.readUInt16BE(0);
      }
      if (expectedLength === null || buffer.length < expectedLength + 2) return;

      try {
        const result = parseDnsResponse(buffer.subarray(2, expectedLength + 2), id);
        cleanup();
        resolve(result);
      } catch (error) {
        cleanup();
        reject(error);
      }
    });

    socket.connect(port, server, () => {
      socket.write(frame);
    });
  });
}

async function queryDnsDoh(domain: string, recordType: string): Promise<DnsWireResult> {
  const endpoints = [
    `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(recordType)}`,
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(recordType)}`,
  ];

  let lastError: Error | null = null;
  for (const url of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/dns-json" },
        signal: controller.signal,
      });
      if (!response.ok) {
        lastError = new Error(`DoH 查询失败 (HTTP ${response.status})`);
        continue;
      }
      const data = (await response.json()) as {
        Status?: number;
        Answer?: Array<{ name?: string; type?: number; TTL?: number; data?: string }>;
      };
      const rcode = typeof data.Status === "number" ? data.Status : 0;
      const status = DNS_STATUS_BY_RCODE[rcode] ?? `RCODE_${rcode}`;
      const answers = (data.Answer ?? [])
        .filter((item) => item.data)
        .map((item) => {
          const name = (item.name || domain).replace(/\.$/, "");
          const ttl = typeof item.TTL === "number" ? item.TTL : 300;
          const typeName = typeof item.type === "number" ? dnsTypeName(item.type) : recordType;
          return `${name}\t${ttl}\tIN\t${typeName}\t${item.data}`;
        });

      return {
        status,
        answers,
        raw: [`status: ${status}`, `answers: ${answers.length}`, ...answers].join("\n"),
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error("DNS 查询失败");
}

function queryStaticHostsFallback(domain: string, recordType: string, config: DnsConfig): DnsWireResult | null {
  if (recordType !== "A") return null;
  const normalized = domain.trim().toLowerCase().replace(/\.$/, "");
  const matched = config.staticHosts.find((record) => record.domain.trim().toLowerCase().replace(/\.$/, "") === normalized);
  if (!matched || matched.ips.length === 0) return null;

  const answers = matched.ips.map((ip) => `${normalized}\t60\tIN\tA\t${ip}`);
  return {
    status: "NOERROR",
    answers,
    raw: [`status: NOERROR`, `answers: ${answers.length}`, ...answers].join("\n"),
  };
}

function recordAnswersToMockCache(result: DnsWireResult): void {
  const cacheEntries: CacheEntry[] = [];
  for (const line of result.answers) {
    const parts = line.split("\t");
    if (parts.length < 5) continue;
    cacheEntries.push({
      domain: parts[0]!,
      ttl: Number(parts[1]) || 300,
      type: parts[3]!,
      value: parts.slice(4).join("\t"),
    });
  }
  if (cacheEntries.length > 0) {
    mosdnsService.recordMockCacheEntries(cacheEntries);
  }
}

async function queryDns(
  domain: string,
  resolver: { server: string; port: number; transport: "udp" | "tcp" },
  recordType: string,
): Promise<DnsWireResult> {
  const hasSystemd = await mosdnsService.isSystemdAvailable();
  const currentConfig = hasSystemd ? null : await getConfig();
  const isLocalListener = !!currentConfig && (
    resolver.port === currentConfig.listenPort
    && (currentConfig.listenAddresses.includes(resolver.server)
      || resolver.server === currentConfig.listenAddress
      || resolver.server === "127.0.0.1"
      || resolver.server === "0.0.0.0")
  );

  if (!hasSystemd && isLocalListener && currentConfig) {
    const status = await getStatus();
    if (!status.running) {
      throw new Error("mosdns 服务未运行，请先启用服务");
    }

    const staticMatch = queryStaticHostsFallback(domain, recordType, currentConfig);
    if (staticMatch) {
      recordAnswersToMockCache(staticMatch);
      return staticMatch;
    }

    const dohResult = await queryDnsDoh(domain, recordType);
    recordAnswersToMockCache(dohResult);
    return dohResult;
  }

  const { id, packet } = buildDnsQuery(domain, recordType);
  try {
    return await (resolver.transport === "tcp"
      ? queryDnsTcp(resolver.server, resolver.port, packet, id)
      : queryDnsUdp(resolver.server, resolver.port, packet, id));
  } catch (wireError) {
    if (hasSystemd) {
      throw wireError;
    }

    const dohResult = await queryDnsDoh(domain, recordType);
    return dohResult;
  }
}

function normalizeStatus(value: Partial<DnsStatus>): DnsStatus {
  return {
    enabled: !!value.enabled,
    running: !!value.running,
    uptime: value.uptime ?? "",
    queries: value.queries ?? 0,
    cacheHits: value.cacheHits ?? 0,
    cacheMisses: value.cacheMisses ?? 0,
    ...(typeof value.serviceEnabled === "boolean" ? { serviceEnabled: value.serviceEnabled } : {}),
    ...(typeof value.activeState === "string" ? { activeState: value.activeState } : {}),
    ...(typeof value.unitExists === "boolean" ? { unitExists: value.unitExists } : {}),
    ...(value.mode === "smart" || value.mode === "proxy" ? { mode: value.mode } : {}),
    ...(value.listenAddress ? { listenAddress: value.listenAddress } : {}),
    ...(Array.isArray(value.listenAddresses) ? { listenAddresses: value.listenAddresses } : {}),
    ...(typeof value.listenPort === "number" ? { listenPort: value.listenPort } : {}),
    ...(Object.prototype.hasOwnProperty.call(value, "hostResolverAddress")
      ? { hostResolverAddress: value.hostResolverAddress ?? null }
      : {}),
    ...(Array.isArray(value.hostResolverAddresses) ? { hostResolverAddresses: value.hostResolverAddresses } : {}),
    ...(typeof value.configPath === "string" ? { configPath: value.configPath } : {}),
    ...(typeof value.webuiConfigPath === "string" ? { webuiConfigPath: value.webuiConfigPath } : {}),
    ...(value.degraded ? { degraded: true } : {}),
    ...(value.error ? { error: value.error } : {}),
  };
}

function normalizeSaveConfigResult(result: SaveConfigResult, fallback: DnsConfig): DnsConfig {
  if (!result) return fallback;
  return "config" in result ? result.config : result;
}

async function getConfig(): Promise<DnsConfig> {
  const getDnsConfig = serviceFn<() => Promise<DnsConfig>>("getDnsConfig")
    ?? serviceFn<() => Promise<DnsConfig>>("readDnsConfig");

  if (getDnsConfig) {
    dnsConfig = await getDnsConfig();
  }

  return dnsConfig;
}

async function saveConfig(config: DnsConfig): Promise<DnsConfig> {
  const saveDnsConfig = serviceFn<(config: DnsConfig) => Promise<SaveConfigResult>>("saveDnsConfig")
    ?? serviceFn<(config: DnsConfig) => Promise<SaveConfigResult>>("setDnsConfig");

  if (saveDnsConfig) {
    dnsConfig = normalizeSaveConfigResult(await saveDnsConfig(config), config);
    lastSyncTime = dnsConfig.smart.lastSyncTime;
    return dnsConfig;
  }

  const savedConfig = await mosdnsService.writeMosdnsConfig(config) ?? config;
  await setCron(savedConfig.smart.syncEnabled, savedConfig.smart.syncCron);
  if (savedConfig.enabled && savedConfig.listenPort === 53) {
    await mosdnsService.takeoverHostDNS(savedConfig);
  }
  dnsConfig = savedConfig;
  lastSyncTime = savedConfig.smart.lastSyncTime;
  return dnsConfig;
}

async function getStatus(): Promise<DnsStatus> {
  const getDnsStatus = serviceFn<() => Promise<DnsStatus>>("getDnsStatus")
    ?? serviceFn<() => Promise<DnsStatus>>("getMosdnsStatus");

  if (getDnsStatus) {
    return normalizeStatus(await getDnsStatus());
  }

  let running = false;
  let enabled = dnsConfig.enabled;
  let degraded = false;
  let error: string | undefined;

  try {
    running = (await execLine("systemctl", ["is-active", "mosdns"])).trim() === "active";
  } catch (err) {
    console.error("读取 mosdns 运行状态失败:", err);
    degraded = true;
    error = DNS_STATUS_ERROR_MESSAGE;
  }

  try {
    enabled = (await execLine("systemctl", ["is-enabled", "mosdns"])).trim() === "enabled";
  } catch (err) {
    console.error("读取 mosdns 自启状态失败:", err);
    degraded = true;
    error = error ?? DNS_STATUS_ERROR_MESSAGE;
  }

  return normalizeStatus({ enabled, running, degraded, error });
}

async function setEnabled(targetEnabled: boolean): Promise<ToggleResult> {
  const setDnsEnabled = serviceFn<(enabled: boolean) => Promise<ToggleResult>>("setDnsEnabled")
    ?? serviceFn<(enabled: boolean) => Promise<ToggleResult>>("setMosdnsEnabled");

  if (setDnsEnabled) {
    const result = await setDnsEnabled(targetEnabled);
    dnsConfig = { ...dnsConfig, enabled: result.enabled };
    return result;
  }

  const toggleDns = serviceFn<(enabled?: boolean) => Promise<ToggleResult>>("toggleDns")
    ?? serviceFn<(enabled?: boolean) => Promise<ToggleResult>>("toggleMosdns");

  if (toggleDns) {
    const result = await toggleDns(targetEnabled);
    dnsConfig = { ...dnsConfig, enabled: result.enabled };
    return result;
  }

  if (targetEnabled) {
    await execLine("systemctl", ["enable", "mosdns"]);
    await execLine("systemctl", ["start", "mosdns"]);
    if (dnsConfig.listenPort === 53) {
      await mosdnsService.takeoverHostDNS(dnsConfig);
    }
  } else {
    await execLine("systemctl", ["stop", "mosdns"]);
    await execLine("systemctl", ["disable", "mosdns"]);
    await mosdnsService.restoreHostDNS();
  }

  dnsConfig = { ...dnsConfig, enabled: targetEnabled };
  return { enabled: targetEnabled, running: targetEnabled };
}

async function syncRuleAssets(): Promise<SyncResult> {
  const syncDnsAssets = serviceFn<() => Promise<SyncResult>>("syncDnsAssets")
    ?? serviceFn<() => Promise<SyncResult>>("syncAssets");

  const result = syncDnsAssets
    ? await syncDnsAssets()
    : await mosdnsService.syncAssets();

  if (result.success) {
    lastSyncTime = result.timestamp;
    dnsConfig = {
      ...dnsConfig,
      smart: { ...dnsConfig.smart, lastSyncTime },
    };
  }

  return { ...result, lastSyncTime };
}

async function setCron(enabled: boolean, cronExpr?: string): Promise<CronResult> {
  const setDnsCron = serviceFn<(enabled: boolean, cronExpr?: string) => Promise<CronResult>>("setDnsCron")
    ?? serviceFn<(enabled: boolean, cronExpr?: string) => Promise<CronResult>>("setAssetCron")
    ?? serviceFn<(enabled: boolean, cronExpr?: string) => Promise<CronResult>>("updateAssetCron");

  if (setDnsCron) {
    const result = await setDnsCron(enabled, cronExpr);
    if (result.config) {
      dnsConfig = result.config;
    } else {
      dnsConfig = {
        ...dnsConfig,
        smart: {
          ...dnsConfig.smart,
          syncEnabled: result.syncEnabled,
          syncCron: result.syncCron ?? dnsConfig.smart.syncCron,
        },
      };
    }
    return {
      syncEnabled: dnsConfig.smart.syncEnabled,
      syncCron: dnsConfig.smart.syncCron,
      config: dnsConfig,
    };
  }

  if (enabled) {
    await mosdnsService.enableAssetCron(cronExpr ?? dnsConfig.smart.syncCron);
  } else {
    await mosdnsService.disableAssetCron();
  }

  dnsConfig = {
    ...dnsConfig,
    smart: {
      ...dnsConfig.smart,
      syncEnabled: enabled,
      syncCron: cronExpr ?? dnsConfig.smart.syncCron,
    },
  };
  return {
    syncEnabled: dnsConfig.smart.syncEnabled,
    syncCron: dnsConfig.smart.syncCron,
    config: dnsConfig,
  };
}

async function getLogs(limit: number): Promise<string[]> {
  const getDnsLogs = serviceFn<(limit?: number) => Promise<string[]>>("getDnsLogs")
    ?? serviceFn<(limit?: number) => Promise<string[]>>("getMosdnsLogs");

  if (getDnsLogs) {
    return await getDnsLogs(limit);
  }

  const journal = await execLine("journalctl", [
    "-u",
    "mosdns",
    "--no-pager",
    "-n",
    String(limit),
  ]);
  return journal.split("\n").filter(Boolean).slice(-limit);
}

async function getCache(): Promise<CacheEntry[]> {
  const getDnsCache = serviceFn<() => Promise<CacheEntry[]>>("getDnsCache")
    ?? serviceFn<() => Promise<CacheEntry[]>>("listDnsCache")
    ?? serviceFn<() => Promise<CacheEntry[]>>("listMosdnsCache");

  return getDnsCache ? await getDnsCache() : [];
}

async function clearCache(): Promise<{ message: string; running?: boolean }> {
  const clearDnsCache = serviceFn<() => Promise<{ message: string; running?: boolean }>>("clearDnsCache")
    ?? serviceFn<() => Promise<{ message: string; running?: boolean }>>("clearMosdnsCache");

  if (clearDnsCache) {
    return await clearDnsCache();
  }

  await execLine("systemctl", ["restart", "mosdns"]);
  return { message: "DNS 缓存已清除", running: true };
}

async function testDnsResolution(domain: string, resolver: string, recordType = "A"): Promise<DnsTestResult> {
  const normalizedDomain = domain.trim();
  const unsupportedProtocol = unsupportedResolverProtocol(resolver);
  const normalizedResolver = normalizeResolver(resolver);
  const normalizedRecordType = recordType.trim().toUpperCase() || "A";

  if (!isValidTestDomain(normalizedDomain)) {
    throw new Error("测试域名不合法");
  }

  if (unsupportedProtocol) {
    throw new Error("解析测试当前只支持普通 DNS（udp:// 或 tcp://）；DoT/DoH 请通过 mosdns 监听地址测试整条链路");
  }

  if (!normalizedResolver) {
    throw new Error("解析服务器不合法");
  }

  if (!["A", "AAAA", "CNAME", "TXT"].includes(normalizedRecordType)) {
    throw new Error("记录类型不合法");
  }

  const start = Date.now();
  let status = "FAILED";
  let answers: string[] = [];
  let raw = "";
  let exitCode = 0;

  try {
    const result = await queryDns(normalizedDomain, normalizedResolver, normalizedRecordType);
    status = result.status;
    answers = result.answers;
    raw = result.raw;
  } catch (error) {
    exitCode = 1;
    raw = error instanceof Error ? error.message : String(error);
  }

  const latencyMs = Date.now() - start;
  const outcome = classifyDnsTestOutcome(exitCode, status, answers);
  const error = dnsTestErrorMessage(outcome, status, normalizedRecordType, raw);

  return {
    success: outcome === "answered",
    domain: normalizedDomain,
    server: normalizedResolver.server,
    port: normalizedResolver.port,
    transport: normalizedResolver.transport,
    recordType: normalizedRecordType,
    status,
    outcome,
    latencyMs,
    answers,
    raw,
    ...(error ? { error } : {}),
  };
}

// ---- GET /config ----
router.get("/config", async (_req, res) => {
  try {
    sendData(res, await getConfig());
  } catch (err) {
    sendCaughtError(res, "读取 DNS 配置失败", err);
  }
});

// ---- PUT /config ----
router.put("/config", async (req, res) => {
  const body = req.body as unknown;
  if (!isDnsConfig(body)) {
    sendError(res, 400, "VALIDATION_ERROR", "无效 DNS 配置");
    return;
  }

  try {
    sendData(res, await saveConfig(body));
  } catch (err) {
    sendCaughtError(res, "保存 DNS 配置失败", err);
  }
});

// ---- GET /status ----
router.get("/status", async (_req, res) => {
  try {
    sendData(res, await getStatus());
  } catch (err) {
    console.error("读取 DNS 状态失败:", err);
    sendData(res, normalizeStatus({
      enabled: dnsConfig.enabled,
      running: false,
      degraded: true,
      error: DNS_STATUS_ERROR_MESSAGE,
    }));
  }
});

// ---- POST /toggle ----
router.post("/toggle", async (req, res) => {
  try {
    const requested = typeof req.body?.enabled === "boolean"
      ? req.body.enabled
      : !(await getStatus()).running;
    const result = await setEnabled(requested);
    const status = await getStatus().catch(() => null);
    sendData(res, status ? { ...status, enabled: result.enabled } : result);
  } catch (err) {
    sendCaughtError(res, "切换 mosdns 状态失败", err);
  }
});

// ---- GET /cache ----
router.get("/cache", async (_req, res) => {
  try {
    sendData(res, await getCache());
  } catch {
    sendData(res, []);
  }
});

// ---- POST /cache/clear ----
router.post("/cache/clear", async (_req, res) => {
  try {
    sendData(res, await clearCache());
  } catch (err) {
    sendCaughtError(res, "清除 DNS 缓存失败", err);
  }
});

// ---- POST /test ----
router.post("/test", async (req, res) => {
  const domain = typeof req.body?.domain === "string" ? req.body.domain : "";
  const server = typeof req.body?.server === "string" ? req.body.server : "";
  const recordType = typeof req.body?.recordType === "string" ? req.body.recordType : "A";

  try {
    sendData(res, await testDnsResolution(domain, server, recordType));
  } catch (err) {
    const message = errorMessage(err);
    if (message.includes("不合法") || message.includes("只支持普通 DNS")) {
      sendError(res, 400, "VALIDATION_ERROR", message);
      return;
    }
    sendCaughtError(res, "DNS 解析测试失败", err);
  }
});

// ---- GET /logs ----
router.get("/logs", async (req, res) => {
  const limit = Math.max(1, Math.min(Number(req.query.limit) || 20, 200));
  try {
    sendData(res, await getLogs(limit));
  } catch {
    sendData(res, []);
  }
});

// ---- POST /sync (手动同步资产) ----
router.post("/sync", async (_req, res) => {
  try {
    const result = await syncRuleAssets();
    sendData(res, result);
  } catch (err) {
    sendCaughtError(res, "同步 DNS 规则资产失败", err);
  }
});

// ---- PUT /cron (定时同步) ----
router.put("/cron", async (req, res) => {
  const enabled = !!req.body?.enabled;
  const cronExpr = typeof req.body?.cronExpr === "string"
    ? req.body.cronExpr.trim()
    : dnsConfig.smart.syncCron;

  if (enabled && !isCronExpression(cronExpr)) {
    sendError(res, 400, "VALIDATION_ERROR", "无效 cron 表达式");
    return;
  }

  try {
    sendData(res, await setCron(enabled, cronExpr));
  } catch (err) {
    sendCaughtError(res, "更新 DNS 规则同步计划失败", err);
  }
});

export default router;
