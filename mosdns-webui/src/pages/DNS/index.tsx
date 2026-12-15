import { useEffect, useState } from "react";
import {
  Save, Power, Server, Shield, Globe, Plus, Trash2, Database,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "../../lib/utils";
import { api } from "../../lib/api-client";
import { toast } from "../../stores/toast-store";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import FormInput from "../../components/ui/FormInput";
import Button from "../../components/ui/Button";
import SmartDnsPanel from "./SmartDnsPanel";
import ProxyDnsPanel from "./ProxyDnsPanel";
import DnsCachePanel from "./DnsCachePanel";
import DnsTestPanel from "./DnsTestPanel";
import type { DnsConfig, DnsStatus, SmartDnsConfig, StaticHostRecord, SyncResult } from "./types";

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

export default function DNS() {
  const [config, setConfig] = useState<DnsConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [isCronUpdating, setIsCronUpdating] = useState(false);
  const [serviceRunning, setServiceRunning] = useState<boolean | null>(null);
  const [dnsStatus, setDnsStatus] = useState<DnsStatus | null>(null);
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

        let nextConfig: DnsConfig | null = null;

        if (configResult.status === "fulfilled") {
          nextConfig = extractDnsConfig(configResult.value);
          if (nextConfig) setConfig(nextConfig);
        } else {
          console.error(configResult.reason);
        }

        if (statusResult.status === "fulfilled") {
          setDnsStatus(statusResult.value);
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
    fetchInitialState();
  }, []);

  const refreshStatus = async () => {
    const status = await api.get<DnsStatus>("/dns/status");
    setDnsStatus(status);
    const running = getRunningFromStatus(status);
    if (running !== null) {
      setServiceRunning(running);
      return running;
    }
    return null;
  };

  // ---- Loading ----
  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <LoadingSpinner size="lg" className="py-12" />
      </div>
    );
  }

  // ---- Error ----
  if (!config) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <p className="text-slate-400">加载 DNS 配置失败，请稍后重试</p>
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

  // ---- API handlers ----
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
    <div className="space-y-6">
      {/* 顶部操作栏 */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            {config.mode === "smart" ? (
              <Shield className="w-4 h-4 text-cyan-400" />
            ) : (
              <Globe className="w-4 h-4 text-indigo-400" />
            )}
            <h3 className="text-sm font-semibold text-white">解析模式</h3>
          </div>
          <div className="w-full sm:w-[360px] p-1 bg-white/5 rounded-2xl backdrop-blur-md flex">
            <button
              onClick={() =>
                setConfig((prev) =>
                  prev ? { ...prev, mode: "smart" } : prev,
                )
              }
              className={cn(
                "flex-1 py-3 px-4 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2",
                config.mode === "smart"
                  ? "bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20"
                  : "text-slate-400 hover:text-white hover:bg-white/10",
              )}
            >
              <Shield className="w-4 h-4" />
              智能 DNS
            </button>
            <button
              onClick={() =>
                setConfig((prev) =>
                  prev ? { ...prev, mode: "proxy" } : prev,
                )
              }
              className={cn(
                "flex-1 py-3 px-4 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2",
                config.mode === "proxy"
                  ? "bg-indigo-500 text-slate-950 shadow-lg shadow-indigo-500/20"
                  : "text-slate-400 hover:text-white hover:bg-white/10",
              )}
            >
              <Globe className="w-4 h-4" />
              代理 DNS
            </button>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button
            variant="primary"
            icon={<Save className="w-4 h-4" />}
            onClick={handleSave}
            disabled={isSaving}
            className="write-action"
          >
            {isSaving ? "保存中…" : "保存配置"}
          </Button>
          <button
            onClick={handleToggle}
            className={cn(
              "write-action px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all shadow-lg text-sm",
              serviceRunning === true
                ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/20"
                : "bg-slate-600 hover:bg-slate-500 text-white shadow-slate-500/20",
            )}
            disabled={isToggling}
          >
            <Power className="w-4 h-4" />
            {isToggling
              ? "处理中…"
              : serviceRunning === null
                ? "状态未知"
                : serviceRunning
                  ? "运行中"
                  : "已停止"}
          </button>
        </div>
      </div>

      {/* DNS 入口与上游 */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)] items-start gap-4">
        <div className="p-4 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
          <div className="flex items-center gap-2 mb-3">
            <Server className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">监听配置</h3>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-xs font-medium text-slate-400">监听地址</div>
              <div className="min-h-[132px] rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
                {editableListenAddresses.map((address, index) => (
                  <div key={`${index}-${editableListenAddresses.length}`} className="flex items-center gap-2">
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
                      placeholder="192.168.1.1"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/40 px-3 font-mono text-sm text-cyan-100 outline-none transition-colors placeholder:text-slate-600 focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={() => removeCustomListenAddress(index)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-400 transition-colors hover:border-rose-400/50 hover:text-rose-300"
                      aria-label={`删除监听地址 ${index + 1}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={addCustomListenAddress}
                  className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-cyan-400/30 bg-cyan-400/5 text-xs font-bold text-cyan-200 transition-colors hover:border-cyan-300 hover:bg-cyan-400/10"
                >
                  <Plus className="h-4 w-4" />
                  添加地址
                </button>
              </div>
            </div>

            <FormInput
              label="端口"
              value={String(config.listenPort)}
              onChange={(v) =>
                setConfig((prev) =>
                  prev
                    ? { ...prev, listenPort: parseInt(v) || 53 }
                    : prev,
                )
              }
              type="number"
              color="cyan"
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
          <div className="flex items-center gap-2 mb-3">
            {config.mode === "smart" ? (
              <Database className="w-4 h-4 text-cyan-400" />
            ) : (
              <Globe className="w-4 h-4 text-indigo-400" />
            )}
            <h3 className="text-sm font-semibold text-white">上游规划</h3>
          </div>

          {config.mode === "smart" ? (
            <div className="space-y-3">
              <div className="min-h-[142px] rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-2 text-xs font-medium text-slate-400">本地上游池</div>
                <div className="space-y-2">
                  {config.smart.localDnsServers.map((server, index) => (
                    <div key={`${server}-${index}`} className="flex items-center gap-2">
                      <input
                        aria-label={`本地上游 ${index + 1}`}
                        value={server}
                        onChange={(event) => updateSmartUpstream("localDnsServers", index, event.target.value)}
                        placeholder="119.29.29.29"
                        className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/40 px-3 font-mono text-sm text-cyan-100 outline-none transition-colors placeholder:text-slate-600 focus:border-cyan-400"
                      />
                      <button
                        type="button"
                        onClick={() => removeSmartUpstream("localDnsServers", index)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-400 transition-colors hover:border-rose-400/50 hover:text-rose-300"
                        aria-label={`删除本地上游 ${index + 1}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-2">
                    <input
                      aria-label="新增本地上游"
                      value={newLocalUpstream}
                      onChange={(event) => setNewLocalUpstream(event.target.value)}
                      onKeyDown={(event) => event.key === "Enter" && addSmartUpstream("localDnsServers")}
                      placeholder="添加本地 DNS..."
                      className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/30 px-3 font-mono text-sm text-white outline-none transition-colors placeholder:text-slate-600 focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={() => addSmartUpstream("localDnsServers")}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-cyan-400/40 bg-cyan-400/5 text-cyan-200 transition-colors hover:border-cyan-300 hover:bg-cyan-400/10"
                      aria-label="添加本地上游"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="min-h-[142px] rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-2 text-xs font-medium text-slate-400">远端上游池</div>
                <div className="space-y-2">
                  {config.smart.remoteDnsServers.map((server, index) => (
                    <div key={`${server}-${index}`} className="flex items-center gap-2">
                      <input
                        aria-label={`远端上游 ${index + 1}`}
                        value={server}
                        onChange={(event) => updateSmartUpstream("remoteDnsServers", index, event.target.value)}
                        placeholder="8.8.8.8"
                        className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/40 px-3 font-mono text-sm text-cyan-100 outline-none transition-colors placeholder:text-slate-600 focus:border-cyan-400"
                      />
                      <button
                        type="button"
                        onClick={() => removeSmartUpstream("remoteDnsServers", index)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-400 transition-colors hover:border-rose-400/50 hover:text-rose-300"
                        aria-label={`删除远端上游 ${index + 1}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-2">
                    <input
                      aria-label="新增远端上游"
                      value={newRemoteUpstream}
                      onChange={(event) => setNewRemoteUpstream(event.target.value)}
                      onKeyDown={(event) => event.key === "Enter" && addSmartUpstream("remoteDnsServers")}
                      placeholder="添加远端 DNS..."
                      className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/30 px-3 font-mono text-sm text-white outline-none transition-colors placeholder:text-slate-600 focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={() => addSmartUpstream("remoteDnsServers")}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-cyan-400/40 bg-cyan-400/5 text-cyan-200 transition-colors hover:border-cyan-300 hover:bg-cyan-400/10"
                      aria-label="添加远端上游"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="min-h-[142px] rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-2 text-xs font-medium text-slate-400">默认上游池</div>
                <div className="space-y-2">
                  {config.proxy.defaultDnsServers.map((server, index) => (
                    <div key={`${server}-${index}`} className="flex items-center gap-2">
                      <input
                        aria-label={`默认上游 ${index + 1}`}
                        value={server}
                        onChange={(event) => updateProxyUpstream(index, event.target.value)}
                        placeholder="119.29.29.29"
                        className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/40 px-3 font-mono text-sm text-indigo-100 outline-none transition-colors placeholder:text-slate-600 focus:border-indigo-400"
                      />
                      <button
                        type="button"
                        onClick={() => removeProxyUpstream(index)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-400 transition-colors hover:border-rose-400/50 hover:text-rose-300"
                        aria-label={`删除默认上游 ${index + 1}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-2">
                    <input
                      aria-label="新增默认上游"
                      value={newProxyUpstream}
                      onChange={(event) => setNewProxyUpstream(event.target.value)}
                      onKeyDown={(event) => event.key === "Enter" && addProxyUpstream()}
                      placeholder="添加默认 DNS..."
                      className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/30 px-3 font-mono text-sm text-white outline-none transition-colors placeholder:text-slate-600 focus:border-indigo-400"
                    />
                    <button
                      type="button"
                      onClick={addProxyUpstream}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-indigo-400/40 bg-indigo-400/5 text-indigo-200 transition-colors hover:border-indigo-300 hover:bg-indigo-400/10"
                      aria-label="添加默认上游"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 模式面板 + AnimatePresence */}
      <AnimatePresence mode="wait">
        {config.mode === "smart" ? (
          <motion.div
            key="smart"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
          >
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
          </motion.div>
        ) : (
          <motion.div
            key="proxy"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
          >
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
          </motion.div>
        )}
      </AnimatePresence>

      {/* DNS 缓存管理 */}
      <DnsCachePanel />

      {/* DNS 解析测试 */}
      <DnsTestPanel config={config} />
    </div>
  );
}
