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
var AI_RULE_SOURCES = [
  {
    name: "OpenAI",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/OpenAI/OpenAI.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/OpenAI/OpenAI.list"
    ]
  },
  {
    name: "Claude",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Claude/Claude.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Claude/Claude.list"
    ]
  },
  {
    name: "Gemini",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Gemini/Gemini.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Gemini/Gemini.list"
    ]
  },
  {
    name: "Copilot",
    urls: [
      "https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Copilot/Copilot.list",
      "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Copilot/Copilot.list"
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
async function resolveHostDnsAddresses(config, context) {
  const normalized = normalizeDnsConfig(config);
  if (normalized.listenPort !== 53) return [];
  const listenAddresses = await resolveDnsListenAddresses(normalized, context);
  const hostResolverAddresses = listenAddresses.filter((address) => !isWildcardIpv4Address(address));
  if (hostResolverAddresses.length === 0) {
    throw new ServiceError("VALIDATION_ERROR", "\u6CA1\u6709\u53EF\u5199\u5165 resolv.conf \u7684\u5177\u4F53 DNS \u76D1\u542C\u5730\u5740");
  }
  return hostResolverAddresses;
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
async function writeWebuiConfig(config) {
  await ensureMosdnsDirectories();
  await writeJsonFile(WEBUI_CONFIG_PATH, normalizeDnsConfig(config));
}
async function readDnsConfig() {
  try {
    const raw = await readTextFile(WEBUI_CONFIG_PATH);
    return normalizeDnsConfig(JSON.parse(raw));
  } catch {
    return cloneDefaultConfig();
  }
}
var cachedSystemdAvailable = null;
var mockServiceRunning = null;
var mockServiceEnabled = null;
var mockCacheEntries = [];
async function isSystemdAvailable() {
  if (cachedSystemdAvailable !== null) return cachedSystemdAvailable;
  try {
    const check = await execCommand("which", ["systemctl"], { timeoutMs: 2e3 });
    if (check.exitCode !== 0 || !check.stdout) {
      cachedSystemdAvailable = false;
      return false;
    }
    const probe = await execCommand("systemctl", ["is-active", "mosdns"], { timeoutMs: 2e3 });
    const combined = `${probe.stdout} ${probe.stderr}`.toLowerCase();
    cachedSystemdAvailable = !combined.includes("system has not been booted with systemd") && !combined.includes("failed to connect to bus");
  } catch {
    cachedSystemdAvailable = false;
  }
  return cachedSystemdAvailable;
}
async function ensureMockStateInitialized() {
  if (mockServiceRunning !== null && mockServiceEnabled !== null) return;
  const config = await readDnsConfig();
  mockServiceRunning = config.enabled;
  mockServiceEnabled = config.enabled;
}
async function systemctl(args) {
  try {
    const result = await execCommand("systemctl", args);
    return {
      ok: result.exitCode === 0,
      stdout: result.stdout,
      stderr: result.stderr
    };
  } catch (err) {
    return {
      ok: false,
      stdout: "",
      stderr: err instanceof Error ? err.message : String(err)
    };
  }
}
function commandErrorMessage(action, stderr, stdout) {
  return `mosdns ${action} \u5931\u8D25: ${stderr || stdout || "systemctl \u8FD4\u56DE\u975E\u96F6\u72B6\u6001"}`;
}
async function getMosdnsStatus() {
  const config = await readDnsConfig();
  const hasSystemd = await isSystemdAvailable();
  let listenAddresses = [];
  let hostResolverAddresses = [];
  let hostResolverAddress = null;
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
      ...hostResolverError ? { error: hostResolverError } : {}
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
    ...errorText ? { error: errorText } : {}
  };
}
async function controlMosdns(action) {
  if (!await isSystemdAvailable()) {
    await ensureMockStateInitialized();
    if (action === "enable") mockServiceEnabled = true;
    else if (action === "disable") mockServiceEnabled = false;
    else if (action === "start" || action === "restart" || action === "reload") mockServiceRunning = true;
    else if (action === "stop") mockServiceRunning = false;
    return { success: true, message: `mosdns ${action} \u5B8C\u6210` };
  }
  const result = await systemctl([action, "mosdns"]);
  if (!result.ok) {
    throw new ServiceError("SYSTEM_ERROR", commandErrorMessage(action, result.stderr, result.stdout));
  }
  return { success: true, message: `mosdns ${action} \u5B8C\u6210` };
}
async function startMosdns() {
  return controlMosdns("start");
}
async function stopMosdns() {
  return controlMosdns("stop");
}
async function restartMosdns() {
  return controlMosdns("restart");
}
async function clearMosdnsCache() {
  mockCacheEntries = [];
  const flushed = await flushMosdnsCacheWithApi();
  await removeCacheDumpFiles();
  if (flushed || !await isSystemdAvailable()) {
    return { success: true, message: "DNS \u7F13\u5B58\u5DF2\u6E05\u9664" };
  }
  const status = await getMosdnsStatus();
  if (status.running) {
    await stopMosdns();
  }
  await removeCacheDumpFiles();
  if (status.running || status.enabled) {
    await startMosdns();
  }
  return { success: true, message: "DNS \u7F13\u5B58\u5DF2\u6E05\u9664" };
}
async function fetchOk(url, timeoutMs) {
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
async function flushMosdnsCacheWithApi() {
  return fetchOk(`http://${MOSDNS_API_ADDR}/plugins/cache/flush`, 5e3);
}
async function removeCacheDumpFiles() {
  await Promise.all([
    rm(MOSDNS_CACHE_DUMP_PATH, { force: true }),
    rm(LEGACY_MOSDNS_CACHE_DUMP_PATH, { force: true })
  ].map((task) => task.catch(() => void 0)));
}
async function fetchText(url, timeoutMs = 12e3) {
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
async function downloadToFile(urls, tmpPath) {
  await rm(tmpPath, { force: true }).catch(() => void 0);
  for (const url of urls) {
    const content = await fetchText(url);
    if (content) {
      await writeTextFile(tmpPath, content.endsWith("\n") ? content : `${content}
`);
      return true;
    }
    await rm(tmpPath, { force: true }).catch(() => void 0);
  }
  return false;
}
function assetFileName(path) {
  return path.slice(ASSETS_DIR.length + 1);
}
async function createAssetSyncStagingDir() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const stagingDir = `${ASSETS_DIR}/.sync-${suffix}`;
  await mkdir(stagingDir, { recursive: true });
  return stagingDir;
}
async function downloadAssetToPath(asset, destPath) {
  return downloadToFile(asset.urls, destPath);
}
function parseClashDomainRules(content) {
  const domains = /* @__PURE__ */ new Set();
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
async function downloadAiDomainsToPath(destPath) {
  const parsedDomains = /* @__PURE__ */ new Set();
  const tmpPaths = [];
  try {
    for (const source of AI_RULE_SOURCES) {
      const tmpPath = `${destPath}.${source.name}.download`;
      tmpPaths.push(tmpPath);
      if (!await downloadToFile(source.urls, tmpPath)) {
        return false;
      }
      for (const domain of parseClashDomainRules(await readTextFile(tmpPath))) {
        parsedDomains.add(domain);
      }
    }
    if (parsedDomains.size === 0) return false;
    const tmpMergedPath = `${destPath}.download`;
    tmpPaths.push(tmpMergedPath);
    await writeTextFile(tmpMergedPath, `${[...parsedDomains].sort().join("\n")}
`);
    await rename2(tmpMergedPath, destPath);
    return true;
  } finally {
    await Promise.all(tmpPaths.map((tmpPath) => rm(tmpPath, { force: true }).catch(() => void 0)));
  }
}
async function commitStagedAssets(assets) {
  const backups = [];
  const committed = [];
  try {
    for (const asset of assets) {
      await rm(asset.backupPath, { force: true }).catch(() => void 0);
      if (await fileExists(asset.finalPath)) {
        await rename2(asset.finalPath, asset.backupPath);
        backups.push(asset);
      }
      await rename2(asset.stagePath, asset.finalPath);
      committed.push(asset);
    }
  } catch (err) {
    for (const asset of committed.reverse()) {
      await rm(asset.finalPath, { force: true }).catch(() => void 0);
    }
    for (const asset of backups.reverse()) {
      if (await fileExists(asset.backupPath)) {
        await rm(asset.finalPath, { force: true }).catch(() => void 0);
        await rename2(asset.backupPath, asset.finalPath).catch(() => void 0);
      }
    }
    throw err;
  }
}
async function ensureAssetSyncScript() {
  await ensureMosdnsDirectories();
  const nodePath = process.env.MOSDNS_WEBUI_NODE || process.execPath;
  const appHome = process.env.MOSDNS_WEBUI_HOME || process.cwd();
  const cliPath = `${appHome}/dist-server/cli/sync-assets.js`;
  const shellQuote = (value) => `'${value.replace(/'/g, "'\\''")}'`;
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
  await chmod(SYNC_SCRIPT_PATH, 493);
}
async function syncAssets() {
  const timestamp = (/* @__PURE__ */ new Date()).toISOString();
  const failedAssets = [];
  await ensureMosdnsDirectories();
  await ensureAssetPlaceholders();
  await ensureAssetSyncScript();
  const stagingDir = await createAssetSyncStagingDir();
  try {
    const stagedAssets = ASSET_SOURCES.map((asset) => {
      const filename = assetFileName(asset.path);
      return {
        name: asset.name,
        stagePath: `${stagingDir}/${filename}`,
        finalPath: asset.path,
        backupPath: `${stagingDir}/${filename}.previous`
      };
    });
    const aiStagePath = `${stagingDir}/${assetFileName(ASSET_PATHS.aiDomains)}`;
    const results = await Promise.all(
      ASSET_SOURCES.map(async (asset, index) => ({
        asset,
        ok: await downloadAssetToPath(asset, stagedAssets[index].stagePath)
      }))
    );
    for (const { asset, ok } of results) {
      if (!ok) {
        failedAssets.push(asset.name);
      }
    }
    if (!await downloadAiDomainsToPath(aiStagePath)) {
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
            backupPath: `${stagingDir}/${assetFileName(ASSET_PATHS.aiDomains)}.previous`
          }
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
          lastSyncTime: timestamp
        }
      });
    }
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => void 0);
  }
  return {
    success: failedAssets.length === 0,
    message: failedAssets.length === 0 ? "\u89C4\u5219\u8D44\u4EA7\u540C\u6B65\u5B8C\u6210\uFF0Cmosdns \u5DF2\u91CD\u65B0\u52A0\u8F7D\u5E76\u6E05\u7406\u7F13\u5B58" : `\u90E8\u5206\u89C4\u5219\u8D44\u4EA7\u540C\u6B65\u5931\u8D25: ${failedAssets.join(", ")}`,
    timestamp,
    failedAssets
  };
}

// server/cli/sync-assets.ts
async function main() {
  const result = await syncAssets();
  const failed = result.failedAssets?.length ? ` (${result.failedAssets.join(", ")})` : "";
  console.log(`${result.message}${failed}`);
  process.exit(result.success ? 0 : 1);
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
