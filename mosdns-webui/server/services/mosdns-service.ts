import { chmod, mkdir, readdir, rename, rm } from "fs/promises";
import { networkInterfaces } from "os";
import { dirname } from "path";
import { ServiceError } from "../errors";
import { writeTextFile, readTextFile, fileExists } from "../exec/file";
import { execCommand, execLine } from "../exec/shell";
import { parseMosdnsCacheDump, type CacheEntry } from "./mosdns-cache-parser";

export type { CacheEntry } from "./mosdns-cache-parser";

// ---- Backend-owned DNS types ----

/** 自定义规则 */
export interface DiyRule {
  id: string;
  name: string;
  enabled?: boolean;
  domainList: string;       // 每行一个域名
  dnsUpstream: string[];    // 最多两个上游 DNS
}

/** 智能 DNS 配置 */
export interface SmartDnsConfig {
  localDnsServers: string[];
  remoteDnsServers: string[];
  rules: DiyRule[];
  syncEnabled: boolean;
  syncCron: string;
  lastSyncTime: string | null;
}

/** 代理 DNS 配置 */
export interface ProxyDnsConfig {
  defaultDnsServers: string[];
  rules: DiyRule[];
}

/** 静态 A 记录解析 */
export interface StaticHostRecord {
  id: string;
  domain: string;
  ips: string[];
}

/** 完整 DNS 配置 */
export interface DnsConfig {
  mode: "smart" | "proxy";
  enabled: boolean;
  listenMode: "custom";
  listenAddress: string;
  listenAddresses: string[];
  listenPort: number;
  staticHosts: StaticHostRecord[];
  smart: SmartDnsConfig;
  proxy: ProxyDnsConfig;
}

export interface MosdnsStatus {
  enabled: boolean;
  running: boolean;
  serviceEnabled: boolean;
  activeState: string;
  unitExists: boolean;
  mode: DnsConfig["mode"];
  listenAddress: string;
  listenAddresses: string[];
  listenPort: number;
  hostResolverAddress: string | null;
  hostResolverAddresses: string[];
  configPath: string;
  webuiConfigPath: string;
  error?: string;
}

export interface MosdnsCommandResult {
  success: boolean;
  message: string;
}

export interface MosdnsSyncResult extends MosdnsCommandResult {
  timestamp: string;
  failedAssets?: string[];
}

// ---- Fixed paths ----

const MOSDNS_DIR = "/etc/mosdns";
const MOSDNS_RUNTIME_DIR = "/var/lib/mosdns";
const ASSETS_DIR = `${MOSDNS_DIR}/assets`;
const RULES_DIR = `${MOSDNS_DIR}/rules`;
const HOSTS_DIR = `${MOSDNS_DIR}/hosts`;
const SYNC_SCRIPT_PATH = "/usr/local/bin/mosdns-sync-assets";
const CRON_PATH = "/etc/cron.d/mosdns-asset-sync";
const MOSDNS_API_ADDR = "127.0.0.1:9091";
const MOSDNS_CACHE_DUMP_TIMEOUT_MS = 5_000;
const MOSDNS_CACHE_DUMP_PATH = `${MOSDNS_RUNTIME_DIR}/cache.dump`;
const LEGACY_MOSDNS_CACHE_DUMP_PATH = `${MOSDNS_DIR}/cache.dump`;
const LOG_ROOT = process.env.LOG_ROOT || "/var/log/mosdns-webui";

export const MOSDNS_CONFIG_PATH = `${MOSDNS_DIR}/config.yaml`;
export const WEBUI_CONFIG_PATH = `${MOSDNS_DIR}/webui-config.json`;
export const STATIC_HOSTS_PATH = `${HOSTS_DIR}/webui-hosts.txt`;
const RESOLV_BACKUP_PATH = "/etc/resolv.conf.mosdns.bak";
const RULES_MANIFEST_PATH = `${RULES_DIR}/.webui-managed-rules.json`;

// ---- Built-in rule asset paths ----

export const ASSET_PATHS = {
  geositeCn: `${ASSETS_DIR}/geosite_cn.txt`,
  geositeNoCn: `${ASSETS_DIR}/geosite_no_cn.txt`,
  gfw: `${ASSETS_DIR}/gfw.txt`,
  aiDomains: `${ASSETS_DIR}/ai_domains.txt`,
  geoipCn: `${ASSETS_DIR}/geoip_cn.txt`,
} as const;

const ASSET_SOURCES = [
  {
    name: "geosite_cn",
    path: ASSET_PATHS.geositeCn,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/direct-list.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/direct-list.txt",
    ],
  },
  {
    name: "geosite_no_cn",
    path: ASSET_PATHS.geositeNoCn,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/proxy-list.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/proxy-list.txt",
    ],
  },
  {
    name: "gfw",
    path: ASSET_PATHS.gfw,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/gfw.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/gfw.txt",
    ],
  },
  {
    name: "geoip_cn",
    path: ASSET_PATHS.geoipCn,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/geoip@release/text/cn.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/geoip/release/text/cn.txt",
    ],
  },
] as const;

const AI_RULE_SOURCES = [
  {
    name: "OpenAI",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/OpenAI/OpenAI.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/OpenAI/OpenAI.list",
    ],
  },
  {
    name: "Claude",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Claude/Claude.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Claude/Claude.list",
    ],
  },
  {
    name: "Gemini",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Gemini/Gemini.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Gemini/Gemini.list",
    ],
  },
  {
    name: "Copilot",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Copilot/Copilot.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Copilot/Copilot.list",
    ],
  },
] as const;

// ---- Built-in defaults ----

const DEFAULT_LOCAL_DNS_SERVERS = ["119.29.29.29", "223.5.5.5"];
const LEGACY_DOT_REMOTE_DNS_SERVERS = ["tls://8.8.8.8", "tls://1.1.1.1"];
const DEFAULT_REMOTE_DNS_SERVERS = [
  ...LEGACY_DOT_REMOTE_DNS_SERVERS,
  ...DEFAULT_LOCAL_DNS_SERVERS,
];

export const DEFAULT_DNS_CONFIG: DnsConfig = {
  mode: "smart",
  enabled: true,
  listenMode: "custom",
  listenAddress: "127.0.0.1",
  listenAddresses: ["127.0.0.1"],
  listenPort: 5353,
  staticHosts: [],
  smart: {
    localDnsServers: DEFAULT_LOCAL_DNS_SERVERS,
    remoteDnsServers: DEFAULT_REMOTE_DNS_SERVERS,
    rules: [
      {
        id: "github-accelerate",
        name: "GitHub 加速",
        domainList: [
          "github.com",
          "api.github.com",
          "raw.githubusercontent.com",
          "codeload.github.com",
          "github.io",
          "gist.githubusercontent.com",
          "objects.githubusercontent.com",
          "user-images.githubusercontent.com",
        ].join("\n"),
        dnsUpstream: DEFAULT_LOCAL_DNS_SERVERS,
      },
    ],
    syncEnabled: false,
    syncCron: "0 4 * * *",
    lastSyncTime: null,
  },
  proxy: {
    defaultDnsServers: DEFAULT_LOCAL_DNS_SERVERS,
    rules: [],
  },
};

interface RuntimeRule {
  rule: DiyRule;
  safeId: string;
  domainTag: string;
  forwardTag: string;
  filePath: string;
}

function cloneDefaultConfig(): DnsConfig {
  return JSON.parse(JSON.stringify(DEFAULT_DNS_CONFIG)) as DnsConfig;
}

function cleanScalar(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
}

function normalizeStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];

  return value.map(cleanScalar).filter(Boolean);
}

function normalizeDomainList(value: unknown): string {
  return String(value ?? "")
    .split(/\r?\n/)
    .map(cleanScalar)
    .filter((line) => line && !line.startsWith("#"))
    .join("\n");
}

export function safeRuleId(value: unknown, fallback: string): string {
  const safe = cleanScalar(value)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  return safe || fallback;
}

function uniqueRuleId(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }

  for (let index = 2; ; index += 1) {
    const candidate = `${base}-${index}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
}

function normalizeRules(value: unknown): DiyRule[] {
  if (!Array.isArray(value)) return [];

  const used = new Set<string>();
  const rules: DiyRule[] = [];

  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== "object") continue;

    const rule = raw as Partial<DiyRule>;
    const domainList = normalizeDomainList(rule.domainList);
    const dnsUpstream = normalizeStringArray(rule.dnsUpstream, []).slice(0, 2);

    if (!domainList || dnsUpstream.length === 0) continue;

    const fallbackId = `rule-${index + 1}`;
    const id = uniqueRuleId(safeRuleId(rule.id || rule.name, fallbackId), used);
    const name = cleanScalar(rule.name) || id;

    rules.push({
      id,
      name,
      enabled: rule.enabled !== false,
      domainList,
      dnsUpstream,
    });
  }

  return rules;
}

function normalizeIpList(value: unknown): string[] {
  const rawValues = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,\s]+/)
      : [];
  const ips: string[] = [];
  const seen = new Set<string>();

  for (const rawValue of rawValues) {
    const ip = cleanScalar(rawValue);
    if (!ip || seen.has(ip)) continue;
    seen.add(ip);
    ips.push(ip);
  }

  return ips;
}

function uniqueScalars(values: string[]): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    const clean = cleanScalar(value);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    normalized.push(clean);
  }

  return normalized;
}

function normalizeListenAddresses(raw: Partial<DnsConfig>, defaults: DnsConfig): string[] {
  const explicitAddresses = Array.isArray(raw.listenAddresses)
    ? uniqueScalars(raw.listenAddresses.map((value) => String(value ?? "")))
    : [];
  if (explicitAddresses.length > 0) return explicitAddresses;

  const legacyAddress = cleanScalar(raw.listenAddress);
  if (legacyAddress) return [legacyAddress];

  return [...defaults.listenAddresses];
}

function normalizeStaticHosts(value: unknown): StaticHostRecord[] {
  if (!Array.isArray(value)) return [];

  const used = new Set<string>();
  const records: StaticHostRecord[] = [];

  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== "object") continue;

    const record = raw as Partial<StaticHostRecord>;
    const domain = cleanScalar(record.domain);
    const fallbackId = `host-${index + 1}`;
    const id = uniqueRuleId(safeRuleId(record.id || domain, fallbackId), used);

    records.push({
      id,
      domain,
      ips: normalizeIpList(record.ips),
    });
  }

  return records;
}

export function normalizeDnsConfig(value: unknown): DnsConfig {
  const defaults = cloneDefaultConfig();
  const raw = value && typeof value === "object" ? (value as Partial<DnsConfig>) : {};
  const rawSmart: Partial<SmartDnsConfig> = raw.smart && typeof raw.smart === "object" ? raw.smart : {};
  const rawProxy: Partial<ProxyDnsConfig> = raw.proxy && typeof raw.proxy === "object" ? raw.proxy : {};

  const listenPort = Number(raw.listenPort);
  const mode: DnsConfig["mode"] = raw.mode === "proxy" ? "proxy" : "smart";
  const listenAddresses = normalizeListenAddresses(raw, defaults);
  const listenAddress = listenAddresses[0] ?? defaults.listenAddress;

  const smart: SmartDnsConfig = {
    localDnsServers: normalizeStringArray(rawSmart.localDnsServers, defaults.smart.localDnsServers),
    remoteDnsServers: normalizeStringArray(rawSmart.remoteDnsServers, defaults.smart.remoteDnsServers),
    rules: normalizeRules(rawSmart.rules),
    syncEnabled: typeof rawSmart.syncEnabled === "boolean" ? rawSmart.syncEnabled : defaults.smart.syncEnabled,
    syncCron: cleanScalar(rawSmart.syncCron) || defaults.smart.syncCron,
    lastSyncTime: cleanScalar(rawSmart.lastSyncTime) || null,
  };

  return {
    mode,
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : defaults.enabled,
    listenMode: "custom",
    listenAddress,
    listenAddresses,
    listenPort: Number.isInteger(listenPort) && listenPort > 0 && listenPort <= 65535
      ? listenPort
      : defaults.listenPort,
    staticHosts: normalizeStaticHosts(raw.staticHosts),
    smart,
    proxy: {
      defaultDnsServers: normalizeStringArray(rawProxy.defaultDnsServers, defaults.proxy.defaultDnsServers),
      rules: normalizeRules(rawProxy.rules),
    },
  };
}

function isIpv4Address(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;

  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const octet = Number(part);
    return Number.isInteger(octet) && octet >= 0 && octet <= 255;
  });
}

function isWildcardIpv4Address(value: string): boolean {
  return value === "0.0.0.0";
}

function isLoopbackIpv4Address(value: string): boolean {
  const first = Number(value.split(".")[0]);
  return first === 127;
}

function getLocalIpv4Addresses(): Set<string> {
  const addresses = new Set<string>(["127.0.0.1"]);

  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && entry.address) {
        addresses.add(entry.address);
      }
    }
  }

  return addresses;
}

function parseIpAddrShowIpv4Addresses(output: string): string[] {
  return output
    .split("\n")
    .map((line) => line.match(/\binet\s+(\d{1,3}(?:\.\d{1,3}){3})\/\d+\b/)?.[1] ?? "")
    .filter(isIpv4Address);
}

async function getLiveLocalIpv4Addresses(): Promise<Set<string>> {
  const addresses = getLocalIpv4Addresses();

  try {
    const result = await execCommand("ip", ["-4", "-o", "addr", "show"], { timeoutMs: 2_000 });
    if (result.exitCode === 0) {
      for (const address of parseIpAddrShowIpv4Addresses(result.stdout)) {
        addresses.add(address);
      }
    }
  } catch {
    // Fall back to Node's os.networkInterfaces() snapshot.
  }

  return addresses;
}

export interface DnsListenResolveContext {
  localIpv4Addresses?: Iterable<string>;
}

async function getLocalAddressSet(context?: DnsListenResolveContext): Promise<Set<string>> {
  if (context?.localIpv4Addresses) {
    return new Set(context.localIpv4Addresses);
  }

  return getLiveLocalIpv4Addresses();
}

function validateCustomListenAddress(address: string, localIpv4Addresses: Set<string>): void {
  if (!isIpv4Address(address)) {
    throw new ServiceError("VALIDATION_ERROR", "监听地址必须是 IPv4 地址，无法保存");
  }

  if (isWildcardIpv4Address(address) || isLoopbackIpv4Address(address)) {
    return;
  }

  if (!localIpv4Addresses.has(address)) {
    throw new ServiceError("VALIDATION_ERROR", `监听地址 ${address} 不是本机 IPv4 地址，无法保存`);
  }
}

export async function resolveDnsListenAddresses(
  config: DnsConfig,
  context?: DnsListenResolveContext,
): Promise<string[]> {
  const normalized = normalizeDnsConfig(config);

  const addresses = uniqueScalars(normalized.listenAddresses);
  if (addresses.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "监听地址不能为空，无法保存");
  }

  const needsLocalAddressCheck = addresses.some((address) => {
    if (!isIpv4Address(address)) {
      throw new ServiceError("VALIDATION_ERROR", "监听地址必须是 IPv4 地址，无法保存");
    }

    return !isWildcardIpv4Address(address) && !isLoopbackIpv4Address(address);
  });
  const localIpv4Addresses = needsLocalAddressCheck
    ? await getLocalAddressSet(context)
    : new Set<string>();
  for (const address of addresses) {
    validateCustomListenAddress(address, localIpv4Addresses);
  }

  return addresses;
}

export async function resolveHostDnsAddresses(
  config: DnsConfig,
  context?: DnsListenResolveContext,
): Promise<string[]> {
  const normalized = normalizeDnsConfig(config);
  if (normalized.listenPort !== 53) return [];

  const listenAddresses = await resolveDnsListenAddresses(normalized, context);
  const hostResolverAddresses = listenAddresses.filter((address) => !isWildcardIpv4Address(address));
  if (hostResolverAddresses.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "没有可写入 resolv.conf 的具体 DNS 监听地址");
  }

  return hostResolverAddresses;
}

export function resolveHostDnsAddress(
  config: Pick<DnsConfig, "listenAddress" | "listenPort">,
  localIpv4Addresses: Iterable<string> = getLocalIpv4Addresses(),
): string | null {
  if (config.listenPort !== 53) return null;

  const listenAddress = cleanScalar(config.listenAddress);
  if (!isIpv4Address(listenAddress)) {
    throw new ServiceError("VALIDATION_ERROR", "监听地址必须是 IPv4 地址，无法接管宿主机 DNS");
  }

  if (isWildcardIpv4Address(listenAddress)) {
    return "127.0.0.1";
  }

  if (isLoopbackIpv4Address(listenAddress)) {
    return listenAddress;
  }

  if (new Set(localIpv4Addresses).has(listenAddress)) {
    return listenAddress;
  }

  throw new ServiceError("VALIDATION_ERROR", `监听地址 ${listenAddress} 不是本机 IPv4 地址，无法接管宿主机 DNS`);
}

function validateListenConfigForSave(config: DnsConfig): void {
  if (config.listenAddresses.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "监听地址不能为空，无法保存");
  }

  for (const address of config.listenAddresses) {
    if (!isIpv4Address(address)) {
      throw new ServiceError("VALIDATION_ERROR", "监听地址必须是 IPv4 地址，无法保存");
    }
  }
}

function validateStaticHostsForSave(staticHosts: StaticHostRecord[]): void {
  for (const record of staticHosts) {
    if (!record.domain || record.ips.length === 0 || !record.ips.every(isIpv4Address)) {
      throw new ServiceError("VALIDATION_ERROR", "静态解析记录不完整，无法保存");
    }
  }
}

function validateSmartCronForSave(config: SmartDnsConfig): void {
  if (config.syncEnabled && !validateCronExpression(config.syncCron)) {
    throw new ServiceError("VALIDATION_ERROR", "无效 cron 表达式");
  }
}

export function validateDnsConfigForSave(config: DnsConfig): void {
  validateListenConfigForSave(config);
  validateStaticHostsForSave(config.staticHosts);
  validateSmartCronForSave(config.smart);

  if (config.mode === "smart") {
    if (config.smart.localDnsServers.length === 0) {
      throw new ServiceError("VALIDATION_ERROR", "本地上游池不能为空，无法保存");
    }

    if (config.smart.remoteDnsServers.length === 0) {
      throw new ServiceError("VALIDATION_ERROR", "远端上游池不能为空，无法保存");
    }

    return;
  }

  if (config.proxy.defaultDnsServers.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "代理 DNS 默认上游池不能为空，无法保存");
  }
}

function quoteYaml(value: string): string {
  return JSON.stringify(value);
}

function tagFromSafeId(prefix: string, safeId: string): string {
  return `${prefix}_${safeId.replace(/[^a-z0-9_]+/g, "_")}`;
}

function tagFromListenAddress(prefix: string, address: string): string {
  return `${prefix}_${address.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "")}`;
}

function getActiveRuntimeRules(config: DnsConfig): RuntimeRule[] {
  const rules = (config.mode === "smart" ? config.smart.rules : config.proxy.rules)
    .filter((rule) => rule.enabled !== false);

  return rules.map((rule) => ({
    rule,
    safeId: rule.id,
    domainTag: tagFromSafeId("rule_domains", rule.id),
    forwardTag: tagFromSafeId("forward_rule", rule.id),
    filePath: `${RULES_DIR}/${rule.id}.txt`,
  }));
}

function pushDomainSet(lines: string[], tag: string, files: string[]): void {
  lines.push(`  - tag: ${tag}`);
  lines.push("    type: domain_set");
  lines.push("    args:");
  lines.push("      files:");
  for (const file of files) {
    lines.push(`        - ${quoteYaml(file)}`);
  }
  lines.push("");
}

function pushIpSet(lines: string[], tag: string, files: string[]): void {
  lines.push(`  - tag: ${tag}`);
  lines.push("    type: ip_set");
  lines.push("    args:");
  lines.push("      files:");
  for (const file of files) {
    lines.push(`        - ${quoteYaml(file)}`);
  }
  lines.push("");
}

function pushHosts(lines: string[], tag: string, files: string[]): void {
  lines.push(`  - tag: ${tag}`);
  lines.push("    type: hosts");
  lines.push("    args:");
  lines.push("      files:");
  for (const file of files) {
    lines.push(`        - ${quoteYaml(file)}`);
  }
  lines.push("");
}

function pushForward(lines: string[], tag: string, upstreams: string[]): void {
  lines.push(`  - tag: ${tag}`);
  lines.push("    type: forward");
  lines.push("    args:");
  lines.push(`      concurrent: ${Math.min(Math.max(upstreams.length, 1), 4)}`);
  lines.push("      upstreams:");
  for (const upstream of upstreams) {
    lines.push(`        - addr: ${quoteYaml(upstream)}`);
  }
  lines.push("");
}

function pushAcceptIfHasResponse(lines: string[]): void {
  lines.push("      - matches: has_resp");
  lines.push("        exec: accept");
}

function pushCustomRuleSequence(lines: string[], rules: RuntimeRule[]): void {
  for (const runtimeRule of rules) {
    lines.push(`      - matches: qname $${runtimeRule.domainTag}`);
    lines.push(`        exec: $${runtimeRule.forwardTag}`);
    pushAcceptIfHasResponse(lines);
  }
}

// ---- mosdns YAML rendering ----

/** 渲染完整的 mosdns v5 config.yaml */
export async function renderMosdnsConfig(
  config: DnsConfig,
  context?: DnsListenResolveContext,
): Promise<string> {
  const normalized = normalizeDnsConfig(config);
  const listenAddresses = await resolveDnsListenAddresses(normalized, context);
  const activeRules = getActiveRuntimeRules(normalized);
  const hasStaticHosts = normalized.staticHosts.length > 0;
  const lines: string[] = [
    "# Generated by mosdns WebUI",
    "",
    "log:",
    "  level: warn",
    "",
    "api:",
    `  http: ${quoteYaml(MOSDNS_API_ADDR)}`,
    "",
    "plugins:",
    "",
  ];

  lines.push("  - tag: cache");
  lines.push("    type: cache");
  lines.push("    args:");
  lines.push("      size: 102400");
  lines.push("      lazy_cache_ttl: 86400");
  lines.push(`      dump_file: ${quoteYaml(MOSDNS_CACHE_DUMP_PATH)}`);
  lines.push("      dump_interval: 600");
  lines.push("");

  if (normalized.mode === "smart") {
    pushDomainSet(lines, "geosite_cn", [ASSET_PATHS.geositeCn]);
    pushDomainSet(lines, "geosite_no_cn", [ASSET_PATHS.geositeNoCn]);
    pushDomainSet(lines, "gfw_list", [ASSET_PATHS.gfw]);
    pushDomainSet(lines, "ai_domains", [ASSET_PATHS.aiDomains]);
  }

  for (const runtimeRule of activeRules) {
    pushDomainSet(lines, runtimeRule.domainTag, [runtimeRule.filePath]);
  }

  if (hasStaticHosts) {
    pushHosts(lines, "static_hosts", [STATIC_HOSTS_PATH]);
  }

  if (normalized.mode === "smart") {
    pushIpSet(lines, "geoip_cn", [ASSET_PATHS.geoipCn]);
    pushForward(lines, "forward_local", normalized.smart.localDnsServers);
    pushForward(lines, "forward_remote", normalized.smart.remoteDnsServers);
  } else {
    pushForward(lines, "forward_default", normalized.proxy.defaultDnsServers);
  }

  for (const runtimeRule of activeRules) {
    pushForward(lines, runtimeRule.forwardTag, runtimeRule.rule.dnsUpstream);
  }

  lines.push("  - tag: main_sequence");
  lines.push("    type: sequence");
  lines.push("    args:");
  lines.push("      - exec: $cache");
  pushAcceptIfHasResponse(lines);

  pushCustomRuleSequence(lines, activeRules);

  if (hasStaticHosts) {
    lines.push("      - exec: $static_hosts");
    pushAcceptIfHasResponse(lines);
  }

  if (normalized.mode === "smart") {
    lines.push("      - matches: qname $ai_domains");
    lines.push("        exec: $forward_remote");
    pushAcceptIfHasResponse(lines);

    lines.push("      - matches: qname $geosite_cn");
    lines.push("        exec: $forward_local");
    pushAcceptIfHasResponse(lines);

    lines.push("      - matches: qname $gfw_list $geosite_no_cn");
    lines.push("        exec: $forward_remote");
    pushAcceptIfHasResponse(lines);

    lines.push("      - exec: $forward_local");
    lines.push("      - matches: resp_ip $geoip_cn");
    lines.push("        exec: accept");
    lines.push("      - exec: drop_resp");
    lines.push("      - exec: $forward_remote");
    lines.push("      - exec: accept");
  } else {
    lines.push("      - exec: $forward_default");
    lines.push("      - exec: accept");
  }
  lines.push("");

  for (const listenAddress of listenAddresses) {
    lines.push(`  - tag: ${tagFromListenAddress("udp_server", listenAddress)}`);
    lines.push("    type: udp_server");
    lines.push("    args:");
    lines.push("      entry: main_sequence");
    lines.push(`      listen: ${quoteYaml(`${listenAddress}:${normalized.listenPort}`)}`);
    lines.push("");

    lines.push(`  - tag: ${tagFromListenAddress("tcp_server", listenAddress)}`);
    lines.push("    type: tcp_server");
    lines.push("    args:");
    lines.push("      entry: main_sequence");
    lines.push(`      listen: ${quoteYaml(`${listenAddress}:${normalized.listenPort}`)}`);
    lines.push("");
  }

  return lines.join("\n");
}

// ---- File helpers and persisted WebUI state ----

async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

async function ensureMosdnsDirectories(): Promise<void> {
  await ensureDir(MOSDNS_DIR);
  await ensureDir(MOSDNS_RUNTIME_DIR);
  await ensureDir(ASSETS_DIR);
  await ensureDir(RULES_DIR);
  await ensureDir(HOSTS_DIR);
  await ensureDir(dirname(SYNC_SCRIPT_PATH));
  await ensureDir(dirname(CRON_PATH));
  await execCommand("chown", ["mosdns:mosdns", MOSDNS_RUNTIME_DIR]).catch(() => undefined);
}

async function writeJsonFile(path: string, data: unknown): Promise<void> {
  await writeTextFile(path, `${JSON.stringify(data, null, 2)}\n`);
}

interface TextFileSnapshot {
  path: string;
  content: string | null;
}

interface MosdnsSaveSnapshot {
  config: TextFileSnapshot;
  webuiConfig: TextFileSnapshot;
  ruleManifest: TextFileSnapshot;
  ruleFiles: TextFileSnapshot[];
  staticHosts: TextFileSnapshot;
  cron: TextFileSnapshot;
}

async function snapshotTextFile(path: string): Promise<TextFileSnapshot> {
  if (!(await fileExists(path))) {
    return { path, content: null };
  }

  return {
    path,
    content: await readTextFile(path).catch(() => null),
  };
}

async function restoreTextFile(snapshot: TextFileSnapshot): Promise<void> {
  if (snapshot.content !== null) {
    await writeTextFile(snapshot.path, snapshot.content);
    return;
  }

  await rm(snapshot.path, { force: true });
}

function uniqueManagedRuleFiles(files: string[]): string[] {
  return [...new Set(files.filter(isManagedRuleFilePath))];
}

async function ensureAssetPlaceholders(): Promise<void> {
  for (const path of Object.values(ASSET_PATHS)) {
    if (!(await fileExists(path))) {
      await writeTextFile(path, "");
    }
  }
}

async function writeActiveRuleFiles(config: DnsConfig): Promise<void> {
  const activeRules = getActiveRuntimeRules(config);

  for (const runtimeRule of activeRules) {
    await writeTextFile(runtimeRule.filePath, `${runtimeRule.rule.domainList}\n`);
  }

  await reconcileManagedRuleFiles(activeRules);
}

async function writeStaticHostsFile(config: DnsConfig): Promise<void> {
  const lines = config.staticHosts.map((record) => `${record.domain} ${record.ips.join(" ")}`);
  await writeTextFile(STATIC_HOSTS_PATH, lines.length > 0 ? `${lines.join("\n")}\n` : "");
}

function isManagedRuleFilePath(path: string): boolean {
  if (!path.startsWith(`${RULES_DIR}/`) || !path.endsWith(".txt")) return false;

  const filename = path.slice(RULES_DIR.length + 1);
  return /^[a-z0-9_-]+\.txt$/.test(filename);
}

async function readManagedRuleManifest(): Promise<string[] | null> {
  try {
    const raw = await readTextFile(RULES_MANIFEST_PATH);
    const parsed = JSON.parse(raw) as { files?: unknown };

    if (!Array.isArray(parsed.files)) return null;

    return parsed.files
      .map(cleanScalar)
      .filter(isManagedRuleFilePath);
  } catch {
    return null;
  }
}

async function listLegacyManagedRuleFiles(): Promise<string[]> {
  try {
    const filenames = await readdir(RULES_DIR);
    return filenames
      .filter((filename) => /^[a-z0-9_-]+\.txt$/.test(filename))
      .map((filename) => `${RULES_DIR}/${filename}`);
  } catch {
    return [];
  }
}

async function writeManagedRuleManifest(activeRules: RuntimeRule[]): Promise<void> {
  const files = activeRules.map((rule) => rule.filePath).sort();

  await writeJsonFile(RULES_MANIFEST_PATH, {
    version: 1,
    ruleIds: activeRules.map((rule) => rule.safeId).sort(),
    files,
    updatedAt: new Date().toISOString(),
  });
}

async function reconcileManagedRuleFiles(activeRules: RuntimeRule[]): Promise<void> {
  const activeFiles = new Set(activeRules.map((rule) => rule.filePath));
  const previousFiles = await readManagedRuleManifest() ?? await listLegacyManagedRuleFiles();
  const staleFiles = previousFiles.filter((filePath) => !activeFiles.has(filePath));

  await Promise.all(staleFiles.map((filePath) => rm(filePath, { force: true }).catch(() => undefined)));
  await writeManagedRuleManifest(activeRules);
}

async function snapshotManagedRuleFiles(): Promise<TextFileSnapshot[]> {
  const previousFiles = await readManagedRuleManifest() ?? await listLegacyManagedRuleFiles();
  return Promise.all(uniqueManagedRuleFiles(previousFiles).map(snapshotTextFile));
}

async function createMosdnsSaveSnapshot(): Promise<MosdnsSaveSnapshot> {
  await ensureMosdnsDirectories();

  return {
    config: await snapshotTextFile(MOSDNS_CONFIG_PATH),
    webuiConfig: await snapshotTextFile(WEBUI_CONFIG_PATH),
    ruleManifest: await snapshotTextFile(RULES_MANIFEST_PATH),
    ruleFiles: await snapshotManagedRuleFiles(),
    staticHosts: await snapshotTextFile(STATIC_HOSTS_PATH),
    cron: await snapshotTextFile(CRON_PATH),
  };
}

async function restoreMosdnsSaveSnapshot(
  snapshot: MosdnsSaveSnapshot,
  attemptedRuleFiles: string[],
): Promise<void> {
  const previousRuleFiles = new Set(snapshot.ruleFiles.map((file) => file.path));
  const currentRuleFiles = await readManagedRuleManifest() ?? await listLegacyManagedRuleFiles();
  const cleanupRuleFiles = uniqueManagedRuleFiles([...currentRuleFiles, ...attemptedRuleFiles])
    .filter((filePath) => !previousRuleFiles.has(filePath));

  await Promise.all(cleanupRuleFiles.map((filePath) => rm(filePath, { force: true }).catch(() => undefined)));

  for (const ruleFile of snapshot.ruleFiles) {
    await restoreTextFile(ruleFile);
  }

  await restoreTextFile(snapshot.ruleManifest);
  await restoreTextFile(snapshot.staticHosts);
  await restoreTextFile(snapshot.cron);
  await restoreTextFile(snapshot.config);
  await restoreTextFile(snapshot.webuiConfig);
}

async function writeWebuiConfig(config: DnsConfig): Promise<void> {
  await ensureMosdnsDirectories();
  await writeJsonFile(WEBUI_CONFIG_PATH, normalizeDnsConfig(config));
}

export async function readDnsConfig(): Promise<DnsConfig> {
  try {
    const raw = await readTextFile(WEBUI_CONFIG_PATH);
    return normalizeDnsConfig(JSON.parse(raw));
  } catch {
    return cloneDefaultConfig();
  }
}

export async function writeMosdnsConfig(config: DnsConfig): Promise<DnsConfig> {
  const normalized = normalizeDnsConfig(config);
  validateDnsConfigForSave(normalized);
  const resolvedListenAddresses = await resolveDnsListenAddresses(normalized);
  const runtimeConfig = {
    ...normalized,
    listenAddress: resolvedListenAddresses[0] ?? normalized.listenAddress,
    listenAddresses: resolvedListenAddresses,
  };
  const rendered = await renderMosdnsConfig(runtimeConfig);

  await ensureMosdnsDirectories();
  await ensureAssetPlaceholders();
  await writeActiveRuleFiles(runtimeConfig);
  await writeStaticHostsFile(runtimeConfig);
  await writeTextFile(MOSDNS_CONFIG_PATH, rendered);
  await writeWebuiConfig(runtimeConfig);

  return runtimeConfig;
}

export async function saveDnsConfig(config: DnsConfig): Promise<DnsConfig> {
  const requested = normalizeDnsConfig(config);
  validateDnsConfigForSave(requested);
  if (requested.enabled && requested.listenPort === 53) {
    await resolveHostDnsAddresses(requested);
  }
  const snapshot = await createMosdnsSaveSnapshot();
  let normalized: DnsConfig | null = null;

  try {
    normalized = await writeMosdnsConfig(requested);
    await syncAssetCronFromSmartConfig(normalized.smart);

    if (normalized.enabled) {
      await restartMosdns();
      if (normalized.listenPort === 53) {
        await takeoverHostDNS(normalized);
      }
      await flushMosdnsCacheAfterConfigSave();
    }

    return normalized;
  } catch (err) {
    const attemptedRuleFiles = getActiveRuntimeRules(normalized ?? requested).map((rule) => rule.filePath);
    await restoreMosdnsSaveSnapshot(snapshot, attemptedRuleFiles).catch((rollbackErr) => {
      console.warn("mosdns-service: 保存失败后的配置回滚不完整", rollbackErr);
    });

    if (snapshot.config.content !== null) {
      await restartMosdns().catch(() => undefined);
    }

    throw err;
  }
}

export async function patchDnsConfig(patch: Partial<DnsConfig>): Promise<DnsConfig> {
  const existing = await readDnsConfig();
  const next = normalizeDnsConfig({
    ...existing,
    ...patch,
    smart: { ...existing.smart, ...patch.smart },
    proxy: { ...existing.proxy, ...patch.proxy },
  });

  await writeWebuiConfig(next);
  return next;
}

// ---- Host DNS takeover helpers ----

export async function takeoverHostDNS(config: Pick<DnsConfig, "listenAddress" | "listenPort">): Promise<void> {
  if (!(await isSystemdAvailable())) return;

  const normalized = normalizeDnsConfig(config);
  const hostResolverAddresses = await resolveHostDnsAddresses(normalized);
  if (hostResolverAddresses.length === 0) return;

  const exists = await fileExists(RESOLV_BACKUP_PATH);
  if (!exists) {
    const orig = await readTextFile("/etc/resolv.conf").catch(() => "");
    if (orig) await writeTextFile(RESOLV_BACKUP_PATH, orig);
  }

  const nameservers = hostResolverAddresses.map((address) => `nameserver ${address}`).join("\n");
  await writeTextFile("/etc/resolv.conf", `# Managed by mosdns WebUI\n${nameservers}\n`);
}

export async function restoreHostDNS(): Promise<void> {
  if (!(await isSystemdAvailable())) return;

  try {
    const exists = await fileExists(RESOLV_BACKUP_PATH);
    if (exists) {
      const backup = await readTextFile(RESOLV_BACKUP_PATH);
      await writeTextFile("/etc/resolv.conf", backup);
    }
  } catch {
    console.warn("mosdns-service: 无法恢复宿主机 DNS");
  }
}

// ---- systemd helpers & container fallback ----

let cachedSystemdAvailable: boolean | null = null;
let mockServiceRunning: boolean | null = null;
let mockServiceEnabled: boolean | null = null;
let mockCacheEntries: CacheEntry[] = [];

export async function isSystemdAvailable(): Promise<boolean> {
  if (cachedSystemdAvailable !== null) return cachedSystemdAvailable;

  try {
    const check = await execCommand("which", ["systemctl"], { timeoutMs: 2_000 });
    if (check.exitCode !== 0 || !check.stdout) {
      cachedSystemdAvailable = false;
      return false;
    }
    const probe = await execCommand("systemctl", ["is-active", "mosdns"], { timeoutMs: 2_000 });
    const combined = `${probe.stdout} ${probe.stderr}`.toLowerCase();
    cachedSystemdAvailable = !combined.includes("system has not been booted with systemd")
      && !combined.includes("failed to connect to bus");
  } catch {
    cachedSystemdAvailable = false;
  }

  return cachedSystemdAvailable;
}

async function ensureMockStateInitialized(): Promise<void> {
  if (mockServiceRunning !== null && mockServiceEnabled !== null) return;
  const config = await readDnsConfig();
  mockServiceRunning = config.enabled;
  mockServiceEnabled = config.enabled;
}

export function recordMockCacheEntries(entries: CacheEntry[]): void {
  for (const entry of entries) {
    const existingIndex = mockCacheEntries.findIndex(
      (item) => item.domain === entry.domain && item.type === entry.type && item.value === entry.value,
    );
    if (existingIndex >= 0) {
      mockCacheEntries[existingIndex] = entry;
    } else {
      mockCacheEntries.push(entry);
    }
  }
}

async function systemctl(args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const result = await execCommand("systemctl", args);
    return {
      ok: result.exitCode === 0,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  } catch (err) {
    return {
      ok: false,
      stdout: "",
      stderr: err instanceof Error ? err.message : String(err),
    };
  }
}

function commandErrorMessage(action: string, stderr: string, stdout: string): string {
  return `mosdns ${action} 失败: ${stderr || stdout || "systemctl 返回非零状态"}`;
}

export async function getMosdnsStatus(): Promise<MosdnsStatus> {
  const config = await readDnsConfig();
  const hasSystemd = await isSystemdAvailable();

  let listenAddresses: string[] = [];
  let hostResolverAddresses: string[] = [];
  let hostResolverAddress: string | null = null;
  let hostResolverError = "";
  try {
    listenAddresses = await resolveDnsListenAddresses(config);
    hostResolverAddresses = await resolveHostDnsAddresses(config);
    hostResolverAddress = hostResolverAddresses[0] ?? null;
  } catch (err) {
    hostResolverError = err instanceof Error ? err.message : String(err);
  }

  if (!hasSystemd) {
    await ensureMockStateInitialized();
    const running = mockServiceRunning ?? config.enabled;
    const serviceEnabled = mockServiceEnabled ?? config.enabled;
    return {
      enabled: config.enabled,
      running,
      serviceEnabled,
      activeState: running ? "active" : "inactive",
      unitExists: true,
      mode: config.mode,
      listenAddress: config.listenAddress,
      listenAddresses,
      listenPort: config.listenPort,
      hostResolverAddress,
      hostResolverAddresses,
      configPath: MOSDNS_CONFIG_PATH,
      webuiConfigPath: WEBUI_CONFIG_PATH,
      ...(hostResolverError ? { error: hostResolverError } : {}),
    };
  }

  const active = await systemctl(["is-active", "mosdns"]);
  const enabled = await systemctl(["is-enabled", "mosdns"]);
  const errorText = [active.stderr, enabled.stderr, hostResolverError].filter(Boolean).join("; ");
  const missingPattern = /not-found|could not be found|does not exist|No such file/i;
  const activeState = active.stdout || (active.ok ? "active" : "unknown");

  return {
    enabled: config.enabled,
    running: activeState === "active",
    serviceEnabled: enabled.ok && enabled.stdout === "enabled",
    activeState,
    unitExists: !missingPattern.test(errorText),
    mode: config.mode,
    listenAddress: config.listenAddress,
    listenAddresses,
    listenPort: config.listenPort,
    hostResolverAddress,
    hostResolverAddresses,
    configPath: MOSDNS_CONFIG_PATH,
    webuiConfigPath: WEBUI_CONFIG_PATH,
    ...(errorText ? { error: errorText } : {}),
  };
}

export async function controlMosdns(
  action: "enable" | "disable" | "start" | "stop" | "restart" | "reload",
): Promise<MosdnsCommandResult> {
  if (!(await isSystemdAvailable())) {
    await ensureMockStateInitialized();
    if (action === "enable") mockServiceEnabled = true;
    else if (action === "disable") mockServiceEnabled = false;
    else if (action === "start" || action === "restart" || action === "reload") mockServiceRunning = true;
    else if (action === "stop") mockServiceRunning = false;

    return { success: true, message: `mosdns ${action} 完成` };
  }

  const result = await systemctl([action, "mosdns"]);
  if (!result.ok) {
    throw new ServiceError("SYSTEM_ERROR", commandErrorMessage(action, result.stderr, result.stdout));
  }

  return { success: true, message: `mosdns ${action} 完成` };
}

export async function startMosdns(): Promise<MosdnsCommandResult> {
  return controlMosdns("start");
}

export async function stopMosdns(): Promise<MosdnsCommandResult> {
  return controlMosdns("stop");
}

export async function restartMosdns(): Promise<MosdnsCommandResult> {
  return controlMosdns("restart");
}

export async function setMosdnsEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
  const config = await readDnsConfig();

  if (enabled) {
    if (config.listenPort === 53) {
      await resolveHostDnsAddresses(config);
    }
    await controlMosdns("enable");
    try {
      await startMosdns();
    } catch (err) {
      await controlMosdns("disable").catch(() => undefined);
      throw err;
    }
    try {
      if (config.listenPort === 53) {
        await takeoverHostDNS(config);
      }
    } catch (err) {
      await stopMosdns().catch(() => undefined);
      await controlMosdns("disable").catch(() => undefined);
      await restoreHostDNS();
      throw err;
    }
  } else {
    await stopMosdns();
    await controlMosdns("disable");
    await restoreHostDNS();
  }

  await patchDnsConfig({ enabled });
  return { enabled };
}

export async function clearMosdnsCache(): Promise<MosdnsCommandResult> {
  mockCacheEntries = [];
  const flushed = await flushMosdnsCacheWithApi();
  await removeCacheDumpFiles();

  if (flushed || !(await isSystemdAvailable())) {
    return { success: true, message: "DNS 缓存已清除" };
  }

  const status = await getMosdnsStatus();

  if (status.running) {
    await stopMosdns();
  }

  await removeCacheDumpFiles();

  if (status.running || status.enabled) {
    await startMosdns();
  }

  return { success: true, message: "DNS 缓存已清除" };
}

export async function listMosdnsCache(): Promise<CacheEntry[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MOSDNS_CACHE_DUMP_TIMEOUT_MS);

  try {
    const response = await fetch(`http://${MOSDNS_API_ADDR}/plugins/cache/dump`, {
      signal: controller.signal,
    });

    if (response.ok) {
      const dump = Buffer.from(await response.arrayBuffer());
      return parseMosdnsCacheDump(dump);
    }
  } catch (err) {
    if (await isSystemdAvailable()) {
      console.warn("mosdns-service: 读取 DNS 缓存失败", cacheErrorMessage(err));
    }
  } finally {
    clearTimeout(timer);
  }

  if (!(await isSystemdAvailable())) {
    return [...mockCacheEntries];
  }

  return [];
}

async function fetchOk(url: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function flushMosdnsCacheWithApi(): Promise<boolean> {
  return fetchOk(`http://${MOSDNS_API_ADDR}/plugins/cache/flush`, 5_000);
}

function cacheErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function flushMosdnsCacheAfterConfigSave(): Promise<void> {
  mockCacheEntries = [];
  await flushMosdnsCacheWithApi().catch(() => false);
  await removeCacheDumpFiles();
}

async function removeCacheDumpFiles(): Promise<void> {
  await Promise.all([
    rm(MOSDNS_CACHE_DUMP_PATH, { force: true }),
    rm(LEGACY_MOSDNS_CACHE_DUMP_PATH, { force: true }),
  ].map((task) => task.catch(() => undefined)));
}

export async function getMosdnsLogs(limit = 20): Promise<string[]> {
  if (!(await isSystemdAvailable())) {
    const status = await getMosdnsStatus();
    return [
      `mosdns service: ${status.running ? "active (simulated)" : "inactive"}`,
      `mode: ${status.mode}, listen: ${status.listenAddresses.join(", ")}:${status.listenPort}`,
    ].slice(-limit);
  }

  const result = await systemctl(["status", "mosdns", "--no-pager"]);
  if (!result.ok && result.stderr) {
    return [];
  }

  try {
    const journal = await execLine("journalctl", ["-u", "mosdns", "--no-pager", "-n", String(limit)]);
    return journal.split("\n").map((line) => line.trim()).filter(Boolean).slice(-limit);
  } catch {
    return result.stdout.split("\n").map((line) => line.trim()).filter(Boolean).slice(-limit);
  }
}

// ---- Asset sync ----

async function fetchText(url: string, timeoutMs = 12_000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;

    const content = await response.text();
    return content.trim() ? content : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadToFile(urls: readonly string[], tmpPath: string): Promise<boolean> {
  await rm(tmpPath, { force: true }).catch(() => undefined);

  for (const url of urls) {
    const content = await fetchText(url);
    if (content) {
      await writeTextFile(tmpPath, content.endsWith("\n") ? content : `${content}\n`);
      return true;
    }

    await rm(tmpPath, { force: true }).catch(() => undefined);
  }

  return false;
}

function assetFileName(path: string): string {
  return path.slice(ASSETS_DIR.length + 1);
}

async function createAssetSyncStagingDir(): Promise<string> {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const stagingDir = `${ASSETS_DIR}/.sync-${suffix}`;
  await mkdir(stagingDir, { recursive: true });
  return stagingDir;
}

async function downloadAssetToPath(
  asset: (typeof ASSET_SOURCES)[number],
  destPath: string,
): Promise<boolean> {
  return downloadToFile(asset.urls, destPath);
}

function parseClashDomainRules(content: string): string[] {
  const domains = new Set<string>();

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;

    const [rawType, rawValue] = line.split(",", 2);
    const type = cleanScalar(rawType).toUpperCase();
    const value = cleanScalar(rawValue).replace(/^\.+/, "");

    if (!value) continue;

    if (type === "DOMAIN" || type === "DOMAIN-SUFFIX") {
      domains.add(value);
    } else if (type === "DOMAIN-KEYWORD") {
      domains.add(`keyword:${value}`);
    }
  }

  return [...domains].sort();
}

async function downloadAiDomainsToPath(destPath: string): Promise<boolean> {
  const parsedDomains = new Set<string>();
  const tmpPaths: string[] = [];

  try {
    for (const source of AI_RULE_SOURCES) {
      const tmpPath = `${destPath}.${source.name}.download`;
      tmpPaths.push(tmpPath);

      if (!(await downloadToFile(source.urls, tmpPath))) {
        return false;
      }

      for (const domain of parseClashDomainRules(await readTextFile(tmpPath))) {
        parsedDomains.add(domain);
      }
    }

    if (parsedDomains.size === 0) return false;

    const tmpMergedPath = `${destPath}.download`;
    tmpPaths.push(tmpMergedPath);
    await writeTextFile(tmpMergedPath, `${[...parsedDomains].sort().join("\n")}\n`);
    await rename(tmpMergedPath, destPath);
    return true;
  } finally {
    await Promise.all(tmpPaths.map((tmpPath) => rm(tmpPath, { force: true }).catch(() => undefined)));
  }
}

interface StagedAsset {
  name: string;
  stagePath: string;
  finalPath: string;
  backupPath: string;
}

async function commitStagedAssets(assets: StagedAsset[]): Promise<void> {
  const backups: StagedAsset[] = [];
  const committed: StagedAsset[] = [];

  try {
    for (const asset of assets) {
      await rm(asset.backupPath, { force: true }).catch(() => undefined);

      if (await fileExists(asset.finalPath)) {
        await rename(asset.finalPath, asset.backupPath);
        backups.push(asset);
      }

      await rename(asset.stagePath, asset.finalPath);
      committed.push(asset);
    }
  } catch (err) {
    for (const asset of committed.reverse()) {
      await rm(asset.finalPath, { force: true }).catch(() => undefined);
    }

    for (const asset of backups.reverse()) {
      if (await fileExists(asset.backupPath)) {
        await rm(asset.finalPath, { force: true }).catch(() => undefined);
        await rename(asset.backupPath, asset.finalPath).catch(() => undefined);
      }
    }

    throw err;
  }
}

export async function ensureAssetSyncScript(): Promise<void> {
  await ensureMosdnsDirectories();

  const nodePath = process.env.MOSDNS_WEBUI_NODE || process.execPath;
  const appHome = process.env.MOSDNS_WEBUI_HOME || process.cwd();
  const cliPath = `${appHome}/dist-server/cli/sync-assets.js`;
  const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;

  const script = `#!/bin/sh
set -u

LOG_DIR="${LOG_ROOT}/dns"
LOG_FILE="$LOG_DIR/$(date +%F).log"
NODE_BIN=${shellQuote(nodePath)}
APP_HOME=${shellQuote(appHome)}
CLI_PATH=${shellQuote(cliPath)}

if mkdir -p "$LOG_DIR" && : >>"$LOG_FILE"; then
  exec >>"$LOG_FILE" 2>&1
  echo "$(date -Is) INFO dns mosdns-sync - asset sync started"
else
  echo "$(date -Is) WARN dns mosdns-sync - cannot open runtime log $LOG_FILE; continuing without file log" >&2
fi

if [ ! -x "$NODE_BIN" ]; then
  echo "$(date -Is) ERROR dns mosdns-sync - node runtime not found: $NODE_BIN"
  exit 1
fi

if [ ! -f "$CLI_PATH" ]; then
  echo "$(date -Is) ERROR dns mosdns-sync - sync cli not found: $CLI_PATH"
  exit 1
fi

NODE_ENV=production MOSDNS_WEBUI_HOME="$APP_HOME" MOSDNS_WEBUI_NODE="$NODE_BIN" "$NODE_BIN" "$CLI_PATH"
`;

  await writeTextFile(SYNC_SCRIPT_PATH, script);
  await chmod(SYNC_SCRIPT_PATH, 0o755);
}

export async function syncAssets(): Promise<MosdnsSyncResult> {
  const timestamp = new Date().toISOString();
  const failedAssets: string[] = [];

  await ensureMosdnsDirectories();
  await ensureAssetPlaceholders();
  await ensureAssetSyncScript();
  const stagingDir = await createAssetSyncStagingDir();

  try {
    const stagedAssets: StagedAsset[] = ASSET_SOURCES.map((asset) => {
      const filename = assetFileName(asset.path);
      return {
        name: asset.name,
        stagePath: `${stagingDir}/${filename}`,
        finalPath: asset.path,
        backupPath: `${stagingDir}/${filename}.previous`,
      };
    });
    const aiStagePath = `${stagingDir}/${assetFileName(ASSET_PATHS.aiDomains)}`;

    const results = await Promise.all(
      ASSET_SOURCES.map(async (asset, index) => ({
        asset,
        ok: await downloadAssetToPath(asset, stagedAssets[index]!.stagePath),
      })),
    );

    for (const { asset, ok } of results) {
      if (!ok) {
        failedAssets.push(asset.name);
      }
    }

    if (!(await downloadAiDomainsToPath(aiStagePath))) {
      failedAssets.push("ai_domains");
    }

    if (failedAssets.length === 0) {
      try {
        await commitStagedAssets([
          ...stagedAssets,
          {
            name: "ai_domains",
            stagePath: aiStagePath,
            finalPath: ASSET_PATHS.aiDomains,
            backupPath: `${stagingDir}/${assetFileName(ASSET_PATHS.aiDomains)}.previous`,
          },
        ]);
      } catch {
        failedAssets.push("asset_commit");
      }
    }

    if (failedAssets.length === 0) {
      try {
        await restartMosdns();
      } catch {
        failedAssets.push("mosdns_restart");
      }
    }

    if (failedAssets.length === 0) {
      try {
        await clearMosdnsCache();
      } catch {
        failedAssets.push("mosdns_cache_clear");
      }
    }

    if (failedAssets.length === 0) {
      const config = await readDnsConfig();
      await writeWebuiConfig({
        ...config,
        smart: {
          ...config.smart,
          lastSyncTime: timestamp,
        },
      });
    }
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
  }

  return {
    success: failedAssets.length === 0,
    message: failedAssets.length === 0
      ? "规则资产同步完成，mosdns 已重新加载并清理缓存"
      : `部分规则资产同步失败: ${failedAssets.join(", ")}`,
    timestamp,
    failedAssets,
  };
}

// ---- Cron management ----

function validateCronField(field: string, min: number, max: number): boolean {
  if (!field) return false;

  return field.split(",").every((part) => {
    if (!part) return false;

    const [rawRangePart, stepPart, extraPart] = part.split("/");
    const rangePart = rawRangePart ?? "";
    if (extraPart !== undefined) return false;

    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) return false;
      const step = Number(stepPart);
      if (!Number.isInteger(step) || step < 1 || step > max - min + 1) return false;
    }

    if (rangePart === "*") return true;

    const range = rangePart.split("-");
    if (range.length > 2) return false;

    const numbers = range.map((value) => {
      if (!/^\d+$/.test(value)) return NaN;
      return Number(value);
    });

    if (numbers.some((value) => !Number.isInteger(value) || value < min || value > max)) {
      return false;
    }

    return range.length === 1 || numbers[0]! <= numbers[1]!;
  });
}

export function validateCronExpression(cronExpr: string): boolean {
  const normalized = cleanScalar(cronExpr);
  if (!normalized) return false;

  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) return false;

  return [
    validateCronField(fields[0]!, 0, 59),
    validateCronField(fields[1]!, 0, 23),
    validateCronField(fields[2]!, 1, 31),
    validateCronField(fields[3]!, 1, 12),
    validateCronField(fields[4]!, 0, 7),
  ].every(Boolean);
}

export async function enableAssetCron(cronExpr: string): Promise<void> {
  const normalizedCron = cleanScalar(cronExpr);
  if (!validateCronExpression(normalizedCron)) {
    throw new ServiceError("VALIDATION_ERROR", "无效 cron 表达式");
  }

  await ensureAssetSyncScript();

  const cronText = [
    "SHELL=/bin/sh",
    "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    `${normalizedCron} root ${SYNC_SCRIPT_PATH} >/dev/null 2>&1`,
    "",
  ].join("\n");

  await writeTextFile(CRON_PATH, cronText);
}

export async function disableAssetCron(): Promise<void> {
  await rm(CRON_PATH, { force: true });
}

async function syncAssetCronFromSmartConfig(config: SmartDnsConfig): Promise<void> {
  const cronExpr = cleanScalar(config.syncCron) || DEFAULT_DNS_CONFIG.smart.syncCron;

  if (config.syncEnabled) {
    await enableAssetCron(cronExpr);
    return;
  }

  await disableAssetCron();
}

export async function syncAssetCronFromCurrentConfig(): Promise<void> {
  const config = await readDnsConfig();
  await syncAssetCronFromSmartConfig(config.smart);
}

export async function setAssetCron(enabled: boolean, cronExpr?: string): Promise<SmartDnsConfig> {
  const config = await readDnsConfig();
  const requestedCron = cleanScalar(cronExpr);
  const savedCron = validateCronExpression(config.smart.syncCron)
    ? config.smart.syncCron
    : DEFAULT_DNS_CONFIG.smart.syncCron;
  const nextCron = requestedCron || savedCron;

  if ((enabled || requestedCron) && !validateCronExpression(nextCron)) {
    throw new ServiceError("VALIDATION_ERROR", "无效 cron 表达式");
  }

  await syncAssetCronFromSmartConfig({
    ...config.smart,
    syncEnabled: enabled,
    syncCron: nextCron,
  });

  const next = await patchDnsConfig({
    smart: {
      ...config.smart,
      syncEnabled: enabled,
      syncCron: nextCron,
    },
  });

  return next.smart;
}
