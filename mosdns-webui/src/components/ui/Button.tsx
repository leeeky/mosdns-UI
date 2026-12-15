import { type ReactNode } from "react";
import { cn } from "../../lib/utils";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

interface ButtonProps {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  form?: string;
  disabled?: boolean;
  className?: string;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-gradient-to-r from-cyan-600 to-blue-600 border-cyan-500/30 text-white hover:from-cyan-500 hover:to-blue-500",
  secondary:
    "bg-white/5 border-white/10 text-white hover:bg-white/10",
  danger:
    "bg-red-500/20 border-red-500/30 text-red-400 hover:bg-red-500/30",
  ghost:
    "bg-transparent border-transparent text-slate-400 hover:text-white hover:bg-white/5",
};

const sizeStyles: Record<string, string> = {
  sm: "px-3 py-1.5 text-xs rounded-lg gap-1.5",
  md: "px-4 py-2.5 text-sm rounded-xl gap-2",
  lg: "px-6 py-3 text-sm rounded-xl gap-2.5 font-bold",
};

export default function Button({
  variant = "primary",
  size = "md",
  icon,
  children,
  onClick,
  type = "button",
  form,
  disabled = false,
  className,
}: ButtonProps) {
  return (
    <button
      type={type}
      form={form}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center border transition-all disabled:opacity-50 disabled:cursor-not-allowed",
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
    >
      {icon}
      {children}
    </button>
  );
}
