import { Plus, Trash2, Database, Edit, Globe } from "lucide-react";
import FormInput from "../../components/ui/FormInput";
import StaticHostsPanel from "./StaticHostsPanel";
import type { ProxyDnsConfig, DiyRule, StaticHostRecord } from "./types";

interface ProxyDnsPanelProps {
  config: ProxyDnsConfig;
  staticHosts: StaticHostRecord[];
  onUpdate: (updates: Partial<ProxyDnsConfig>) => void;
  onUpdateStaticHosts: (records: StaticHostRecord[]) => void;
}

function createUniqueRuleId(rules: DiyRule[]): string {
  const used = new Set(rules.map((rule) => rule.id));

  for (let attempt = 0; ; attempt += 1) {
    const randomPart = Math.random().toString(36).slice(2, 8);
    const suffix = attempt === 0 ? "" : `-${attempt}`;
    const id = `diy-${Date.now().toString(36)}-${randomPart}${suffix}`;
    if (!used.has(id)) return id;
  }
}

export default function ProxyDnsPanel({
  config,
  staticHosts,
  onUpdate,
  onUpdateStaticHosts,
}: ProxyDnsPanelProps) {
  // ---- 自定义规则 ----
  const handleAddRule = () => {
    const newId = createUniqueRuleId(config.rules);
    const newRule: DiyRule = {
      id: newId,
      name: `自定义域名${config.rules.length + 1}`,
      domainList: "",
      dnsUpstream: ["", ""],
    };
    onUpdate({ rules: [...config.rules, newRule] });
  };

  const handleUpdateRule = (id: string, updates: Partial<DiyRule>) => {
    const next = config.rules.map((r) =>
      r.id === id ? { ...r, ...updates } : r,
    );
    onUpdate({ rules: next });
  };

  const handleDeleteRule = (id: string) => {
    onUpdate({ rules: config.rules.filter((r) => r.id !== id) });
  };

  return (
    <div className="space-y-4">
      {/* 自定义规则卡片 */}
      {config.rules.map((rule) => (
        <div
          key={rule.id}
          className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400">
                <Database className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={rule.name}
                onChange={(e) =>
                  handleUpdateRule(rule.id, { name: e.target.value })
                }
                className="text-base font-bold text-white bg-transparent border-none focus:outline-none"
              />
            </div>
            <button
              onClick={() => handleDeleteRule(rule.id)}
              className="write-action p-2 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
              aria-label={`删除规则 ${rule.name || rule.id}`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                <Edit className="w-3 h-3" />
                域名列表
              </label>
              <textarea
                value={rule.domainList}
                onChange={(e) =>
                  handleUpdateRule(rule.id, { domainList: e.target.value })
                }
                placeholder={"每行一个域名，例如：\nbaidu.com\nqq.com"}
                className="w-full h-48 bg-black/40 border border-white/10 rounded-xl p-3 text-xs font-mono text-slate-300 resize-none focus:outline-none focus:border-indigo-500 transition-all"
              />
              <p className="text-[10px] text-slate-600">
                文件:{" "}
                <code className="text-indigo-500">
                  /etc/mosdns/{rule.id}.txt
                </code>
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                <Globe className="w-3 h-3" />
                DNS 转发器 (最多两个)
              </label>
              <div className="space-y-2">
                <FormInput
                  label=""
                  value={rule.dnsUpstream[0] ?? ""}
                  onChange={(value) => {
                    const next = [...rule.dnsUpstream];
                    next[0] = value;
                    handleUpdateRule(rule.id, { dnsUpstream: next });
                  }}
                  placeholder="223.5.5.5 或 tls://8.8.8.8"
                  color="indigo"
                />
                <FormInput
                  label=""
                  value={rule.dnsUpstream[1] ?? ""}
                  onChange={(value) => {
                    const next = [...rule.dnsUpstream];
                    next[1] = value;
                    handleUpdateRule(rule.id, { dnsUpstream: next });
                  }}
                  placeholder="备用 DNS 服务器 (可选)"
                  color="indigo"
                />
              </div>
            </div>
          </div>
        </div>
      ))}

      <button
        onClick={handleAddRule}
        className="write-action w-full py-3 rounded-2xl border-2 border-dashed border-white/15 text-slate-400 hover:text-indigo-400 hover:border-indigo-500/50 hover:bg-indigo-500/5 transition-all flex items-center justify-center gap-2"
      >
        <Plus className="w-4 h-4" />
        <span className="font-bold text-sm">添加自定义规则</span>
      </button>

      <StaticHostsPanel
        records={staticHosts}
        onChange={onUpdateStaticHosts}
        color="indigo"
      />
    </div>
  );
}
