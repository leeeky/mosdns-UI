import { Plus, Trash2, MapPin } from "lucide-react";
import Button from "../../components/ui/Button";
import { cn } from "../../lib/utils";
import type { StaticHostRecord } from "./types";

type AccentColor = "cyan" | "indigo";

interface StaticHostsPanelProps {
  records: StaticHostRecord[];
  onChange: (records: StaticHostRecord[]) => void;
  color?: AccentColor;
}

const accentStyles: Record<AccentColor, {
  iconBg: string;
  iconText: string;
  focusBorder: string;
  hoverText: string;
  hoverBorder: string;
  hoverBg: string;
}> = {
  cyan: {
    iconBg: "bg-cyan-500/10",
    iconText: "text-cyan-400",
    focusBorder: "focus:border-cyan-500",
    hoverText: "hover:text-cyan-400",
    hoverBorder: "hover:border-cyan-500/50",
    hoverBg: "hover:bg-cyan-500/5",
  },
  indigo: {
    iconBg: "bg-indigo-500/10",
    iconText: "text-indigo-400",
    focusBorder: "focus:border-indigo-500",
    hoverText: "hover:text-indigo-400",
    hoverBorder: "hover:border-indigo-500/50",
    hoverBg: "hover:bg-indigo-500/5",
  },
};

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

export default function StaticHostsPanel({
  records,
  onChange,
  color = "cyan",
}: StaticHostsPanelProps) {
  const styles = accentStyles[color];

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
    <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className={cn("p-1.5 rounded-lg", styles.iconBg, styles.iconText)}>
            <MapPin className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-white">静态解析</h3>
        </div>
        <Button variant="secondary" size="sm" onClick={addRecord} className="write-action">
          <Plus className="w-3.5 h-3.5" />
          <span>添加</span>
        </Button>
      </div>

      <div className="space-y-3">
        {records.length === 0 && (
          <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-xs text-slate-500">
            暂无静态解析记录
          </div>
        )}

        {records.map((record) => (
          <div
            key={record.id}
            className="rounded-xl border border-white/10 bg-black/20 p-3"
          >
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  域名
                </label>
                <input
                  type="text"
                  value={record.domain}
                  onChange={(event) => updateRecord(record.id, { domain: event.target.value })}
                  placeholder="example.com"
                  className={cn(
                    "w-full bg-white/5 border border-white/10 rounded-xl py-2.5 px-3 text-sm text-white",
                    "placeholder:text-slate-600 focus:outline-none transition-all",
                    styles.focusBorder,
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  IPv4 地址
                </label>
                <textarea
                  value={record.ips.join("\n")}
                  onChange={(event) => updateRecord(record.id, { ips: parseIps(event.target.value) })}
                  placeholder={"192.168.1.10\n192.168.1.11"}
                  className={cn(
                    "w-full min-h-24 bg-white/5 border border-white/10 rounded-xl py-2.5 px-3 text-sm text-white font-mono",
                    "placeholder:text-slate-600 resize-y focus:outline-none transition-all",
                    styles.focusBorder,
                  )}
                />
              </div>

              <div className="flex lg:items-end">
                <button
                  type="button"
                  onClick={() => deleteRecord(record.id)}
                  className="write-action h-10 w-10 inline-flex items-center justify-center text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
                  aria-label={`删除静态解析 ${record.domain || record.id}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}

        {records.length > 0 && (
          <button
            onClick={addRecord}
            className={cn(
              "write-action w-full py-2.5 rounded-xl border-2 border-dashed border-white/15 text-slate-400 transition-all",
              "flex items-center justify-center gap-2",
              styles.hoverText,
              styles.hoverBorder,
              styles.hoverBg,
            )}
          >
            <Plus className="w-4 h-4" />
            <span className="font-bold text-sm">添加静态解析</span>
          </button>
        )}
      </div>
    </div>
  );
}
