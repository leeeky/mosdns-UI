import { useId } from "react";
import { cn } from "../../lib/utils";

type FocusColor = "green" | "blue" | "purple" | "cyan" | "indigo" | "emerald";

interface FormInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "number" | "password" | "email";
  color?: FocusColor;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}

export default function FormInput({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  error,
  required = false,
  disabled = false,
  className,
}: FormInputProps) {
  const inputId = useId();

  return (
    <div className={cn("space-y-1.5", className)}>
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-[var(--text-secondary)]"
        >
          {label}
          {required && <span className="text-[var(--danger-text)] ml-0.5">*</span>}
        </label>
      )}
      <input
        id={inputId}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={cn(
          "ui-focus-ring w-full h-9 bg-[var(--bg-input)] border border-[var(--border-input)] hover:border-[var(--border-hover)] rounded-md px-3 text-sm text-[var(--text-primary)] font-mono tabular-nums",
          "placeholder:font-sans placeholder:text-[var(--text-muted)] transition-colors duration-150",
          error && "border-[var(--danger-border)]",
          disabled && "opacity-50 cursor-not-allowed",
        )}
      />
      {error && <p className="text-xs text-[var(--danger-text)] mt-1">{error}</p>}
    </div>
  );
}
