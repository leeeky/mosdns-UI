import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);

// server/services/mosdns-service.ts
import { chmod, mkdir, readdir as readdir2, rename as rename2, rm } from "fs/promises";
import { networkInterfaces } from "os";
import { dirname } from "path";

// server/errors.ts
var STATUS_MAP = {
  NOT_CONFIGURED: 404,
  VALIDATION_ERROR: 400,
  SYSTEM_ERROR: 500,
  IFRELOAD_FAILED: 500,
  NOT_FOUND: 404,
  NOT_IMPLEMENTED: 501,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  CONFLICT: 409
};
var ServiceError = class extends Error {
  code;
  statusCode;
  isServiceError = true;
  constructor(code, message, options) {
    super(message, options);
    this.name = "ServiceError";
    this.code = code;
    this.statusCode = STATUS_MAP[code];
  }
};

// server/exec/file.ts
import { readFile, writeFile, rename, access, readdir } from "fs/promises";
async function readTextFile(path) {
  return readFile(path, "utf-8");
}
async function writeTextFile(path, content) {
  const tmpPath = `${path}.tmp`;
  await writeFile(tmpPath, content, "utf-8");
  await rename(tmpPath, path);
}
async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

// server/exec/shell.ts
import { spawn } from "child_process";
async function execCommand(cmd, args = [], options = {}) {
  const timeout = options.timeoutMs ?? Number(process.env.COMMAND_TIMEOUT_MS || 3e4);
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      timeout
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data) => {
      stdout += data.toString();
    });
    child.stderr.on("data", (data) => {
      stderr += data.toString();
    });
    child.on("close", (code) => {
      resolve({
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        exitCode: code ?? -1,
        timedOut: false
      });
    });
    child.on("error", (err) => {
      reject(new Error(`\u547D\u4EE4\u6267\u884C\u5931\u8D25: ${cmd} ${args.join(" ")} \u2014 ${err.message}`));
    });
  });
}

// server/services/mosdns-cache-parser.ts
var MOSDNS_DUMP_MAX_BLOCK_LENGTH = 1 << 20;

// server/services/mosdns-service.ts
var MOSDNS_DIR = "/etc/mosdns";
var MOSDNS_RUNTIME_DIR = "/var/lib/mosdns";
var ASSETS_DIR = `${MOSDNS_DIR}/assets`;
var RULES_DIR = `${MOSDNS_DIR}/rules`;
var HOSTS_DIR = `${MOSDNS_DIR}/hosts`;
var SYNC_SCRIPT_PATH = "/usr/local/bin/mosdns-sync-assets";
var CRON_PATH = "/etc/cron.d/mosdns-asset-sync";
var MOSDNS_API_ADDR = "127.0.0.1:9091";
var MOSDNS_CACHE_DUMP_PATH = `${MOSDNS_RUNTIME_DIR}/cache.dump`;
var LEGACY_MOSDNS_CACHE_DUMP_PATH = `${MOSDNS_DIR}/cache.dump`;
var LOG_ROOT = process.env.LOG_ROOT || "/var/log/mosdns-webui";
var MOSDNS_CONFIG_PATH = `${MOSDNS_DIR}/config.yaml`;
var WEBUI_CONFIG_PATH = `${MOSDNS_DIR}/webui-config.json`;
var STATIC_HOSTS_PATH = `${HOSTS_DIR}/webui-hosts.txt`;
var RULES_MANIFEST_PATH = `${RULES_DIR}/.webui-managed-rules.json`;
var ASSET_PATHS = {
  geositeCn: `${ASSETS_DIR}/geosite_cn.txt`,
  geositeNoCn: `${ASSETS_DIR}/geosite_no_cn.txt`,
  gfw: `${ASSETS_DIR}/gfw.txt`,
  aiDomains: `${ASSETS_DIR}/ai_domains.txt`,
  geoipCn: `${ASSETS_DIR}/geoip_cn.txt`
};
var ASSET_SOURCES = [
  {
    name: "geosite_cn",
    path: ASSET_PATHS.geositeCn,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/direct-list.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/direct-list.txt"
    ]
  },
  {
    name: "geosite_no_cn",
    path: ASSET_PATHS.geositeNoCn,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/proxy-list.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/proxy-list.txt"
    ]
  },
  {
    name: "gfw",
    path: ASSET_PATHS.gfw,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/gfw.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/gfw.txt"
    ]
  },
  {
    name: "geoip_cn",
    path: ASSET_PATHS.geoipCn,
    urls: [
      "https://cdn.jsdelivr.net/gh/Loyalsoldier/geoip@release/text/cn.txt",
      "https://raw.githubusercontent.com/Loyalsoldier/geoip/release/text/cn.txt"
    ]
  }
];
var DEFAULT_LOCAL_DNS_SERVERS = ["119.29.29.29", "223.5.5.5"];
var LEGACY_DOT_REMOTE_DNS_SERVERS = ["tls://8.8.8.8", "tls://1.1.1.1"];
var DEFAULT_REMOTE_DNS_SERVERS = [
  ...LEGACY_DOT_REMOTE_DNS_SERVERS,
  ...DEFAULT_LOCAL_DNS_SERVERS
];
var DEFAULT_DNS_CONFIG = {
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
        name: "GitHub \u52A0\u901F",
        domainList: [
          "github.com",
          "api.github.com",
          "raw.githubusercontent.com",
          "codeload.github.com",
          "github.io",
          "gist.githubusercontent.com",
          "objects.githubusercontent.com",
          "user-images.githubusercontent.com"
        ].join("\n"),
        dnsUpstream: DEFAULT_LOCAL_DNS_SERVERS
      }
    ],
    syncEnabled: false,
    syncCron: "0 4 * * *",
    lastSyncTime: null
  },
  proxy: {
    defaultDnsServers: DEFAULT_LOCAL_DNS_SERVERS,
    rules: []
  }
};
function cloneDefaultConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_DNS_CONFIG));
}
function cleanScalar(value) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
}
function normalizeStringArray(value, fallback) {
  if (!Array.isArray(value)) return [...fallback];
  return value.map(cleanScalar).filter(Boolean);
}
function normalizeDomainList(value) {
  return String(value ?? "").split(/\r?\n/).map(cleanScalar).filter((line) => line && !line.startsWith("#")).join("\n");
}
function safeRuleId(value, fallback) {
  const safe = cleanScalar(value).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return safe || fallback;
}
function uniqueRuleId(base, used) {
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
function normalizeRules(value) {
  if (!Array.isArray(value)) return [];
  const used = /* @__PURE__ */ new Set();
  const rules = [];
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== "object") continue;
    const rule = raw;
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
      dnsUpstream
    });
  }
  return rules;
}
function normalizeIpList(value) {
  const rawValues = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,\s]+/) : [];
  const ips = [];
  const seen = /* @__PURE__ */ new Set();
  for (const rawValue of rawValues) {
    const ip = cleanScalar(rawValue);
    if (!ip || seen.has(ip)) continue;
    seen.add(ip);
    ips.push(ip);
  }
  return ips;
}
function uniqueScalars(values) {
  const normalized = [];
  const seen = /* @__PURE__ */ new Set();
  for (const value of values) {
    const clean = cleanScalar(value);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    normalized.push(clean);
  }
  return normalized;
}
function normalizeListenAddresses(raw, defaults) {
  const explicitAddresses = Array.isArray(raw.listenAddresses) ? uniqueScalars(raw.listenAddresses.map((value) => String(value ?? ""))) : [];
  if (explicitAddresses.length > 0) return explicitAddresses;
  const legacyAddress = cleanScalar(raw.listenAddress);
  if (legacyAddress) return [legacyAddress];
  return [...defaults.listenAddresses];
}
function normalizeStaticHosts(value) {
  if (!Array.isArray(value)) return [];
  const used = /* @__PURE__ */ new Set();
  const records = [];
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw;
    const domain = cleanScalar(record.domain);
    const fallbackId = `host-${index + 1}`;
    const id = uniqueRuleId(safeRuleId(record.id || domain, fallbackId), used);
    records.push({
      id,
      domain,
      ips: normalizeIpList(record.ips)
    });
  }
  return records;
}
function normalizeDnsConfig(value) {
  const defaults = cloneDefaultConfig();
  const raw = value && typeof value === "object" ? value : {};
  const rawSmart = raw.smart && typeof raw.smart === "object" ? raw.smart : {};
  const rawProxy = raw.proxy && typeof raw.proxy === "object" ? raw.proxy : {};
  const listenPort = Number(raw.listenPort);
  const mode = raw.mode === "proxy" ? "proxy" : "smart";
  const listenAddresses = normalizeListenAddresses(raw, defaults);
  const listenAddress = listenAddresses[0] ?? defaults.listenAddress;
  const smart = {
    localDnsServers: normalizeStringArray(rawSmart.localDnsServers, defaults.smart.localDnsServers),
    remoteDnsServers: normalizeStringArray(rawSmart.remoteDnsServers, defaults.smart.remoteDnsServers),
    rules: normalizeRules(rawSmart.rules),
    syncEnabled: typeof rawSmart.syncEnabled === "boolean" ? rawSmart.syncEnabled : defaults.smart.syncEnabled,
    syncCron: cleanScalar(rawSmart.syncCron) || defaults.smart.syncCron,
    lastSyncTime: cleanScalar(rawSmart.lastSyncTime) || null
  };
  return {
    mode,
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : defaults.enabled,
    listenMode: "custom",
    listenAddress,
    listenAddresses,
    listenPort: Number.isInteger(listenPort) && listenPort > 0 && listenPort <= 65535 ? listenPort : defaults.listenPort,
    staticHosts: normalizeStaticHosts(raw.staticHosts),
    smart,
    proxy: {
      defaultDnsServers: normalizeStringArray(rawProxy.defaultDnsServers, defaults.proxy.defaultDnsServers),
      rules: normalizeRules(rawProxy.rules)
    }
  };
}
function isIpv4Address(value) {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const octet = Number(part);
    return Number.isInteger(octet) && octet >= 0 && octet <= 255;
  });
}
function isWildcardIpv4Address(value) {
  return value === "0.0.0.0";
}
function isLoopbackIpv4Address(value) {
  const first = Number(value.split(".")[0]);
  return first === 127;
}
function getLocalIpv4Addresses() {
  const addresses = /* @__PURE__ */ new Set(["127.0.0.1"]);
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && entry.address) {
        addresses.add(entry.address);
      }
    }
  }
  return addresses;
}
function parseIpAddrShowIpv4Addresses(output) {
  return output.split("\n").map((line) => line.match(/\binet\s+(\d{1,3}(?:\.\d{1,3}){3})\/\d+\b/)?.[1] ?? "").filter(isIpv4Address);
}
async function getLiveLocalIpv4Addresses() {
  const addresses = getLocalIpv4Addresses();
  try {
    const result = await execCommand("ip", ["-4", "-o", "addr", "show"], { timeoutMs: 2e3 });
    if (result.exitCode === 0) {
      for (const address of parseIpAddrShowIpv4Addresses(result.stdout)) {
        addresses.add(address);
      }
    }
  } catch {
  }
  return addresses;
}
async function getLocalAddressSet(context) {
  if (context?.localIpv4Addresses) {
    return new Set(context.localIpv4Addresses);
  }
  return getLiveLocalIpv4Addresses();
}
function validateCustomListenAddress(address, localIpv4Addresses) {
  if (!isIpv4Address(address)) {
    throw new ServiceError("VALIDATION_ERROR", "\u76D1\u542C\u5730\u5740\u5FC5\u987B\u662F IPv4 \u5730\u5740\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
  }
  if (isWildcardIpv4Address(address) || isLoopbackIpv4Address(address)) {
    return;
  }
  if (!localIpv4Addresses.has(address)) {
    throw new ServiceError("VALIDATION_ERROR", `\u76D1\u542C\u5730\u5740 ${address} \u4E0D\u662F\u672C\u673A IPv4 \u5730\u5740\uFF0C\u65E0\u6CD5\u4FDD\u5B58`);
  }
}
async function resolveDnsListenAddresses(config, context) {
  const normalized = normalizeDnsConfig(config);
  const addresses = uniqueScalars(normalized.listenAddresses);
  if (addresses.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "\u76D1\u542C\u5730\u5740\u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
  }
  const needsLocalAddressCheck = addresses.some((address) => {
    if (!isIpv4Address(address)) {
      throw new ServiceError("VALIDATION_ERROR", "\u76D1\u542C\u5730\u5740\u5FC5\u987B\u662F IPv4 \u5730\u5740\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
    }
    return !isWildcardIpv4Address(address) && !isLoopbackIpv4Address(address);
  });
  const localIpv4Addresses = needsLocalAddressCheck ? await getLocalAddressSet(context) : /* @__PURE__ */ new Set();
  for (const address of addresses) {
    validateCustomListenAddress(address, localIpv4Addresses);
  }
  return addresses;
}
function validateListenConfigForSave(config) {
  if (config.listenAddresses.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "\u76D1\u542C\u5730\u5740\u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
  }
  for (const address of config.listenAddresses) {
    if (!isIpv4Address(address)) {
      throw new ServiceError("VALIDATION_ERROR", "\u76D1\u542C\u5730\u5740\u5FC5\u987B\u662F IPv4 \u5730\u5740\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
    }
  }
}
function validateStaticHostsForSave(staticHosts) {
  for (const record of staticHosts) {
    if (!record.domain || record.ips.length === 0 || !record.ips.every(isIpv4Address)) {
      throw new ServiceError("VALIDATION_ERROR", "\u9759\u6001\u89E3\u6790\u8BB0\u5F55\u4E0D\u5B8C\u6574\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
    }
  }
}
function validateSmartCronForSave(config) {
  if (config.syncEnabled && !validateCronExpression(config.syncCron)) {
    throw new ServiceError("VALIDATION_ERROR", "\u65E0\u6548 cron \u8868\u8FBE\u5F0F");
  }
}
function validateDnsConfigForSave(config) {
  validateListenConfigForSave(config);
  validateStaticHostsForSave(config.staticHosts);
  validateSmartCronForSave(config.smart);
  if (config.mode === "smart") {
    if (config.smart.localDnsServers.length === 0) {
      throw new ServiceError("VALIDATION_ERROR", "\u672C\u5730\u4E0A\u6E38\u6C60\u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
    }
    if (config.smart.remoteDnsServers.length === 0) {
      throw new ServiceError("VALIDATION_ERROR", "\u8FDC\u7AEF\u4E0A\u6E38\u6C60\u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
    }
    return;
  }
  if (config.proxy.defaultDnsServers.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "\u4EE3\u7406 DNS \u9ED8\u8BA4\u4E0A\u6E38\u6C60\u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u4FDD\u5B58");
  }
}
function quoteYaml(value) {
  return JSON.stringify(value);
}
function tagFromSafeId(prefix, safeId) {
  return `${prefix}_${safeId.replace(/[^a-z0-9_]+/g, "_")}`;
}
function tagFromListenAddress(prefix, address) {
  return `${prefix}_${address.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "")}`;
}
function getActiveRuntimeRules(config) {
  const rules = (config.mode === "smart" ? config.smart.rules : config.proxy.rules).filter((rule) => rule.enabled !== false);
  return rules.map((rule) => ({
    rule,
    safeId: rule.id,
    domainTag: tagFromSafeId("rule_domains", rule.id),
    forwardTag: tagFromSafeId("forward_rule", rule.id),
    filePath: `${RULES_DIR}/${rule.id}.txt`
  }));
}
function pushDomainSet(lines, tag, files) {
  lines.push(`  - tag: ${tag}`);
  lines.push("    type: domain_set");
  lines.push("    args:");
  lines.push("      files:");
  for (const file of files) {
    lines.push(`        - ${quoteYaml(file)}`);
  }
  lines.push("");
}
function pushIpSet(lines, tag, files) {
  lines.push(`  - tag: ${tag}`);
  lines.push("    type: ip_set");
  lines.push("    args:");
  lines.push("      files:");
  for (const file of files) {
    lines.push(`        - ${quoteYaml(file)}`);
  }
  lines.push("");
}
function pushHosts(lines, tag, files) {
  lines.push(`  - tag: ${tag}`);
  lines.push("    type: hosts");
  lines.push("    args:");
  lines.push("      files:");
  for (const file of files) {
    lines.push(`        - ${quoteYaml(file)}`);
  }
  lines.push("");
}
function pushForward(lines, tag, upstreams) {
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
function pushAcceptIfHasResponse(lines) {
  lines.push("      - matches: has_resp");
  lines.push("        exec: accept");
}
function pushCustomRuleSequence(lines, rules) {
  for (const runtimeRule of rules) {
    lines.push(`      - matches: qname $${runtimeRule.domainTag}`);
    lines.push(`        exec: $${runtimeRule.forwardTag}`);
    pushAcceptIfHasResponse(lines);
  }
}
async function renderMosdnsConfig(config, context) {
  const normalized = normalizeDnsConfig(config);
  const listenAddresses = await resolveDnsListenAddresses(normalized, context);
  const activeRules = getActiveRuntimeRules(normalized);
  const hasStaticHosts = normalized.staticHosts.length > 0;
  const lines = [
    "# Generated by mosdns WebUI",
    "",
    "log:",
    "  level: warn",
    "",
    "api:",
    `  http: ${quoteYaml(MOSDNS_API_ADDR)}`,
    "",
    "plugins:",
    ""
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
async function ensureDir(path) {
  await mkdir(path, { recursive: true });
}
async function ensureMosdnsDirectories() {
  await ensureDir(MOSDNS_DIR);
  await ensureDir(MOSDNS_RUNTIME_DIR);
  await ensureDir(ASSETS_DIR);
  await ensureDir(RULES_DIR);
  await ensureDir(HOSTS_DIR);
  await ensureDir(dirname(SYNC_SCRIPT_PATH));
  await ensureDir(dirname(CRON_PATH));
  await execCommand("chown", ["mosdns:mosdns", MOSDNS_RUNTIME_DIR]).catch(() => void 0);
}
async function writeJsonFile(path, data) {
  await writeTextFile(path, `${JSON.stringify(data, null, 2)}
`);
}
async function ensureAssetPlaceholders() {
  for (const path of Object.values(ASSET_PATHS)) {
    if (!await fileExists(path)) {
      await writeTextFile(path, "");
    }
  }
}
async function writeActiveRuleFiles(config) {
  const activeRules = getActiveRuntimeRules(config);
  for (const runtimeRule of activeRules) {
    await writeTextFile(runtimeRule.filePath, `${runtimeRule.rule.domainList}
`);
  }
  await reconcileManagedRuleFiles(activeRules);
}
async function writeStaticHostsFile(config) {
  const lines = config.staticHosts.map((record) => `${record.domain} ${record.ips.join(" ")}`);
  await writeTextFile(STATIC_HOSTS_PATH, lines.length > 0 ? `${lines.join("\n")}
` : "");
}
function isManagedRuleFilePath(path) {
  if (!path.startsWith(`${RULES_DIR}/`) || !path.endsWith(".txt")) return false;
  const filename = path.slice(RULES_DIR.length + 1);
  return /^[a-z0-9_-]+\.txt$/.test(filename);
}
async function readManagedRuleManifest() {
  try {
    const raw = await readTextFile(RULES_MANIFEST_PATH);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.files)) return null;
    return parsed.files.map(cleanScalar).filter(isManagedRuleFilePath);
  } catch {
    return null;
  }
}
async function listLegacyManagedRuleFiles() {
  try {
    const filenames = await readdir2(RULES_DIR);
    return filenames.filter((filename) => /^[a-z0-9_-]+\.txt$/.test(filename)).map((filename) => `${RULES_DIR}/${filename}`);
  } catch {
    return [];
  }
}
async function writeManagedRuleManifest(activeRules) {
  const files = activeRules.map((rule) => rule.filePath).sort();
  await writeJsonFile(RULES_MANIFEST_PATH, {
    version: 1,
    ruleIds: activeRules.map((rule) => rule.safeId).sort(),
    files,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
async function reconcileManagedRuleFiles(activeRules) {
  const activeFiles = new Set(activeRules.map((rule) => rule.filePath));
  const previousFiles = await readManagedRuleManifest() ?? await listLegacyManagedRuleFiles();
  const staleFiles = previousFiles.filter((filePath) => !activeFiles.has(filePath));
  await Promise.all(staleFiles.map((filePath) => rm(filePath, { force: true }).catch(() => void 0)));
  await writeManagedRuleManifest(activeRules);
}
async function writeWebuiConfig(config) {
  await ensureMosdnsDirectories();
  await writeJsonFile(WEBUI_CONFIG_PATH, normalizeDnsConfig(config));
}
async function writeMosdnsConfig(config) {
  const normalized = normalizeDnsConfig(config);
  validateDnsConfigForSave(normalized);
  const resolvedListenAddresses = await resolveDnsListenAddresses(normalized);
  const runtimeConfig = {
    ...normalized,
    listenAddress: resolvedListenAddresses[0] ?? normalized.listenAddress,
    listenAddresses: resolvedListenAddresses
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
function validateCronField(field, min, max) {
  if (!field) return false;
  return field.split(",").every((part) => {
    if (!part) return false;
    const [rawRangePart, stepPart, extraPart] = part.split("/");
    const rangePart = rawRangePart ?? "";
    if (extraPart !== void 0) return false;
    if (stepPart !== void 0) {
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
    return range.length === 1 || numbers[0] <= numbers[1];
  });
}
function validateCronExpression(cronExpr) {
  const normalized = cleanScalar(cronExpr);
  if (!normalized) return false;
  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) return false;
  return [
    validateCronField(fields[0], 0, 59),
    validateCronField(fields[1], 0, 23),
    validateCronField(fields[2], 1, 31),
    validateCronField(fields[3], 1, 12),
    validateCronField(fields[4], 0, 7)
  ].every(Boolean);
}

// server/cli/init-config.ts
async function main() {
  await writeMosdnsConfig(DEFAULT_DNS_CONFIG);
  console.log("mosdns default config initialized");
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
