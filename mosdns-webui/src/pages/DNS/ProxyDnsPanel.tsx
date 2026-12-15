import CustomRulesAccordion from "./CustomRulesAccordion";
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
  const createProxyRule = (existing: DiyRule[]): DiyRule => ({
    id: createUniqueRuleId(existing),
    name: `自定义域名 ${existing.length + 1}`,
    enabled: true,
    domainList: "",
    dnsUpstream: ["", ""],
  });

  return (
    <div className="space-y-4">
      <CustomRulesAccordion
        rules={config.rules}
        onChange={(rules) => onUpdate({ rules })}
        createRule={createProxyRule}
        upstreamLabelPrefix="转发上游"
        domainPlaceholder={"baidu.com\nqq.com"}
        showFilePath
      />

      <StaticHostsPanel
        records={staticHosts}
        onChange={onUpdateStaticHosts}
      />
    </div>
  );
}
