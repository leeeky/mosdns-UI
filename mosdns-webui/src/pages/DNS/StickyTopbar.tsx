import { Monitor, Moon, Power, Save, Sun } from "lucide-react";
import { cn } from "../../lib/utils";
import type { ResolvedTheme, ThemePreference } from "../../App";

export type SectionId =
  | "section-network"
  | "section-rules"
  | "section-cache"
  | "section-test";

export const NAV_SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: "section-network", label: "监听与上游" },
  { id: "section-rules", label: "规则与静态解析" },
  { id: "section-cache", label: "DNS 缓存" },
  { id: "section-test", label: "解析测试" },
];

interface StickyTopbarProps {
  activeSection: SectionId;
  onNavigate: (id: SectionId) => void;
  serviceRunning: boolean | null;
  isToggling: boolean;
  onToggleService: () => void;
  isDirty: boolean;
  isSaving: boolean;
  onSave: () => void;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onSelectTheme: (pref: ThemePreference) => void;
}

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  Icon: typeof Sun;
}> = [
  { value: "light", label: "浅色模式", Icon: Sun },
  { value: "system", label: "跟随系统", Icon: Monitor },
  { value: "dark", label: "深色模式", Icon: Moon },
];

export default function StickyTopbar({
  activeSection,
  onNavigate,
  serviceRunning,
  isToggling,
  onToggleService,
  isDirty,
  isSaving,
  onSave,
  themePreference,
  onSelectTheme,
}: StickyTopbarProps) {
  return (
    <header
      style={{ backgroundColor: "var(--bg-header)" }}
      className="sticky top-0 z-30 h-14 backdrop-blur-md border-b border-[var(--border-subtle)]"
    >
      <div className="mx-auto max-w-5xl px-4 sm:px-6 h-full flex items-center justify-between gap-3">
        <a
          href="#section-network"
          onClick={(e) => {
            e.preventDefault();
            onNavigate("section-network");
          }}
          className="text-sm sm:text-base font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
        >
          mosdns WebUI
        </a>

        <nav
          aria-label="页面区块导航"
          className="hidden md:flex items-center gap-1"
        >
          {NAV_SECTIONS.map((section) => {
            const isActive = activeSection === section.id;
            return (
              <a
                key={section.id}
                href={`#${section.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(section.id);
                }}
                className={cn(
                  "px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0",
                  isActive
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/60",
                )}
              >
                {section.label}
              </a>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleService}
            disabled={isToggling}
            title={serviceRunning ? "点击停止 mosdns 服务" : "点击启动 mosdns 服务"}
            className={cn(
              "write-action ui-focus-ring inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed",
              serviceRunning === true
                ? "bg-[var(--status-running-bg)] border-[var(--status-running-border)] text-[var(--status-running-text)] hover:brightness-110"
                : "bg-[var(--btn-secondary-bg)] border-[var(--btn-secondary-border)] text-[var(--text-secondary)] hover:bg-[var(--btn-secondary-hover)] hover:text-[var(--text-primary)]",
            )}
          >
            <Power className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isToggling
                ? "切换中…"
                : serviceRunning === null
                  ? "状态未知"
                  : serviceRunning
                    ? "运行中"
                    : "已停止"}
            </span>
          </button>

          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className={cn(
              "write-action ui-focus-ring relative inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 disabled:cursor-not-allowed",
              isDirty
                ? "bg-[var(--btn-primary-bg)] border-transparent text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:bg-[var(--btn-primary-disabled-bg)] disabled:text-[var(--btn-primary-disabled-text)]"
                : "bg-[var(--btn-secondary-bg)] border-[var(--btn-secondary-border)] text-[var(--btn-secondary-text)] hover:bg-[var(--btn-secondary-hover)] disabled:opacity-50",
            )}
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>{isSaving ? "保存中…" : isDirty ? "保存配置" : "已保存"}</span>
            {isDirty && !isSaving && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0"
                aria-label="有未保存更改"
              />
            )}
          </button>

          {/* 三态主题切换：浅色 / 跟随系统 / 深色 */}
          <div
            role="group"
            aria-label="主题切换"
            className="inline-flex items-center h-8 p-0.5 rounded-md bg-[var(--bg-input)] border border-[var(--border-subtle)] shrink-0"
          >
            {THEME_OPTIONS.map(({ value, label, Icon }) => {
              const active = themePreference === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => onSelectTheme(value)}
                  aria-label={label}
                  aria-pressed={active}
                  title={label}
                  className={cn(
                    "ui-focus-ring inline-flex items-center justify-center h-6.5 w-6.5 rounded text-xs transition-colors duration-150",
                    active
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent",
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </header>
  );
}
