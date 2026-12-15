import { type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}

const sizeStyles: Record<string, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
};

export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
}: ModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* 遮罩 */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      {/* 弹窗 — 自适应高度，最大 90vh */}
      <div
        className={cn(
          "relative w-full max-h-[90vh] flex flex-col bg-slate-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden",
          sizeStyles[size]
        )}
      >
        {/* 标题栏 */}
        <div className="shrink-0 flex items-start justify-between p-6 pb-4">
          <div>
            <h2 className="text-lg font-bold text-white">{title}</h2>
            {subtitle && (
              <p className="text-xs text-slate-400 mt-1">{subtitle}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-white/5 rounded-xl text-slate-400 hover:text-white transition-all"
            aria-label="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* 内容 — 可滚动 */}
        <div className="flex-1 min-h-0 px-6 pb-2 overflow-y-auto">{children}</div>
        {/* 底部 */}
        {footer && <div className="shrink-0 flex items-center gap-3 p-6 pt-4">{footer}</div>}
      </div>
    </div>
  );
}
