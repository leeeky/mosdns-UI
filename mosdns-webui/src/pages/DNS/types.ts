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
  localDnsServers: string[];   // 本地上游池
  remoteDnsServers: string[];  // 远端上游池
  rules: DiyRule[];            // 自定义规则
  syncEnabled: boolean;        // 是否启用定时同步
  syncCron: string;            // cron 表达式
  lastSyncTime: string | null; // 上次同步时间
}

/** 代理 DNS 配置 */
export interface ProxyDnsConfig {
  defaultDnsServers: string[]; // 默认上游池
  rules: DiyRule[];            // 自定义规则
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

/** DNS 缓存条目 */
export interface CacheEntry {
  domain: string;
  type: string;
  value: string;
  ttl: number;
}

/** DNS 运行状态 */
export interface DnsStatus {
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
}

/** 资产同步结果 */
export interface SyncResult {
  success: boolean;
  message: string;
  timestamp: string;
  lastSyncTime?: string | null;
  failedAssets?: string[];
}

/** DNS 解析测试结果 */
export type DnsTestOutcome = "answered" | "no_data" | "nxdomain" | "server_error" | "refused" | "transport_error";

export interface DnsTestResult {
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
}
