import { RefreshCw } from "lucide-react";
import { cn } from "../../lib/utils";
import Button from "../../components/ui/Button";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import CustomRulesAccordion from "./CustomRulesAccordion";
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

function generateRuleId(): string {
  return `rule_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyRule(): DiyRule {
  return {
    id: generateRuleId(),
    name: "新规则",
    enabled: true,
    domainList: "",
    dnsUpstream: ["", ""],
  };
}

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
  async function toggleSync(enabled: boolean) {
    if (onToggleSync) {
      await onToggleSync(enabled);
      return;
    }
    onUpdate({ syncEnabled: enabled });
  }

  return (
    <div className="space-y-4">
      <CustomRulesAccordion
        rules={config.rules}
        onChange={(rules) => onUpdate({ rules })}
        createRule={createEmptyRule}
        upstreamLabelPrefix="上游"
      />

      <StaticHostsPanel
        records={staticHosts}
        onChange={onUpdateStaticHosts}
      />

      {/* 规则资产维护：一行紧凑状态条 */}
      <div className="px-4 py-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] whitespace-nowrap">
            规则资产维护
          </h3>
          <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums truncate">
            · {config.lastSyncTime ? `上次同步 ${config.lastSyncTime}` : "尚未记录同步时间"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <span className="text-xs text-[var(--text-secondary)] whitespace-nowrap">
              定时更新
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={config.syncEnabled}
              disabled={isCronUpdating}
              onClick={() => void toggleSync(!config.syncEnabled)}
              className={cn(
                "write-action ui-focus-ring relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
                config.syncEnabled
                  ? "bg-[#3b82f6] border-[#3b82f6]"
                  : "bg-[var(--bg-input)] border-[var(--border-subtle)]",
                isCronUpdating && "cursor-not-allowed opacity-60",
              )}
            >
              <span
                className={cn(
                  "inline-block h-3.5 w-3.5 rounded-full bg-[#f8fafc] transition-transform duration-150",
                  config.syncEnabled ? "translate-x-[17px]" : "translate-x-[2px]",
                )}
              />
            </button>
          </label>

          {config.syncEnabled && (
            <input
              type="text"
              aria-label="Cron 表达式"
              value={config.syncCron}
              onChange={(e) => onUpdate({ syncCron: e.target.value })}
              placeholder="0 4 * * *"
              className="ui-focus-ring w-28 h-8 bg-[var(--bg-input)] border border-[var(--border-input)] hover:border-[var(--border-hover)] rounded px-2.5 text-xs font-mono tabular-nums text-[var(--text-primary)] transition-colors"
            />
          )}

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
        </div>
      </div>
    </div>
  );
}
