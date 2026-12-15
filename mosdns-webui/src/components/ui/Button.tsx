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
    "bg-[var(--btn-primary-bg)] border-transparent text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:bg-[var(--btn-primary-disabled-bg)] disabled:text-[var(--btn-primary-disabled-text)] disabled:opacity-100",
  secondary:
    "bg-[var(--btn-secondary-bg)] border-[var(--btn-secondary-border)] text-[var(--btn-secondary-text)] hover:bg-[var(--btn-secondary-hover)] disabled:opacity-50",
  danger:
    "bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)] hover:bg-[var(--danger-hover-bg)] hover:text-[var(--danger-hover-text)] disabled:opacity-50",
  ghost:
    "bg-transparent border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50",
};

const sizeStyles: Record<string, string> = {
  sm: "h-8 px-3 text-xs rounded-md gap-1.5",
  md: "h-9 px-4 text-sm rounded-md gap-2",
  lg: "h-10 px-5 text-sm rounded-md gap-2",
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
        "ui-focus-ring inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 border transition-colors duration-150 disabled:cursor-not-allowed",
        variantStyles[variant],
        sizeStyles[size],
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}
