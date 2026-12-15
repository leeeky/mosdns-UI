import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Button from "../../components/ui/Button";
import type { StaticHostRecord } from "./types";

type AccentColor = "cyan" | "indigo";

interface StaticHostsPanelProps {
  records: StaticHostRecord[];
  onChange: (records: StaticHostRecord[]) => void;
  color?: AccentColor;
}

function generateStaticHostId(): string {
  return `host_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyRecord(): StaticHostRecord {
  return {
    id: generateStaticHostId(),
    domain: "",
    ips: [],
  };
}

function parseIps(value: string): string[] {
  return value
    .split(/[,\s]+/)
    .map((ip) => ip.trim())
    .filter(Boolean);
}

function IpInputCell({
  ips,
  onChange,
}: {
  ips: string[];
  onChange: (ips: string[]) => void;
}) {
  const joined = ips.join(", ");
  const [draft, setDraft] = useState(joined);

  useEffect(() => {
    if (parseIps(draft).join(",") !== ips.join(",")) {
      setDraft(joined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);

  return (
    <input
      type="text"
      value={draft}
      onChange={(event) => {
        const nextDraft = event.target.value;
        setDraft(nextDraft);
        onChange(parseIps(nextDraft));
      }}
      onBlur={() => setDraft(ips.join(", "))}
      placeholder="192.168.1.10, 192.168.1.11"
      className="ui-focus-ring w-full h-8 bg-[var(--bg-input)] border border-[var(--border-input)] hover:border-[var(--border-hover)] rounded px-2.5 text-xs font-mono tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors"
    />
  );
}

export default function StaticHostsPanel({
  records,
  onChange,
}: StaticHostsPanelProps) {
  function addRecord() {
    onChange([...records, createEmptyRecord()]);
  }

  function updateRecord(id: string, patch: Partial<StaticHostRecord>) {
    onChange(records.map((record) => (record.id === id ? { ...record, ...patch } : record)));
  }

  function deleteRecord(id: string) {
    onChange(records.filter((record) => record.id !== id));
  }

  return (
    <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-baseline gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">静态解析</h3>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            · {records.length} 条
          </span>
        </div>
        <Button variant="secondary" size="sm" onClick={addRecord} className="write-action">
          <Plus className="w-3.5 h-3.5" />
          <span>添加记录</span>
        </Button>
      </div>

      {records.length === 0 ? (
        <div className="py-4 px-4 text-center text-xs text-[var(--text-muted)]">
          暂无静态解析记录
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-xs text-[var(--text-secondary)]">
                <th className="py-2 pl-4 pr-2 font-medium w-[40%]">域名</th>
                <th className="py-2 px-2 font-medium">IPv4 地址（逗号或空格分隔）</th>
                <th className="py-2 pl-2 pr-4 font-medium text-right w-14">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {records.map((record) => (
                <tr key={record.id} className="hover:bg-[var(--bg-elevated)]/50 transition-colors">
                  <td className="py-2 pl-4 pr-2">
                    <input
                      type="text"
                      value={record.domain}
                      onChange={(event) => updateRecord(record.id, { domain: event.target.value })}
                      placeholder="nas.home"
                      aria-label="静态解析域名"
                      className="ui-focus-ring w-full h-8 bg-[var(--bg-input)] border border-[var(--border-input)] hover:border-[var(--border-hover)] rounded px-2.5 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors"
                    />
                  </td>
                  <td className="py-2 px-2">
                    <IpInputCell
                      ips={record.ips}
                      onChange={(ips) => updateRecord(record.id, { ips })}
                    />
                  </td>
                  <td className="py-2 pl-2 pr-4 text-right">
                    <button
                      type="button"
                      onClick={() => deleteRecord(record.id)}
                      className="write-action ui-focus-ring h-8 w-8 inline-flex items-center justify-center rounded border border-transparent text-[var(--text-muted)] hover:bg-[var(--danger-hover-bg)] hover:text-[var(--danger-hover-text)] hover:border-[var(--danger-border)] transition-colors"
                      aria-label={`删除静态解析 ${record.domain || record.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
