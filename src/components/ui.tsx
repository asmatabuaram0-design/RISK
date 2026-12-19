"use client";

import { Ban, Braces, CornerUpRight, FileCode2, ListPlus, LoaderCircle, SlidersHorizontal, Timer, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes } from "react";
import type { RuleType } from "@/lib/types";
import { cx, statusTone } from "@/lib/utils";

/* ───────────── Logo ───────────── */

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="shrink-0">
      <rect width="512" height="512" rx="112" fill="#FFD60A" />
      <path
        d="M176 392V128h104a80 80 0 0 1 0 160H176M272 288l80 104"
        fill="none"
        stroke="#15150F"
        strokeWidth="64"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ───────────── Buttons ───────────── */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-ink hover:bg-accent-hover font-medium",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-raised font-medium",
  ghost: "text-ink-2 hover:bg-raised hover:text-ink",
  danger: "border border-err/50 text-err hover:bg-err-soft font-medium",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: LucideIcon;
  loading?: boolean;
}

export function Button({ variant = "secondary", size = "md", icon: Icon, loading, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      className={cx(
        "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md transition-colors disabled:opacity-50",
        size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-10 px-3.5 text-sm sm:h-9",
        BUTTON_VARIANTS[variant],
        className,
      )}
    >
      {loading ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : Icon ? <Icon size={16} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: LucideIcon;
  tone?: "default" | "danger";
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ label, icon: Icon, tone = "default", className, ref, ...rest }: IconButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-raised disabled:opacity-40",
        tone === "danger" ? "hover:text-err" : "hover:text-ink",
        className,
      )}
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

/* ───────────── Form controls ───────────── */

const controlCls =
  "h-10 min-w-0 rounded-md border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-3 transition-colors hover:border-line-strong focus:border-accent-text sm:h-9";
export const inputCls = `${controlCls} w-full`;

/** True when the caller sets its own (unprefixed) width, so the default width must not be applied too. */
function hasOwnWidth(className?: string): boolean {
  return /(^|\s)w-\S+/.test(className ?? "");
}

export function TextInput({ className, mono, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { mono?: boolean; invalid?: boolean }) {
  return (
    <input
      {...rest}
      aria-invalid={invalid || undefined}
      className={cx(
        hasOwnWidth(className) ? controlCls : inputCls,
        mono && "font-mono text-[13px]",
        invalid && "border-err hover:border-err",
        className,
      )}
    />
  );
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...rest}
      className={cx(controlCls, !hasOwnWidth(className) && "w-auto", "max-w-full appearance-none bg-no-repeat pr-8", className)}
      style={SELECT_ARROW}
    >
      {children}
    </select>
  );
}
const SELECT_ARROW = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238b897f' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
  backgroundPosition: "right 10px center",
};

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[13px] text-err">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!checked);
      }}
      className="inline-flex h-9 shrink-0 items-center rounded-md px-1 disabled:opacity-50"
    >
      <span
        className={cx(
          "relative block h-5 w-9 rounded-full transition-colors",
          checked ? "bg-accent" : "bg-line-strong",
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 block size-4 rounded-full transition-all",
            checked ? "left-[18px] bg-accent-ink" : "left-0.5 bg-surface",
          )}
        />
      </span>
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (next: T) => void;
  options: Array<{ value: T; label: string }>;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap rounded-md border border-line bg-bg p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cx(
            "h-8 rounded px-3 text-[13px] transition-colors",
            value === option.value ? "bg-raised font-medium text-ink shadow-sm" : "text-ink-2 hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* ───────────── Tabs ───────────── */

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="scroll-thin flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cx(
            "-mb-px flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] transition-colors",
            value === tab.id
              ? "border-accent font-medium text-ink"
              : "border-transparent text-ink-2 hover:text-ink",
          )}
        >
          {tab.label}
          {tab.count ? (
            <span className="rounded-full bg-raised px-1.5 text-[11px] font-medium text-ink-2">{tab.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/* ───────────── Badges ───────────── */

export type Tone = "ok" | "warn" | "err" | "info" | "violet" | "accent" | "muted";
const TONES: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  err: "bg-err-soft text-err",
  info: "bg-info-soft text-info",
  violet: "bg-violet-soft text-violet",
  accent: "bg-accent-soft text-accent-text",
  muted: "bg-raised text-ink-2",
};

export function Badge({ tone = "muted", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex h-[22px] shrink-0 items-center gap-1 rounded px-1.5 text-[12px] font-medium", TONES[tone], className)}>
      {children}
    </span>
  );
}

const METHOD_COLOR: Record<string, string> = {
  GET: "text-ok",
  POST: "text-warn",
  PUT: "text-info",
  PATCH: "text-violet",
  DELETE: "text-err",
  OPTIONS: "text-ink-2",
  HEAD: "text-ink-2",
};

export function MethodBadge({ method, className }: { method: string; className?: string }) {
  return (
    <span className={cx("inline-block shrink-0 font-mono text-[12px] font-medium", METHOD_COLOR[method] ?? "text-ink-2", className)}>
      {method}
    </span>
  );
}

export function StatusBadge({ status, outcome = "ok" }: { status: number; outcome?: "ok" | "blocked" | "error" }) {
  if (outcome === "blocked") return <Badge tone="err">Blocked</Badge>;
  if (outcome === "error") return <Badge tone="err">Failed</Badge>;
  const tone = statusTone(status);
  return (
    <Badge tone={tone === "muted" ? "muted" : tone} className="font-mono">
      {status}
    </Badge>
  );
}

export const RULE_VISUAL: Record<RuleType, { icon: LucideIcon; tone: Tone }> = {
  redirect: { icon: CornerUpRight, tone: "info" },
  headers: { icon: ListPlus, tone: "violet" },
  body: { icon: Braces, tone: "ok" },
  delay: { icon: Timer, tone: "warn" },
  script: { icon: FileCode2, tone: "accent" },
  block: { icon: Ban, tone: "err" },
  query: { icon: SlidersHorizontal, tone: "info" },
};

export function RuleIcon({ type, size = 32 }: { type: RuleType; size?: number }) {
  const { icon: Icon, tone } = RULE_VISUAL[type];
  return (
    <span
      className={cx("inline-flex shrink-0 items-center justify-center rounded-md", TONES[tone])}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.5)} />
    </span>
  );
}

/* ───────────── Layout helpers ───────────── */

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-2xl">
        <h1 className="text-[22px] font-bold leading-tight tracking-[-0.01em] text-ink">{title}</h1>
        {description ? <p className="mt-1 text-ink-2">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Card({ children, className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section {...rest} className={cx("rounded-lg border border-line bg-surface", className)}>
      {children}
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-3 inline-flex size-10 items-center justify-center rounded-lg bg-raised text-ink-2">
        <Icon size={20} aria-hidden="true" />
      </span>
      <h2 className="text-[15px] font-medium text-ink">{title}</h2>
      {children ? <p className="mt-1 max-w-md text-ink-2">{children}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-md bg-raised", className)} aria-hidden="true" />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
