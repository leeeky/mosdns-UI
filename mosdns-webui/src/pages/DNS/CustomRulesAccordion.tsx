import { useState } from "react";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";
import Button from "../../components/ui/Button";
import FormInput from "../../components/ui/FormInput";
import type { DiyRule } from "./types";

interface CustomRulesAccordionProps {
  rules: DiyRule[];
  onChange: (rules: DiyRule[]) => void;
  createRule: (existing: DiyRule[]) => DiyRule;
  upstreamLabelPrefix?: string;
  domainPlaceholder?: string;
  showFilePath?: boolean;
}

function countDomains(domainList: string): number {
  return domainList
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#")).length;
}

function formatUpstreamsSummary(dnsUpstream: string[]): string {
  const valid = dnsUpstream.map((s) => s.trim()).filter(Boolean);
  return valid.length > 0 ? valid.join(", ") : "未配置上游";
}

export default function CustomRulesAccordion({
  rules,
  onChange,
  createRule,
  upstreamLabelPrefix = "上游",
  domainPlaceholder = "example.com\nsub.example.com",
  showFilePath = false,
}: CustomRulesAccordionProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAdd = () => {
    const newRule = createRule(rules);
    onChange([...rules, newRule]);
    setExpandedIds((prev) => new Set(prev).add(newRule.id));
  };

  const handleUpdate = (id: string, patch: Partial<DiyRule>) => {
    onChange(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleDelete = (id: string) => {
    onChange(rules.filter((r) => r.id !== id));
    setExpandedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  return (
    <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-baseline gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">自定义规则</h3>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            · {rules.length} 条
          </span>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon={<Plus className="w-3.5 h-3.5" />}
          onClick={handleAdd}
          className="write-action"
        >
          添加规则
        </Button>
      </div>

      {rules.length === 0 ? (
        <div className="py-5 px-4 text-center text-xs text-[var(--text-muted)]">
          暂无自定义分流规则，点击右上角“添加规则”新增
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {rules.map((rule) => {
            const isExpanded = expandedIds.has(rule.id);
            const isEnabled = rule.enabled !== false;
            const domainCount = countDomains(rule.domainList);
            const upstreamSummary = formatUpstreamsSummary(rule.dnsUpstream);

            return (
              <div key={rule.id}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() => toggleExpand(rule.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleExpand(rule.id);
                    }
                  }}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--bg-elevated)]/70 transition-colors duration-150"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    )}
                    <span
                      className={cn(
                        "text-sm font-medium truncate",
                        isEnabled
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] line-through",
                      )}
                    >
                      {rule.name || rule.id}
                    </span>
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                      {domainCount} 个域名
                    </span>
                    <span className="hidden sm:inline text-xs font-mono tabular-nums text-[var(--text-secondary)] truncate">
                      {upstreamSummary}
                    </span>
                  </div>

                  <div
                    className="flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      aria-label={`启用规则 ${rule.name || rule.id}`}
                      onClick={() => handleUpdate(rule.id, { enabled: !isEnabled })}
                      className={cn(
                        "write-action ui-focus-ring relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
                        isEnabled
                          ? "bg-[#3b82f6] border-[#3b82f6]"
                          : "bg-[var(--bg-input)] border-[var(--border-subtle)]",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-block h-3.5 w-3.5 rounded-full bg-[#f8fafc] transition-transform duration-150",
                          isEnabled ? "translate-x-[17px]" : "translate-x-[2px]",
                        )}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpand(rule.id)}
                      className="ui-focus-ring px-2 py-1 rounded text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap"
                    >
                      {isExpanded ? "收起" : "编辑"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(rule.id)}
                      className="write-action ui-focus-ring h-7 w-7 inline-flex items-center justify-center rounded border border-transparent text-[var(--text-muted)] hover:bg-[var(--danger-hover-bg)] hover:text-[var(--danger-hover-text)] hover:border-[var(--danger-border)] transition-colors"
                      aria-label={`删除规则 ${rule.name || rule.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-3 bg-[var(--bg-elevated)]/40 border-t border-[var(--border-subtle)] space-y-3">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-[var(--text-secondary)]">
                          域名列表（每行一个）
                        </label>
                        <textarea
                          value={rule.domainList}
                          onChange={(e) => handleUpdate(rule.id, { domainList: e.target.value })}
                          placeholder={domainPlaceholder}
                          className="ui-focus-ring w-full h-36 bg-[var(--bg-input)] border border-[var(--border-input)] hover:border-[var(--border-hover)] rounded-md p-2.5 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-y transition-colors"
                        />
                        {showFilePath && (
                          <p className="text-[11px] text-[var(--text-muted)] font-mono">
                            /etc/mosdns/rules/{rule.id}.txt
                          </p>
                        )}
                      </div>

                      <div className="space-y-3">
                        <FormInput
                          label="规则名称"
                          value={rule.name}
                          onChange={(value) => handleUpdate(rule.id, { name: value })}
                          placeholder="规则名称"
                        />
                        <FormInput
                          label={`主${upstreamLabelPrefix} DNS`}
                          value={rule.dnsUpstream[0] ?? ""}
                          onChange={(value) => {
                            const next = [...rule.dnsUpstream];
                            next[0] = value;
                            handleUpdate(rule.id, { dnsUpstream: next });
                          }}
                          placeholder="223.5.5.5 或 tls://8.8.8.8"
                        />
                        <FormInput
                          label={`备用${upstreamLabelPrefix} DNS（可选）`}
                          value={rule.dnsUpstream[1] ?? ""}
                          onChange={(value) => {
                            const next = [...rule.dnsUpstream];
                            next[1] = value;
                            handleUpdate(rule.id, { dnsUpstream: next });
                          }}
                          placeholder="119.29.29.29"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
