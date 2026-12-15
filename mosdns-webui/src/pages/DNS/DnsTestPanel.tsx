import { useEffect, useMemo, useState, startTransition } from "react";
import { AlertTriangle, CheckCircle2, Search, Server, Timer, XCircle } from "lucide-react";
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

function getStatusColor(result: DnsTestResult): string {
  if (result.success) return "text-emerald-400 bg-emerald-500/10 border-emerald-500/20";
  if (result.outcome === "no_data" || result.outcome === "nxdomain") {
    return "text-amber-400 bg-amber-500/10 border-amber-500/20";
  }
  return "text-red-400 bg-red-500/10 border-red-500/20";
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
  if (result.success) return "text-emerald-300";
  if (result.outcome === "no_data" || result.outcome === "nxdomain") return "text-amber-300";
  return "text-red-300";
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
      className: "border-red-500/20 bg-red-500/10 text-red-200",
    };
  }

  if (result.outcome === "refused" || result.outcome === "server_error") {
    return {
      title: "上游未返回正常状态",
      description: result.error || `当前状态为 ${result.status}`,
      className: "border-red-500/20 bg-red-500/10 text-red-200",
    };
  }

  if (result.outcome === "nxdomain") {
    return {
      title: "域名不存在",
      description: result.error || "上游返回 NXDOMAIN",
      className: "border-amber-500/20 bg-amber-500/10 text-amber-200",
    };
  }

  if (result.outcome === "no_data" || values.length === 0) {
    return {
      title: "没有可展示的解析值",
      description: result.error || "状态正常，但 Answer 区为空",
      className: "border-amber-500/20 bg-amber-500/10 text-amber-200",
    };
  }

  const ipv4Values = values.filter(isIpv4);
  const specialValues = ipv4Values.filter(isSpecialIpv4);

  if (specialValues.length > 0) {
    return {
      title: "结果可疑",
      description: `返回了特殊或保留地址：${specialValues.join(", ")}`,
      className: "border-amber-500/20 bg-amber-500/10 text-amber-200",
    };
  }

  if (ipv4Values.length > 0) {
    return {
      title: "返回公网地址",
      description: "未命中特殊保留网段；CDN 域名多 IP 正常，单个服务器结果不能证明全局正确",
      className: "border-emerald-500/20 bg-emerald-500/10 text-emerald-200",
    };
  }

  return {
    title: "有解析结果",
    description: "返回了非 IPv4 记录；是否正确需要结合记录类型和目标服务判断",
    className: "border-cyan-500/20 bg-cyan-500/10 text-cyan-200",
  };
}

export default function DnsTestPanel({ config }: DnsTestPanelProps) {
  const defaultServer = useMemo(() => getDefaultServer(config), [config]);
  const [domain, setDomain] = useState("github.com");
  const [server, setServer] = useState(defaultServer);
  const [result, setResult] = useState<DnsTestResult | null>(null);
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
    <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
            <Search className="w-4 h-4" />
          </div>
          <h3 className="font-semibold text-white">解析测试</h3>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon={isTesting ? <LoadingSpinner size="sm" /> : <Search className="w-3.5 h-3.5" />}
          onClick={handleTest}
          disabled={isTesting}
        >
          {isTesting ? "测试中…" : "测试"}
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
        <FormInput
          label="测试域名"
          value={domain}
          onChange={setDomain}
          placeholder="github.com"
          color="emerald"
        />
        <FormInput
            label="解析服务器"
            value={server}
            onChange={setServer}
            placeholder="8.8.8.8、tcp://8.8.8.8 或 192.168.1.1:53"
            color="emerald"
          />
        <Button
          variant="primary"
          icon={isTesting ? <LoadingSpinner size="sm" /> : <Search className="w-4 h-4" />}
          onClick={handleTest}
          disabled={isTesting}
          className="h-[46px] justify-center"
        >
          {isTesting ? "测试中…" : "开始测试"}
        </Button>
      </div>

      {result && (
        <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between mb-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-2">
                {result.success ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                ) : result.outcome === "no_data" || result.outcome === "nxdomain" ? (
                  <AlertTriangle className="w-5 h-5 text-amber-400" />
                ) : (
                  <XCircle className="w-5 h-5 text-red-400" />
                )}
                <span className={cn("text-base font-bold", getTitleColor(result))}>
                  {getResultTitle(result)}
                </span>
              </div>
              <div className="text-xs text-slate-500">
                {result.domain} / {result.recordType}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold",
                  getStatusColor(result),
                )}
              >
                {result.status}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300">
                <Timer className="w-3.5 h-3.5 text-slate-500" />
                {result.latencyMs}ms
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300">
                <Server className="w-3.5 h-3.5 text-slate-500" />
                {result.transport.toUpperCase()} {result.server}:{result.port}
              </span>
            </div>
          </div>

          {result.error && (
            <div className="mb-3 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {result.error}
            </div>
          )}

          {interpretation && (
            <div className={cn("mb-3 rounded-xl border px-3 py-3", interpretation.className)}>
              <div className="text-sm font-bold">{interpretation.title}</div>
              <div className="mt-1 text-xs leading-relaxed opacity-80">
                {interpretation.description}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">
              解析结果
            </div>
            {resultValues.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {resultValues.map((value) => (
                  <code
                    key={value}
                    className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-sm font-bold text-emerald-200 break-all"
                  >
                    {value}
                  </code>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-3 text-sm text-slate-500">
                没有返回 {result.recordType} 记录
              </div>
            )}
          </div>

          {parsedAnswers.length > 0 && (
            <div className="mt-3 space-y-2">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                详细记录
              </div>
              {parsedAnswers.map((answer) => (
                <div
                  key={answer.raw}
                  className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_auto_minmax(0,1.2fr)] gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300"
                >
                  <span className="font-mono truncate">{answer.name}</span>
                  <span className="text-slate-500">{answer.ttl ? `${answer.ttl}s` : "-"}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-bold text-slate-200">
                    {answer.type || result.recordType}
                  </span>
                  <span className="font-mono break-all text-slate-100">{answer.value}</span>
                </div>
              ))}
            </div>
          )}

          {result.raw && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-bold text-slate-500 hover:text-slate-300">
                原始输出
              </summary>
              <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-black/40 p-3 text-xs text-slate-400">
                {result.raw}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
