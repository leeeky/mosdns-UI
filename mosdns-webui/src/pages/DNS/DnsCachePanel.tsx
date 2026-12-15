import { useEffect, useState, startTransition } from "react";
import { Database, Trash2, Clock, Globe, Shield } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "../../lib/utils";
import { api } from "../../lib/api-client";
import { toast } from "../../stores/toast-store";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import Button from "../../components/ui/Button";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import type { CacheEntry } from "./types";

export default function DnsCachePanel() {
  const [cache, setCache] = useState<CacheEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isClearing, setIsClearing] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const fetchCache = async () => {
    try {
      const res = await api.get<CacheEntry[]>("/dns/cache");
      setCache(Array.isArray(res) ? res : []);
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "获取 DNS 缓存失败");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    startTransition(() => { fetchCache(); });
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
      <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
        <LoadingSpinner size="sm" className="py-4" />
      </div>
    );
  }

  return (
    <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400">
            <Database className="w-4 h-4" />
          </div>
          <h3 className="font-semibold text-white">DNS 缓存</h3>
          <span className="text-[10px] text-slate-500 bg-white/5 px-2 py-0.5 rounded-full">
            {cache.length} 条记录
          </span>
        </div>
        <Button
          variant="danger"
          size="sm"
          icon={<Trash2 className="w-3 h-3" />}
          onClick={() => setShowClearConfirm(true)}
          disabled={isClearing}
        >
          {isClearing ? "清除中…" : "清除缓存"}
        </Button>
      </div>

      {cache.length === 0 ? (
        <div className="py-8 text-center">
          <Shield className="w-8 h-8 text-slate-600 mx-auto mb-2" />
          <p className="text-sm text-slate-500">DNS 缓存为空</p>
        </div>
      ) : (
        <div className="space-y-1 max-h-72 overflow-y-auto">
          {cache.map((entry, idx) => (
            <motion.div
              key={`${entry.domain}-${entry.type}-${entry.value}-${idx}`}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: idx * 0.03 }}
              className="flex items-center gap-3 p-2.5 rounded-lg bg-white/5 hover:bg-white/10 transition-all"
            >
              <Globe className="w-3 h-3 text-slate-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-xs text-white font-mono truncate block">
                  {entry.domain}
                </span>
                <span className="text-[10px] text-slate-500">
                  {entry.type} &rarr; {entry.value}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[10px] text-slate-500 shrink-0">
                <Clock className="w-2.5 h-2.5" />
                {formatTtl(entry.ttl)}
              </div>
            </motion.div>
          ))}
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
