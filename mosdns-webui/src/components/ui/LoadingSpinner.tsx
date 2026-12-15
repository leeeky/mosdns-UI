import { cn } from "../../lib/utils";

interface LoadingSpinnerProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

export default function LoadingSpinner({ size = "md", className }: LoadingSpinnerProps) {
  const sizeMap = { sm: "w-4 h-4", md: "w-7 h-7", lg: "w-10 h-10" };

  return (
    <div className={cn("flex items-center justify-center", className)}>
      <div
        className={cn(
          "border-2 border-[var(--border-subtle)] border-t-[#3b82f6] rounded-full animate-spin",
          sizeMap[size],
        )}
      />
    </div>
  );
}
