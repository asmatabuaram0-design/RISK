"use client";

import { Check, Copy, Plus, Trash2, WandSparkles } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { newKV } from "@/lib/normalize";
import type { KV } from "@/lib/types";
import { copyText, cx, tryFormatJson } from "@/lib/utils";
import { Button, IconButton, inputCls } from "./ui";

/* ───────────── JSON highlighting ───────────── */

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const HIGHLIGHT_LIMIT = 300_000;

export function highlightJson(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(text); match; match = TOKEN.exec(text)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    if (match[1]) {
      if (match[2]) {
        out.push(
          <span key={key++} className="tok-key">
            {match[1]}
          </span>,
          match[2],
        );
      } else {
        out.push(
          <span key={key++} className="tok-str">
            {token}
          </span>,
        );
      }
    } else if (token === "true" || token === "false") {
      out.push(
        <span key={key++} className="tok-bool">
          {token}
        </span>,
      );
    } else if (token === "null") {
      out.push(
        <span key={key++} className="tok-null">
          {token}
        </span>,
      );
    } else {
      out.push(
        <span key={key++} className="tok-num">
          {token}
        </span>,
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Read-only code block. Pretty-prints and highlights JSON when `json` is set. */
export function CodeView({ text, json, className }: { text: string; json?: boolean; className?: string }) {
  const content = useMemo(() => {
    if (!json) return text;
    const formatted = tryFormatJson(text);
    const pretty = formatted.ok ? formatted.text : text;
    return pretty.length > HIGHLIGHT_LIMIT ? pretty : highlightJson(pretty);
  }, [text, json]);
  return (
    <pre
      tabIndex={0}
      className={cx(
        "scroll-thin overflow-auto whitespace-pre-wrap rounded-md border border-line bg-bg p-3 font-mono text-[12.5px] leading-5 text-ink [overflow-wrap:anywhere]",
        className,
      )}
    >
      {content}
    </pre>
  );
}

/* ───────────── Editable code area ───────────── */

export function CodeArea({
  value,
  onChange,
  label,
  json,
  rows = 10,
  placeholder,
  id,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  /** Validates as JSON and offers a Format button. */
  json?: boolean;
  rows?: number;
  placeholder?: string;
  id?: string;
}) {
  const check = useMemo(() => (json ? tryFormatJson(value) : null), [json, value]);
  const invalid = check !== null && !check.ok;
  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        id={id}
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={value}
        rows={rows}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={cx(
          "scroll-thin block w-full resize-y rounded-md border bg-bg p-3 font-mono text-[12.5px] leading-5 text-ink placeholder:text-ink-3 hover:border-line-strong focus:border-accent-text",
          invalid ? "border-err" : "border-line",
        )}
      />
      {json ? (
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
          {invalid ? (
            <p role="alert" className="text-[13px] text-err">
              Not valid JSON: {check.error}
            </p>
          ) : (
            <p className="text-[13px] text-ink-3">{value.trim() ? "Valid JSON" : "Empty body"}</p>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={WandSparkles}
            disabled={invalid || !value.trim()}
            onClick={() => {
              if (check && check.ok) onChange(check.text);
            }}
          >
            Format
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────── Copy button ───────────── */

export function CopyButton({ text, label = "Copy", size = "sm" }: { text: string; label?: string; size?: "sm" | "md" }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size={size}
      icon={copied ? Check : Copy}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        }
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}

/* ───────────── Key / value table ───────────── */

export const COMMON_HEADERS = [
  "Accept",
  "Accept-Language",
  "Authorization",
  "Cache-Control",
  "Content-Type",
  "Cookie",
  "Origin",
  "Referer",
  "User-Agent",
  "X-API-Key",
  "X-Requested-With",
  "Access-Control-Allow-Origin",
  "Access-Control-Allow-Headers",
  "Access-Control-Allow-Methods",
  "Access-Control-Allow-Credentials",
  "Content-Security-Policy",
  "Set-Cookie",
  "Location",
  "X-Frame-Options",
];

export function KVEditor({
  items,
  onChange,
  noun,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  suggestions,
}: {
  items: KV[];
  onChange: (next: KV[]) => void;
  /** Singular noun for labels, e.g. "header". */
  noun: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  suggestions?: string[];
}) {
  const listId = useId();
  const patch = (id: string, change: Partial<KV>) => onChange(items.map((item) => (item.id === id ? { ...item, ...change } : item)));
  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 ? <p className="text-[13px] text-ink-3">No {noun}s yet.</p> : null}
      {items.map((item, index) => (
        <div key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2">
          <span className="flex h-10 items-center sm:h-9">
            <input
              type="checkbox"
              checked={item.enabled}
              aria-label={`Send ${noun} ${index + 1}`}
              title={item.enabled ? "Included in the request" : "Skipped"}
              onChange={(event) => patch(item.id, { enabled: event.target.checked })}
              className="size-4 accent-accent"
            />
          </span>
          <div className={cx("flex min-w-0 flex-col gap-1.5 sm:flex-row sm:gap-2", !item.enabled && "opacity-50")}>
            <input
              aria-label={`${noun} ${index + 1} name`}
              value={item.key}
              placeholder={keyPlaceholder}
              list={suggestions ? listId : undefined}
              spellCheck={false}
              autoCapitalize="off"
              onChange={(event) => patch(item.id, { key: event.target.value })}
              className={cx(inputCls, "font-mono text-[13px] sm:w-2/5")}
            />
            <input
              aria-label={`${noun} ${index + 1} value`}
              value={item.value}
              placeholder={valuePlaceholder}
              spellCheck={false}
              autoCapitalize="off"
              onChange={(event) => patch(item.id, { value: event.target.value })}
              className={cx(inputCls, "font-mono text-[13px] sm:flex-1")}
            />
          </div>
          <IconButton
            label={`Remove ${noun} ${index + 1}`}
            icon={Trash2}
            tone="danger"
            className="size-10 sm:size-9"
            onClick={() => onChange(items.filter((other) => other.id !== item.id))}
          />
        </div>
      ))}
      {suggestions ? (
        <datalist id={listId}>
          {suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      ) : null}
      <div>
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange([...items, newKV()])}>
          Add {noun}
        </Button>
      </div>
    </div>
  );
}
