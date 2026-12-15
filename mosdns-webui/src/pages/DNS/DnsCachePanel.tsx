import { useEffect, useState, startTransition } from "react";
import { Trash2, RefreshCw } from "lucide-react";
import { api } from "../../lib/api-client";
import { toast } from "../../stores/toast-store";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import Button from "../../components/ui/Button";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import type { CacheEntry } from "./types";

export default function DnsCachePanel() {
  const [cache, setCache] = useState<CacheEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const fetchCache = async (manual = false) => {
    if (manual) setIsRefreshing(true);
    try {
      const res = await api.get<CacheEntry[]>("/dns/cache");
      setCache(Array.isArray(res) ? res : []);
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "获取 DNS 缓存失败");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    startTransition(() => { void fetchCache(false); });
  }, []);

  const handleClear = async () => {
    setIsClearing(true);
    try {
      const res = await api.post<{ message?: string }>("/dns/cache/clear");
      setCache([]);
      toast.success(res?.message || "DNS 缓存已清除");
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "清除 DNS 缓存失败");
    } finally {
      setIsClearing(false);
      setShowClearConfirm(false);
    }
  };

  const formatTtl = (ttl: number) => {
    if (ttl < 60) return `${ttl}s`;
    if (ttl < 3600) return `${Math.floor(ttl / 60)}m`;
    return `${Math.floor(ttl / 3600)}h`;
  };

  if (isLoading) {
    return (
      <div className="p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
        <LoadingSpinner size="sm" className="py-6" />
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-baseline gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">DNS 缓存</h3>
          <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
            · {cache.length} 条
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => void fetchCache(true)}
            disabled={isRefreshing}
          >
            {isRefreshing ? "刷新中…" : "刷新"}
          </Button>
          <Button
            variant="danger"
            size="sm"
            icon={<Trash2 className="w-3.5 h-3.5" />}
            onClick={() => setShowClearConfirm(true)}
            disabled={isClearing}
            className="write-action"
          >
            {isClearing ? "清除中…" : "清除缓存"}
          </Button>
        </div>
      </div>

      {cache.length === 0 ? (
        <div className="py-8 px-4 text-center text-xs text-[var(--text-muted)]">
          当前 DNS 缓存为空
        </div>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-xs text-[var(--text-secondary)]">
                <th className="py-2 pl-4 pr-2 font-medium">域名</th>
                <th className="py-2 px-2 font-medium w-16">类型</th>
                <th className="py-2 px-2 font-medium">解析结果</th>
                <th className="py-2 pl-2 pr-4 font-medium text-right w-16">TTL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
              {cache.map((entry, idx) => (
                <tr
                  key={`${entry.domain}-${entry.type}-${entry.value}-${idx}`}
                  className="hover:bg-[var(--bg-elevated)]/60 transition-colors"
                >
                  <td className="py-2 pl-4 pr-2 font-mono text-[var(--text-primary)] truncate max-w-[160px]">
                    {entry.domain}
                  </td>
                  <td className="py-2 px-2 font-mono text-[var(--text-secondary)]">
                    {entry.type}
                  </td>
                  <td className="py-2 px-2 font-mono text-[var(--text-primary)] break-all">
                    {entry.value}
                  </td>
                  <td className="py-2 pl-2 pr-4 font-mono tabular-nums text-right text-[var(--text-muted)]">
                    {formatTtl(entry.ttl)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={showClearConfirm}
        onConfirm={handleClear}
        onCancel={() => setShowClearConfirm(false)}
        title="清除 DNS 缓存"
        message="确定要清除所有 DNS 缓存记录吗？此操作不可撤销。"
        confirmLabel="确认清除"
        variant="danger"
      />
    </div>
  );
}
