import { useToastStore } from "../../stores/toast-store";
import { CheckCircle2, XCircle, Info, AlertTriangle, X } from "lucide-react";
import { cn } from "../../lib/utils";

const iconMap = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
};

const borderMap = {
  success: "border-[var(--status-running-border)]",
  error: "border-[var(--danger-border)]",
  info: "border-[var(--border-hover)]",
  warning: "border-amber-500/30",
};

const iconColorMap = {
  success: "text-[var(--status-running-text)]",
  error: "text-[var(--danger-text)]",
  info: "text-[#3b82f6]",
  warning: "text-amber-600 dark:text-amber-400",
};

export default function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const removeToast = useToastStore((s) => s.removeToast);

  return (
    <div className="fixed top-4 right-4 z-[9999] flex flex-col gap-2 pointer-events-none">
      {toasts.map((toast) => {
        const Icon = iconMap[toast.type];
        return (
          <div
            key={toast.id}
            className={cn(
              "pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-md border bg-[var(--bg-popover)] text-[var(--text-primary)] shadow-md dark:shadow-none min-w-[260px] max-w-[400px]",
              borderMap[toast.type],
            )}
          >
            <Icon className={cn("w-4 h-4 shrink-0", iconColorMap[toast.type])} />
            <span className="text-sm font-medium flex-1">{toast.message}</span>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="ui-focus-ring p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors shrink-0"
              aria-label="关闭通知"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
