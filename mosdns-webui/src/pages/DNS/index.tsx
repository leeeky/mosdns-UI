import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";
import { api } from "../../lib/api-client";
import { toast } from "../../stores/toast-store";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import StickyTopbar, { NAV_SECTIONS, type SectionId } from "./StickyTopbar";
import SmartDnsPanel from "./SmartDnsPanel";
import ProxyDnsPanel from "./ProxyDnsPanel";
import DnsCachePanel from "./DnsCachePanel";
import DnsTestPanel from "./DnsTestPanel";
import type { ResolvedTheme, ThemePreference } from "../../App";
import type { DnsConfig, DnsStatus, SmartDnsConfig, StaticHostRecord, SyncResult } from "./types";

interface DNSProps {
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onSelectTheme: (pref: ThemePreference) => void;
}

type ConfigResponse = DnsConfig | { config?: DnsConfig };
type SyncResponse = Partial<SyncResult> & {
  lastSyncTime?: string | null;
  config?: DnsConfig;
};
type CronResponse = {
  syncEnabled?: boolean;
  config?: DnsConfig;
  smart?: Partial<SmartDnsConfig>;
};
type ToggleResponse = Partial<DnsStatus>;

function isDnsConfig(value: unknown): value is DnsConfig {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<DnsConfig>;
  return (
    (candidate.mode === "smart" || candidate.mode === "proxy") &&
    (typeof candidate.listenAddress === "string" || Array.isArray(candidate.listenAddresses)) &&
    typeof candidate.listenPort === "number" &&
    !!candidate.smart &&
    !!candidate.proxy
  );
}

function normalizeStaticHosts(value: unknown): StaticHostRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((record): record is Partial<StaticHostRecord> => !!record && typeof record === "object")
    .map((record, index) => ({
      id: typeof record.id === "string" && record.id ? record.id : `host-${index + 1}`,
      domain: typeof record.domain === "string" ? record.domain : "",
      ips: Array.isArray(record.ips)
        ? record.ips.filter((ip): ip is string => typeof ip === "string")
        : [],
    }));
}

function normalizeClientConfig(config: DnsConfig): DnsConfig {
  const listenAddresses = Array.isArray((config as Partial<DnsConfig>).listenAddresses)
    ? (config as Partial<DnsConfig>).listenAddresses!.filter((address): address is string => typeof address === "string" && !!address.trim())
    : [];
  const legacyListenAddress = typeof (config as Partial<DnsConfig>).listenAddress === "string"
    ? (config as Partial<DnsConfig>).listenAddress!.trim()
    : "";
  const normalizedListenAddresses = listenAddresses.length > 0
    ? listenAddresses
    : [legacyListenAddress || "127.0.0.1"];

  return {
    ...config,
    listenMode: "custom",
    listenAddress: normalizedListenAddresses[0] ?? "127.0.0.1",
    listenAddresses: normalizedListenAddresses,
    staticHosts: normalizeStaticHosts((config as Partial<DnsConfig>).staticHosts),
  };
}

function extractDnsConfig(value: unknown): DnsConfig | null {
  if (isDnsConfig(value)) return normalizeClientConfig(value);
  if (!value || typeof value !== "object") return null;
  const maybeWrapped = value as { config?: unknown };
  return isDnsConfig(maybeWrapped.config) ? normalizeClientConfig(maybeWrapped.config) : null;
}

function serializePersistedConfig(config: DnsConfig): string {
  return JSON.stringify({
    mode: config.mode,
    listenAddress: config.listenAddress,
    listenAddresses: config.listenAddresses,
    listenPort: config.listenPort,
    staticHosts: config.staticHosts,
    smart: {
      localDnsServers: config.smart.localDnsServers,
      remoteDnsServers: config.smart.remoteDnsServers,
      rules: config.smart.rules,
      syncCron: config.smart.syncCron,
    },
    proxy: {
      defaultDnsServers: config.proxy.defaultDnsServers,
      rules: config.proxy.rules,
    },
  });
}

function getRunningFromStatus(status: Partial<DnsStatus> | null | undefined): boolean | null {
  return typeof status?.running === "boolean" ? status.running : null;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function hasUpstreamServers(servers: string[]): boolean {
  return servers.some((server) => server.trim());
}

function isIpv4Address(value: string): boolean {
  const parts = value.trim().split(".");
  if (parts.length !== 4) return false;

  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const octet = Number(part);
    return Number.isInteger(octet) && octet >= 0 && octet <= 255;
  });
}

function hasInvalidStaticHosts(records: StaticHostRecord[]): boolean {
  return records.some((record) => {
    const ips = record.ips.map((ip) => ip.trim()).filter(Boolean);
    return !record.domain.trim() || ips.length === 0 || !ips.every(isIpv4Address);
  });
}

function splitListenAddressInput(value: string): string[] {
  return value.split(/[,\s]+/).map((address) => address.trim()).filter(Boolean);
}

function getPrimaryListenAddress(addresses: string[]): string {
  return addresses.map((address) => address.trim()).find(Boolean) ?? "";
}

function updateListenAddressList(config: DnsConfig, listenAddresses: string[]): DnsConfig {
  return {
    ...config,
    listenAddress: getPrimaryListenAddress(listenAddresses),
    listenAddresses,
  };
}

function getSaveValidationMessage(config: DnsConfig): string | null {
  if (config.listenMode === "custom") {
    if (config.listenAddresses.length === 0 || !config.listenAddresses.every(isIpv4Address)) {
      return "监听地址必须是 IPv4 地址，无法保存";
    }

    if (config.listenPort === 53 && config.listenAddresses.every((address) => address === "0.0.0.0")) {
      return "53 端口接管时至少需要一个具体监听地址";
    }
  }

  if (hasInvalidStaticHosts(config.staticHosts)) {
    return "静态解析记录不完整，无法保存";
  }

  if (config.mode === "smart") {
    if (!hasUpstreamServers(config.smart.localDnsServers)) {
      return "本地上游池不能为空，无法保存";
    }

    if (!hasUpstreamServers(config.smart.remoteDnsServers)) {
      return "远端上游池不能为空，无法保存";
    }

    return null;
  }

  if (!hasUpstreamServers(config.proxy.defaultDnsServers)) {
    return "代理 DNS 默认上游池不能为空，无法保存";
  }

  return null;
}

const inputBaseClass =
  "ui-focus-ring h-8 min-w-0 flex-1 rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2.5 font-mono text-xs tabular-nums text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] hover:border-[var(--border-hover)] transition-colors duration-150";

const iconDeleteClass =
  "ui-focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)] transition-colors duration-150 hover:border-[var(--danger-border)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]";

const iconAddClass =
  "ui-focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--btn-secondary-border)] bg-[var(--btn-secondary-bg)] text-[var(--btn-secondary-text)] transition-colors duration-150 hover:bg-[var(--btn-secondary-hover)] hover:border-[var(--border-hover)]";

export default function DNS({ themePreference, resolvedTheme, onSelectTheme }: DNSProps) {
  const [config, setConfig] = useState<DnsConfig | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");
  const [activeSection, setActiveSection] = useState<SectionId>("section-network");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [isCronUpdating, setIsCronUpdating] = useState(false);
  const [serviceRunning, setServiceRunning] = useState<boolean | null>(null);
  const [newLocalUpstream, setNewLocalUpstream] = useState("");
  const [newRemoteUpstream, setNewRemoteUpstream] = useState("");
  const [newProxyUpstream, setNewProxyUpstream] = useState("");

  useEffect(() => {
    const fetchInitialState = async () => {
      try {
        const [configResult, statusResult] = await Promise.allSettled([
          api.get<ConfigResponse>("/dns/config"),
          api.get<DnsStatus>("/dns/status"),
        ]);

        if (configResult.status === "fulfilled") {
          const nextConfig = extractDnsConfig(configResult.value);
          if (nextConfig) {
            setConfig(nextConfig);
            setSavedSnapshot(serializePersistedConfig(nextConfig));
          }
        } else {
          console.error(configResult.reason);
        }

        if (statusResult.status === "fulfilled") {
          const running = getRunningFromStatus(statusResult.value);
          if (running !== null) {
            setServiceRunning(running);
          }
        } else {
          console.error(statusResult.reason);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    };
    void fetchInitialState();
  }, []);

  // ScrollSpy linkage
  useEffect(() => {
    if (isLoading || !config) return;

    const sectionIds = NAV_SECTIONS.map((s) => s.id);
    const updateActiveFromScroll = () => {
      const scrollBottom = window.innerHeight + window.scrollY;
      const docHeight = document.documentElement.scrollHeight;
      if (docHeight - scrollBottom < 36) {
        setActiveSection(sectionIds[sectionIds.length - 1]!);
        return;
      }

      const offset = 96;
      let current: SectionId = sectionIds[0]!;
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= offset) {
          current = id;
        }
      }
      setActiveSection(current);
    };

    updateActiveFromScroll();
    window.addEventListener("scroll", updateActiveFromScroll, { passive: true });
    return () => window.removeEventListener("scroll", updateActiveFromScroll);
  }, [isLoading, config]);

  const isDirty = useMemo(() => {
    if (!config || !savedSnapshot) return false;
    return serializePersistedConfig(config) !== savedSnapshot;
  }, [config, savedSnapshot]);

  const navigateToSection = (id: SectionId) => {
    setActiveSection(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const refreshStatus = async () => {
    const status = await api.get<DnsStatus>("/dns/status");
    const running = getRunningFromStatus(status);
    if (running !== null) {
      setServiceRunning(running);
      return running;
    }
    return null;
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingSpinner size="lg" className="py-12" />
      </div>
    );
  }

  if (!config) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-sm text-[var(--text-secondary)]">加载 DNS 配置失败，请稍后重试</p>
      </div>
    );
  }

  const editableListenAddresses = config.listenAddresses.length > 0 ? config.listenAddresses : [""];

  const updateCustomListenAddress = (index: number, value: string) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const nextAddresses = [...editableListenAddresses];
      nextAddresses[index] = value;
      return updateListenAddressList(prev, nextAddresses);
    });
  };

  const addCustomListenAddress = () => {
    setConfig((prev) => (prev ? updateListenAddressList(prev, [...editableListenAddresses, ""]) : prev));
  };

  const removeCustomListenAddress = (index: number) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const nextAddresses = editableListenAddresses.filter((_, addressIndex) => addressIndex !== index);
      return updateListenAddressList(prev, nextAddresses.length > 0 ? nextAddresses : [""]);
    });
  };

  const updateSmartUpstream = (pool: "localDnsServers" | "remoteDnsServers", index: number, value: string) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const nextServers = [...prev.smart[pool]];
      nextServers[index] = value;
      return {
        ...prev,
        smart: { ...prev.smart, [pool]: nextServers },
      };
    });
  };

  const addSmartUpstream = (pool: "localDnsServers" | "remoteDnsServers") => {
    const raw = pool === "localDnsServers" ? newLocalUpstream.trim() : newRemoteUpstream.trim();
    if (!raw) return;
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            smart: { ...prev.smart, [pool]: [...prev.smart[pool], raw] },
          }
        : prev,
    );
    if (pool === "localDnsServers") setNewLocalUpstream("");
    else setNewRemoteUpstream("");
  };

  const removeSmartUpstream = (pool: "localDnsServers" | "remoteDnsServers", index: number) => {
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            smart: { ...prev.smart, [pool]: prev.smart[pool].filter((_, serverIndex) => serverIndex !== index) },
          }
        : prev,
    );
  };

  const updateProxyUpstream = (index: number, value: string) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const nextServers = [...prev.proxy.defaultDnsServers];
      nextServers[index] = value;
      return {
        ...prev,
        proxy: { ...prev.proxy, defaultDnsServers: nextServers },
      };
    });
  };

  const addProxyUpstream = () => {
    const raw = newProxyUpstream.trim();
    if (!raw) return;
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            proxy: { ...prev.proxy, defaultDnsServers: [...prev.proxy.defaultDnsServers, raw] },
          }
        : prev,
    );
    setNewProxyUpstream("");
  };

  const removeProxyUpstream = (index: number) => {
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            proxy: {
              ...prev.proxy,
              defaultDnsServers: prev.proxy.defaultDnsServers.filter((_, serverIndex) => serverIndex !== index),
            },
          }
        : prev,
    );
  };

  const handleSave = async () => {
    const validationMessage = getSaveValidationMessage(config);
    if (validationMessage) {
      toast.error(validationMessage);
      return;
    }

    setIsSaving(true);
    try {
      const res = await api.put<ConfigResponse>("/dns/config", config);
      const savedConfig = extractDnsConfig(res);
      if (savedConfig) {
        setConfig(savedConfig);
        setSavedSnapshot(serializePersistedConfig(savedConfig));
      } else {
        setSavedSnapshot(serializePersistedConfig(config));
      }
      await refreshStatus().catch((e) => console.error(e));
      toast.success("DNS 配置已保存并应用");
    } catch (e) {
      console.error(e);
      toast.error(getErrorMessage(e, "保存 DNS 配置失败"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async () => {
    const targetEnabled = serviceRunning === true ? false : true;
    setIsToggling(true);
    try {
      const res = await api.post<ToggleResponse>("/dns/toggle", { enabled: targetEnabled });
      const enabled = typeof res?.enabled === "boolean" ? res.enabled : targetEnabled;
      const running = getRunningFromStatus(res);
      if (running !== null) {
        setServiceRunning(running);
        setConfig((prev) => (prev ? { ...prev, enabled } : prev));
        toast.success(enabled ? "mosdns 已启动" : "mosdns 已停止，当前 53 端口不会提供 DNS 服务");
        return;
      }

      const refreshed = await refreshStatus();
      if (refreshed !== null) {
        setConfig((prev) => (prev ? { ...prev, enabled } : prev));
        toast.success(enabled ? "mosdns 已启动" : "mosdns 已停止，当前 53 端口不会提供 DNS 服务");
      } else {
        toast.info("mosdns 状态已更新");
      }
    } catch (e) {
      console.error(e);
      toast.error(getErrorMessage(e, "切换 mosdns 状态失败"));
    } finally {
      setIsToggling(false);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const res = await api.post<SyncResponse>("/dns/sync");
      if (res?.success === false) {
        toast.warning(res.message || "部分 DNS 规则资产同步失败，已保留旧资产");
        return;
      }

      const syncedConfig = extractDnsConfig(res);
      if (syncedConfig) {
        setConfig(syncedConfig);
        toast.success(res?.message || "DNS 规则资产同步完成");
        return;
      }

      const lastSyncTime = res?.lastSyncTime ?? res?.timestamp ?? new Date().toISOString();
      setConfig((prev) =>
        prev
          ? {
              ...prev,
              smart: { ...prev.smart, lastSyncTime },
            }
          : prev,
      );
      toast.success(res?.message || "DNS 规则资产同步完成");
    } catch (e) {
      console.error(e);
      toast.error(getErrorMessage(e, "同步 DNS 规则资产失败"));
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCronToggle = async (enabled: boolean) => {
    setIsCronUpdating(true);
    try {
      const res = await api.put<CronResponse>("/dns/cron", { enabled, cronExpr: config.smart.syncCron });
      const updatedConfig = extractDnsConfig(res);
      if (updatedConfig) {
        setConfig(updatedConfig);
        toast.success(enabled ? "定时同步已开启" : "定时同步已关闭");
        return;
      }

      const syncEnabled = typeof res?.syncEnabled === "boolean" ? res.syncEnabled : enabled;
      setConfig((prev) =>
        prev
          ? {
              ...prev,
              smart: {
                ...prev.smart,
                ...res?.smart,
                syncEnabled,
                syncCron: res?.smart?.syncCron ?? prev.smart.syncCron,
              },
            }
          : prev,
      );
      toast.success(enabled ? "定时同步已开启" : "定时同步已关闭");
    } catch (e) {
      console.error(e);
      toast.error(getErrorMessage(e, "更新定时同步失败"));
    } finally {
      setIsCronUpdating(false);
    }
  };

  return (
    <>
      <StickyTopbar
        activeSection={activeSection}
        onNavigate={navigateToSection}
        serviceRunning={serviceRunning}
        isToggling={isToggling}
        onToggleService={handleToggle}
        isDirty={isDirty}
        isSaving={isSaving}
        onSave={handleSave}
        themePreference={themePreference}
        resolvedTheme={resolvedTheme}
        onSelectTheme={onSelectTheme}
      />

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 space-y-6">
        {/* 分组 1：系统配置（需保存生效） */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                系统配置
              </h2>
              <span className="text-xs text-[var(--text-secondary)]">
                修改以下参数后，需点击顶栏“保存配置”生效
              </span>
            </div>
            {isDirty && (
              <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                存在未保存的修改
              </span>
            )}
          </div>

          {/* 1. 监听与上游（上通栏 + 下双栏） */}
          <section id="section-network" className="scroll-mt-20 space-y-4">
            {/* 上方通栏：解析模式 + 监听地址 + 监听端口 */}
            <div className="p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="grid grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)_120px] gap-4 items-start">
                {/* 解析模式 */}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">
                    解析模式
                  </div>
                  <div className="inline-flex items-center h-8 p-0.5 bg-[var(--bg-input)] border border-[var(--border-input)] rounded-md">
                    <button
                      type="button"
                      onClick={() => setConfig((prev) => (prev ? { ...prev, mode: "smart" } : prev))}
                      className={cn(
                        "ui-focus-ring h-6.5 px-3 rounded text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0",
                        config.mode === "smart"
                          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent",
                      )}
                    >
                      智能 DNS
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfig((prev) => (prev ? { ...prev, mode: "proxy" } : prev))}
                      className={cn(
                        "ui-focus-ring h-6.5 px-3 rounded text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0",
                        config.mode === "proxy"
                          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent",
                      )}
                    >
                      代理 DNS
                    </button>
                  </div>
                </div>

                {/* 监听地址 */}
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      监听地址
                    </span>
                    <button
                      type="button"
                      onClick={addCustomListenAddress}
                      className="ui-focus-ring rounded inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />
                      添加地址
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {editableListenAddresses.map((address, index) => (
                      <div key={`${index}-${editableListenAddresses.length}`} className="flex items-center gap-1.5">
                        <input
                          aria-label={`监听地址 ${index + 1}`}
                          value={address}
                          onChange={(event) => updateCustomListenAddress(index, event.target.value)}
                          onBlur={(event) => {
                            const parsed = splitListenAddressInput(event.target.value);
                            if (parsed.length <= 1) return;
                            setConfig((prev) =>
                              prev ? updateListenAddressList(prev, [
                                ...editableListenAddresses.slice(0, index),
                                ...parsed,
                                ...editableListenAddresses.slice(index + 1),
                              ]) : prev,
                            );
                          }}
                          placeholder="127.0.0.1"
                          className={inputBaseClass}
                        />
                        <button
                          type="button"
                          onClick={() => removeCustomListenAddress(index)}
                          className={iconDeleteClass}
                          aria-label={`删除监听地址 ${index + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 监听端口 */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="listen-port-input"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    监听端口
                  </label>
                  <input
                    id="listen-port-input"
                    type="number"
                    value={String(config.listenPort)}
                    onChange={(e) =>
                      setConfig((prev) =>
                        prev
                          ? { ...prev, listenPort: parseInt(e.target.value, 10) || 53 }
                          : prev,
                      )
                    }
                    className={cn(inputBaseClass, "w-full")}
                  />
                </div>
              </div>
            </div>

            {/* 下方等高双栏：上游规划 */}
            {config.mode === "smart" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                {/* 左栏：本地上游池 */}
                <div className="p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-col">
                  <div className="pb-3 mb-3 border-b border-[var(--border-subtle)] flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      本地上游池
                    </h3>
                    <span className="text-xs text-[var(--text-secondary)]">
                      国内 / 内网域名解析
                    </span>
                  </div>

                  <div className="space-y-2 flex-1">
                    {config.smart.localDnsServers.map((server, index) => (
                      <div key={`${server}-${index}`} className="flex items-center gap-2">
                        <input
                          aria-label={`本地上游 ${index + 1}`}
                          value={server}
                          onChange={(event) => updateSmartUpstream("localDnsServers", index, event.target.value)}
                          placeholder="119.29.29.29"
                          className={inputBaseClass}
                        />
                        <button
                          type="button"
                          onClick={() => removeSmartUpstream("localDnsServers", index)}
                          className={iconDeleteClass}
                          aria-label={`删除本地上游 ${index + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 mt-3 border-t border-[var(--border-subtle)] flex items-center gap-2">
                    <input
                      aria-label="新增本地上游"
                      value={newLocalUpstream}
                      onChange={(event) => setNewLocalUpstream(event.target.value)}
                      onKeyDown={(event) => event.key === "Enter" && addSmartUpstream("localDnsServers")}
                      placeholder="添加本地 DNS，如 223.5.5.5"
                      className={inputBaseClass}
                    />
                    <button
                      type="button"
                      onClick={() => addSmartUpstream("localDnsServers")}
                      className={iconAddClass}
                      aria-label="添加本地上游"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* 右栏：远端上游池 */}
                <div className="p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-col">
                  <div className="pb-3 mb-3 border-b border-[var(--border-subtle)] flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      远端上游池
                    </h3>
                    <span className="text-xs text-[var(--text-secondary)]">
                      海外 / 加密上游解析
                    </span>
                  </div>

                  <div className="space-y-2 flex-1">
                    {config.smart.remoteDnsServers.map((server, index) => (
                      <div key={`${server}-${index}`} className="flex items-center gap-2">
                        <input
                          aria-label={`远端上游 ${index + 1}`}
                          value={server}
                          onChange={(event) => updateSmartUpstream("remoteDnsServers", index, event.target.value)}
                          placeholder="tls://8.8.8.8"
                          className={inputBaseClass}
                        />
                        <button
                          type="button"
                          onClick={() => removeSmartUpstream("remoteDnsServers", index)}
                          className={iconDeleteClass}
                          aria-label={`删除远端上游 ${index + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 mt-3 border-t border-[var(--border-subtle)] flex items-center gap-2">
                    <input
                      aria-label="新增远端上游"
                      value={newRemoteUpstream}
                      onChange={(event) => setNewRemoteUpstream(event.target.value)}
                      onKeyDown={(event) => event.key === "Enter" && addSmartUpstream("remoteDnsServers")}
                      placeholder="添加远端 DNS，如 tls://1.1.1.1"
                      className={inputBaseClass}
                    />
                    <button
                      type="button"
                      onClick={() => addSmartUpstream("remoteDnsServers")}
                      className={iconAddClass}
                      aria-label="添加远端上游"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                <div className="pb-3 mb-3 border-b border-[var(--border-subtle)] flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    默认上游池
                  </h3>
                  <span className="text-xs text-[var(--text-secondary)]">
                    代理模式下未命中自定义规则时统一转发
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {config.proxy.defaultDnsServers.map((server, index) => (
                    <div key={`${server}-${index}`} className="flex items-center gap-2">
                      <input
                        aria-label={`默认上游 ${index + 1}`}
                        value={server}
                        onChange={(event) => updateProxyUpstream(index, event.target.value)}
                        placeholder="119.29.29.29"
                        className={inputBaseClass}
                      />
                      <button
                        type="button"
                        onClick={() => removeProxyUpstream(index)}
                        className={iconDeleteClass}
                        aria-label={`删除默认上游 ${index + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-2">
                    <input
                      aria-label="新增默认上游"
                      value={newProxyUpstream}
                      onChange={(event) => setNewProxyUpstream(event.target.value)}
                      onKeyDown={(event) => event.key === "Enter" && addProxyUpstream()}
                      placeholder="添加默认 DNS，如 8.8.8.8"
                      className={inputBaseClass}
                    />
                    <button
                      type="button"
                      onClick={addProxyUpstream}
                      className={iconAddClass}
                      aria-label="添加默认上游"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 2. 规则与静态解析 */}
          <section id="section-rules" className="scroll-mt-20">
            {config.mode === "smart" ? (
              <SmartDnsPanel
                config={config.smart}
                staticHosts={config.staticHosts}
                onUpdate={(updates) =>
                  setConfig((prev) =>
                    prev
                      ? { ...prev, smart: { ...prev.smart, ...updates } }
                      : prev,
                  )
                }
                onUpdateStaticHosts={(staticHosts) =>
                  setConfig((prev) => (prev ? { ...prev, staticHosts } : prev))
                }
                onSyncAssets={handleSync}
                isSyncing={isSyncing}
                onToggleSync={handleCronToggle}
                isCronUpdating={isCronUpdating}
              />
            ) : (
              <ProxyDnsPanel
                config={config.proxy}
                staticHosts={config.staticHosts}
                onUpdate={(updates) =>
                  setConfig((prev) =>
                    prev
                      ? { ...prev, proxy: { ...prev.proxy, ...updates } }
                      : prev,
                  )
                }
                onUpdateStaticHosts={(staticHosts) =>
                  setConfig((prev) => (prev ? { ...prev, staticHosts } : prev))
                }
              />
            )}
          </section>
        </div>

        {/* 视觉分割线 + 分组 2：实时状态与诊断（即时生效） */}
        <div className="pt-6 border-t border-[var(--border-subtle)] space-y-4">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              实时状态与诊断
            </h2>
            <span className="text-xs text-[var(--text-secondary)]">
              以下运维操作即时生效，无需点击“保存配置”
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <section id="section-cache" className="scroll-mt-20">
              <DnsCachePanel />
            </section>

            <section id="section-test" className="scroll-mt-20">
              <DnsTestPanel config={config} />
            </section>
          </div>
        </div>
      </main>
    </>
  );
}
