import { Plus, Trash2, RefreshCw, Clock, Edit, Globe } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "../../lib/utils";
import FormInput from "../../components/ui/FormInput";
import Button from "../../components/ui/Button";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import StaticHostsPanel from "./StaticHostsPanel";
import type { SmartDnsConfig, DiyRule, StaticHostRecord } from "./types";

interface SmartDnsPanelProps {
  config: SmartDnsConfig;
  staticHosts: StaticHostRecord[];
  onUpdate: (updates: Partial<SmartDnsConfig>) => void;
  onUpdateStaticHosts: (records: StaticHostRecord[]) => void;
  onSyncAssets: () => void;
  isSyncing: boolean;
  onToggleSync?: (enabled: boolean) => void | Promise<void>;
  isCronUpdating?: boolean;
}

// ---------- helpers ----------

function generateRuleId(): string {
  return `rule_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyRule(): DiyRule {
  return {
    id: generateRuleId(),
    name: "新规则",
    domainList: "",
    dnsUpstream: ["", ""],
  };
}

// ---------- AnimatedCard wrapper ----------

function AnimatedCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className={cn(
        "p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md",
        className,
      )}
    >
      {children}
    </motion.div>
  );
}

// ---------- component ----------

export default function SmartDnsPanel({
  config,
  staticHosts,
  onUpdate,
  onUpdateStaticHosts,
  onSyncAssets,
  isSyncing,
  onToggleSync,
  isCronUpdating = false,
}: SmartDnsPanelProps) {
  // ----- rule helpers -----

  function addRule() {
    onUpdate({ rules: [...config.rules, createEmptyRule()] });
  }

  function updateRule(id: string, patch: Partial<DiyRule>) {
    onUpdate({
      rules: config.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  }

  function deleteRule(id: string) {
    onUpdate({ rules: config.rules.filter((r) => r.id !== id) });
  }

  // ----- sync helpers -----

  async function toggleSync(enabled: boolean) {
    if (onToggleSync) {
      await onToggleSync(enabled);
      return;
    }
    onUpdate({ syncEnabled: enabled });
  }

  function updateCron(value: string) {
    onUpdate({ syncCron: value });
  }

  return (
    <div className="space-y-6">
      {/* ================================================================
          1. 自定义规则卡片
         ================================================================ */}
      <AnimatePresence>
        {config.rules.map((rule) => (
          <motion.div
            key={rule.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
          >
            <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
              {/* 规则头部 */}
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3 flex-1">
                  <div className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-400">
                    <Edit className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    value={rule.name}
                    onChange={(e) => updateRule(rule.id, { name: e.target.value })}
                    className="text-base font-bold text-white bg-transparent border-none focus:outline-none flex-1"
                    placeholder="规则名称"
                  />
                </div>
                <button
                  onClick={() => deleteRule(rule.id)}
                  className="write-action p-2 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
                  aria-label={`删除规则 ${rule.name || rule.id}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* 规则内容 – 域名列表 & 上游 DNS */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* 域名列表 */}
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                    域名列表
                  </label>
                  <textarea
                    value={rule.domainList}
                    onChange={(e) => updateRule(rule.id, { domainList: e.target.value })}
                    placeholder={"每行一个域名"}
                    className="w-full h-44 bg-black/40 border border-white/10 rounded-xl p-3 text-xs font-mono text-slate-300 resize-none focus:outline-none focus:border-cyan-500 transition-all"
                  />
                </div>

                {/* DNS 上游 */}
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                    <Globe className="w-3 h-3" />
                    上游 DNS
                  </label>
                  <div className="space-y-2">
                    <FormInput
                      label=""
                      value={rule.dnsUpstream[0] ?? ""}
                      onChange={(value) => {
                        const next = [...rule.dnsUpstream];
                        next[0] = value;
                        updateRule(rule.id, { dnsUpstream: next });
                      }}
                      placeholder="223.5.5.5 或 tls://8.8.8.8"
                      color="cyan"
                    />
                    <FormInput
                      label=""
                      value={rule.dnsUpstream[1] ?? ""}
                      onChange={(value) => {
                        const next = [...rule.dnsUpstream];
                        next[1] = value;
                        updateRule(rule.id, { dnsUpstream: next });
                      }}
                      placeholder="备用 DNS 服务器 (可选)"
                      color="cyan"
                    />
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* 添加自定义规则按钮 */}
      <button
        onClick={addRule}
        className="write-action w-full py-3 rounded-2xl border-2 border-dashed border-white/15 text-slate-400 hover:text-cyan-400 hover:border-cyan-500/50 hover:bg-cyan-500/5 transition-all flex items-center justify-center gap-2"
      >
        <Plus className="w-4 h-4" />
        <span className="font-bold text-sm">添加自定义规则</span>
      </button>

      <StaticHostsPanel
        records={staticHosts}
        onChange={onUpdateStaticHosts}
        color="cyan"
      />

      {/* ================================================================
          2. 规则资产维护
         ================================================================ */}
      <AnimatedCard>
        <div className="flex items-center gap-2.5 mb-4">
          <div className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-400">
            <Clock className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-white">规则资产维护</h3>
        </div>

        {/* 上次同步 */}
        {config.lastSyncTime && (
          <div className="mb-4 px-3 py-2 rounded-xl bg-black/20 border border-white/5">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
              上次同步:{" "}
            </span>
            <span className="text-xs text-slate-300">{config.lastSyncTime}</span>
          </div>
        )}

        {/* 操作行 */}
        <div className="flex items-center gap-4 flex-wrap">
          <Button
            variant="secondary"
            size="sm"
            onClick={onSyncAssets}
            disabled={isSyncing}
            icon={isSyncing ? <LoadingSpinner size="sm" /> : <RefreshCw className="w-3.5 h-3.5" />}
            className="write-action"
          >
            {isSyncing ? "同步中…" : "手动同步"}
          </Button>

          {/* 定时更新开关 */}
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <span className="text-xs text-slate-400">定时更新</span>
            <button
              type="button"
              role="switch"
              aria-checked={config.syncEnabled}
              disabled={isCronUpdating}
              onClick={() => void toggleSync(!config.syncEnabled)}
              className={cn(
                "write-action relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                config.syncEnabled ? "bg-cyan-500" : "bg-white/10",
                isCronUpdating && "cursor-not-allowed opacity-60",
              )}
            >
              <span
                className={cn(
                  "inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform",
                  config.syncEnabled ? "translate-x-[18px]" : "translate-x-[3px]",
                )}
              />
            </button>
          </label>
        </div>

        {/* Cron 表达式 – 仅开启时显示 */}
        <AnimatePresence>
          {config.syncEnabled && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="mt-4"
            >
              <FormInput
                label="Cron 表达式"
                value={config.syncCron}
                onChange={updateCron}
                placeholder="0 4 * * *"
                color="cyan"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </AnimatedCard>

    </div>
  );
}
