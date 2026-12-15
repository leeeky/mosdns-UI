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

const colorMap: Record<FocusColor, string> = {
  green: "focus:border-green-500",
  blue: "focus:border-blue-500",
  purple: "focus:border-purple-500",
  cyan: "focus:border-cyan-500",
  indigo: "focus:border-indigo-500",
  emerald: "focus:border-emerald-500",
};

export default function FormInput({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  color = "cyan",
  error,
  required = false,
  disabled = false,
  className,
}: FormInputProps) {
  const inputId = `input-${label.replace(/\s+/g, "-").toLowerCase()}`;

  return (
    <div className={cn("space-y-1.5", className)}>
      <label
        htmlFor={inputId}
        className="text-[10px] font-bold text-slate-500 uppercase tracking-widest"
      >
        {label}
        {required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      <input
        id={inputId}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ? `${placeholder}…` : undefined}
        disabled={disabled}
        className={cn(
          "w-full bg-white/5 border border-white/10 rounded-xl py-3 px-4 text-sm text-white",
          "placeholder:text-slate-600 focus:outline-none transition-all",
          colorMap[color],
          error && "border-red-500/50 focus:border-red-500",
          disabled && "opacity-50 cursor-not-allowed"
        )}
      />
      {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
    </div>
  );
}
