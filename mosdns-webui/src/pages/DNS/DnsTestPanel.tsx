import { useEffect, useMemo, useState, startTransition } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Search, X, XCircle } from "lucide-react";
import { cn } from "../../lib/utils";
import { api } from "../../lib/api-client";
import { toast } from "../../stores/toast-store";
import Button from "../../components/ui/Button";
import FormInput from "../../components/ui/FormInput";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import type { DnsConfig, DnsTestResult } from "./types";

interface DnsTestPanelProps {
  config: DnsConfig;
}

interface ParsedAnswer {
  name: string;
  ttl: string;
  type: string;
  value: string;
  raw: string;
}

interface Interpretation {
  title: string;
  description: string;
  className: string;
}

function getDefaultServer(config: DnsConfig): string {
  return `${config.listenAddress}:${config.listenPort}`;
}

function getResultTitle(result: DnsTestResult): string {
  switch (result.outcome) {
    case "answered":
      return "解析成功";
    case "no_data":
      return "无对应记录";
    case "nxdomain":
      return "域名不存在";
    case "refused":
      return "上游拒绝查询";
    case "server_error":
      return "上游服务失败";
    case "transport_error":
      return "查询失败";
    default:
      return result.success ? "解析成功" : "解析未成功";
  }
}

function getTitleColor(result: DnsTestResult): string {
  if (result.success) return "text-[var(--status-running-text)]";
  if (result.outcome === "no_data" || result.outcome === "nxdomain") return "text-amber-600 dark:text-amber-400";
  return "text-[var(--danger-text)]";
}

function parseAnswer(answer: string): ParsedAnswer {
  const parts = answer.split(/\s+/).filter(Boolean);
  return {
    name: parts[0] ?? "",
    ttl: parts[1] ?? "",
    type: parts[3] ?? "",
    value: parts.slice(4).join(" ") || answer,
    raw: answer,
  };
}

function isIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
}

function isSpecialIpv4(value: string): boolean {
  const [a = 0, b = 0, c = 0] = value.split(".").map(Number);

  return a === 0
    || a === 10
    || a === 127
    || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2))
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113);
}

function interpretResult(result: DnsTestResult, values: string[]): Interpretation {
  if (result.outcome === "transport_error") {
    return {
      title: "查询失败",
      description: result.error || "DNS 查询未完成",
      className: "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]",
    };
  }

  if (result.outcome === "refused" || result.outcome === "server_error") {
    return {
      title: "上游未返回正常状态",
      description: result.error || `当前状态为 ${result.status}`,
      className: "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]",
    };
  }

  if (result.outcome === "nxdomain") {
    return {
      title: "域名不存在",
      description: result.error || "上游返回 NXDOMAIN",
      className: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    };
  }

  if (result.outcome === "no_data" || values.length === 0) {
    return {
      title: "没有可展示的解析值",
      description: result.error || "状态正常，但 Answer 区为空",
      className: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    };
  }

  const ipv4Values = values.filter(isIpv4);
  const specialValues = ipv4Values.filter(isSpecialIpv4);

  if (specialValues.length > 0) {
    return {
      title: "结果可疑",
      description: `返回了特殊或保留地址：${specialValues.join(", ")}`,
      className: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    };
  }

  if (ipv4Values.length > 0) {
    return {
      title: "返回公网地址",
      description: "未命中特殊保留网段；CDN 域名多 IP 正常，单个服务器结果不能证明全局正确",
      className: "border-[var(--status-running-border)] bg-[var(--status-running-bg)] text-[var(--status-running-text)]",
    };
  }

  return {
    title: "有解析结果",
    description: "返回了非 IPv4 记录；是否正确需要结合记录类型和目标服务判断",
    className: "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
  };
}

export default function DnsTestPanel({ config }: DnsTestPanelProps) {
  const defaultServer = useMemo(() => getDefaultServer(config), [config]);
  const [domain, setDomain] = useState("github.com");
  const [server, setServer] = useState(defaultServer);
  const [result, setResult] = useState<DnsTestResult | null>(null);
  const [isResultExpanded, setIsResultExpanded] = useState(true);
  const [isTesting, setIsTesting] = useState(false);
  const parsedAnswers = result?.answers.map(parseAnswer) ?? [];
  const resultValues = parsedAnswers.map((answer) => answer.value).filter(Boolean);
  const interpretation = result ? interpretResult(result, resultValues) : null;

  useEffect(() => {
    startTransition(() => {
      setServer((current) => current.trim() || defaultServer);
    });
  }, [defaultServer]);

  async function handleTest() {
    if (!domain.trim()) {
      toast.error("测试域名不能为空");
      return;
    }

    if (!server.trim()) {
      toast.error("解析服务器不能为空");
      return;
    }

    setIsTesting(true);
    try {
      const response = await api.post<DnsTestResult>("/dns/test", {
        domain: domain.trim(),
        server: server.trim(),
        recordType: "A",
      });
      setResult(response);
      setIsResultExpanded(true);

      if (response.success) {
        toast.success("DNS 解析测试完成");
      } else {
        toast.warning(response.error || getResultTitle(response));
      }
    } catch (error) {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "DNS 解析测试失败");
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">解析测试</h3>
        {result && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsResultExpanded((prev) => !prev)}
              className="ui-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              {isResultExpanded ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  收起结果
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  展开结果
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="ui-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
              aria-label="清空测试结果"
            >
              <X className="w-3.5 h-3.5" />
              清空
            </button>
          </div>
        )}
      </div>

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
          <FormInput
            label="测试域名"
            value={domain}
            onChange={setDomain}
            placeholder="github.com"
          />
          <FormInput
            label="解析服务器"
            value={server}
            onChange={setServer}
            placeholder="127.0.0.1:5353 或 8.8.8.8"
          />
          <Button
            variant="primary"
            icon={isTesting ? <LoadingSpinner size="sm" /> : <Search className="w-4 h-4" />}
            onClick={handleTest}
            disabled={isTesting}
            className="h-9"
          >
            {isTesting ? "测试中…" : "开始测试"}
          </Button>
        </div>

        {result && (
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {result.success ? (
                  <CheckCircle2 className="w-4 h-4 text-[var(--status-running-text)] shrink-0" />
                ) : result.outcome === "no_data" || result.outcome === "nxdomain" ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-[var(--danger-text)] shrink-0" />
                )}
                <span className={cn("text-sm font-semibold", getTitleColor(result))}>
                  {getResultTitle(result)}
                </span>
              </div>

              <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                耗时 {result.latencyMs}ms · {result.status}
              </div>
            </div>

            <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)] bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded px-3 py-1.5">
              解析链路：{result.domain} ({result.recordType}) → {result.transport.toUpperCase()} {result.server}:{result.port} → {result.status}
            </div>

            {isResultExpanded && (
              <div className="space-y-3">
                {result.error && (
                  <div className="rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
                    {result.error}
                  </div>
                )}

                {interpretation && (
                  <div className={cn("rounded-md border px-3 py-2", interpretation.className)}>
                    <div className="text-xs font-semibold">{interpretation.title}</div>
                    <div className="mt-0.5 text-xs opacity-90">{interpretation.description}</div>
                  </div>
                )}

                <div>
                  <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    解析结果
                  </div>
                  {resultValues.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {resultValues.map((value) => (
                        <code
                          key={value}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1 text-xs font-mono font-medium tabular-nums text-[var(--text-primary)] break-all"
                        >
                          {value}
                        </code>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text-muted)]">
                      没有返回 {result.recordType} 记录
                    </div>
                  )}
                </div>

                {parsedAnswers.length > 0 && (
                  <div className="overflow-auto border border-[var(--border-subtle)] rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[var(--bg-elevated)]/60 border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                          <th className="py-1.5 px-2.5 font-medium">域名</th>
                          <th className="py-1.5 px-2.5 font-medium w-14">TTL</th>
                          <th className="py-1.5 px-2.5 font-medium w-14">类型</th>
                          <th className="py-1.5 px-2.5 font-medium">记录值</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {parsedAnswers.map((answer) => (
                          <tr key={answer.raw}>
                            <td className="py-1.5 px-2.5 font-mono text-[var(--text-primary)] truncate max-w-[140px]">
                              {answer.name}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono tabular-nums text-[var(--text-muted)]">
                              {answer.ttl ? `${answer.ttl}s` : "-"}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono text-[var(--text-secondary)]">
                              {answer.type || result.recordType}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono break-all text-[var(--text-primary)]">
                              {answer.value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {result.raw && (
                  <details>
                    <summary className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                      查看原始响应
                    </summary>
                    <pre className="mt-1.5 max-h-40 overflow-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5 text-xs font-mono text-[var(--text-secondary)]">
                      {result.raw}
                    </pre>
                  </details>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
