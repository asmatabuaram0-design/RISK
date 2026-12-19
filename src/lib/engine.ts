import type { AppliedRule, Rule, RuleCondition, RuleGroup } from "./types";

/**
 * The Risk rules engine. Pure functions only: the same code runs for live
 * traffic (API client, session recorder) and for the "Test rule" preview.
 * Rules always match against the ORIGINAL request URL, never a redirected one.
 */

export interface MatchResult {
  matched: boolean;
  captures: string[];
  error?: string;
}

export function parseRegexInput(input: string): RegExp {
  const trimmed = input.trim();
  const literal = /^\/(.+)\/([a-z]*)$/i.exec(trimmed);
  if (literal) {
    const flags = literal[2].replace(/[gy]/g, "");
    return new RegExp(literal[1], flags);
  }
  return new RegExp(trimmed);
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "(.*)");
  return new RegExp(`^${escaped}$`);
}

function subjectFor(condition: RuleCondition, url: string): string {
  if (condition.target === "url") return url;
  try {
    const parsed = new URL(url);
    return condition.target === "host" ? parsed.host : parsed.pathname;
  } catch {
    return "";
  }
}

export function conditionError(condition: RuleCondition): string | null {
  const value = condition.value.trim();
  if (!value) return "Enter what the request should match.";
  if (condition.operator === "regex") {
    try {
      parseRegexInput(value);
    } catch (error) {
      return `Invalid regular expression: ${error instanceof Error ? error.message : "syntax error"}`;
    }
  }
  return null;
}

export function matchCondition(condition: RuleCondition, url: string): MatchResult {
  const value = condition.value.trim();
  if (!value) return { matched: false, captures: [] };
  const subject = subjectFor(condition, url);
  switch (condition.operator) {
    case "equals":
      return { matched: subject === value, captures: [] };
    case "contains":
      return { matched: subject.includes(value), captures: [] };
    case "wildcard": {
      const match = wildcardToRegex(value).exec(subject);
      return { matched: !!match, captures: match ? match.slice(1).map((c) => c ?? "") : [] };
    }
    case "regex": {
      try {
        const match = parseRegexInput(value).exec(subject);
        return { matched: !!match, captures: match ? match.slice(1).map((c) => c ?? "") : [] };
      } catch (error) {
        return { matched: false, captures: [], error: error instanceof Error ? error.message : "Invalid regex" };
      }
    }
  }
}

export function activeRules(rules: Rule[], groups: RuleGroup[]): Rule[] {
  const disabledGroups = new Set(groups.filter((g) => !g.enabled).map((g) => g.id));
  return rules.filter((r) => r.enabled && !(r.groupId && disabledGroups.has(r.groupId)));
}

/* ───────────── header helpers (case-insensitive) ───────────── */

export type HeaderMap = Record<string, string>;

function findKey(headers: HeaderMap, name: string): string | undefined {
  const lower = name.toLowerCase();
  return Object.keys(headers).find((k) => k.toLowerCase() === lower);
}
export function getHeader(headers: HeaderMap, name: string): string | undefined {
  const key = findKey(headers, name);
  return key === undefined ? undefined : headers[key];
}
export function setHeader(headers: HeaderMap, name: string, value: string): void {
  const key = findKey(headers, name);
  if (key !== undefined && key !== name) delete headers[key];
  headers[name] = value;
}
export function removeHeader(headers: HeaderMap, name: string): boolean {
  const key = findKey(headers, name);
  if (key === undefined) return false;
  delete headers[key];
  return true;
}

function applyHeaderMods(rule: Rule, target: "request" | "response", headers: HeaderMap): string[] {
  const notes: string[] = [];
  for (const mod of rule.headerMods) {
    const name = mod.name.trim();
    if (mod.target !== target || !name) continue;
    if (mod.op === "remove") {
      removeHeader(headers, name);
      notes.push(`removed ${name}`);
    } else if (mod.op === "add") {
      const existing = getHeader(headers, name);
      setHeader(headers, name, existing ? `${existing}, ${mod.value}` : mod.value);
      notes.push(`added ${name}`);
    } else {
      setHeader(headers, name, mod.value);
      notes.push(`set ${name}`);
    }
  }
  return notes;
}

/* ───────────── body helpers ───────────── */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** RFC 7396 JSON Merge Patch: objects merge deeply, null deletes, everything else replaces. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isPlainObject(patch)) return patch;
  const result: Record<string, unknown> = isPlainObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = mergePatch(result[key], value);
  }
  return result;
}

function applyBodyRule(rule: Rule, body: string): { body: string; detail: string } {
  if (rule.bodyMode === "replace") {
    return { body: rule.bodyValue, detail: `replaced ${rule.bodyTarget} body` };
  }
  if (rule.bodyMode === "find_replace") {
    if (!rule.bodyFind) return { body, detail: "skipped: no search text was provided" };
    const replaced = body.split(rule.bodyFind).join(rule.bodyReplace);
    return replaced === body
      ? { body, detail: `no occurrences of "${rule.bodyFind}" found` }
      : { body: replaced, detail: `replaced occurrences of "${rule.bodyFind}"` };
  }
  if (rule.bodyMode === "programmatic") {
    if (!rule.bodyScript.trim()) return { body, detail: "skipped: no JavaScript was provided" };
    try {
      const factory = new Function(
        "body",
        "context",
        `${rule.bodyScript}\n; if (typeof modify === "function") return modify(body, context);`,
      ) as (body: string, context: Record<string, unknown>) => unknown;
      const out = factory(body, { target: rule.bodyTarget, url: "" });
      if (typeof out !== "string") return { body: JSON.stringify(out, null, 2), detail: `programmatically modified ${rule.bodyTarget} body` };
      return { body: out, detail: `programmatically modified ${rule.bodyTarget} body` };
    } catch (error) {
      return { body, detail: `skipped: ${error instanceof Error ? error.message : "invalid JavaScript"}` };
    }
  }
  let patch: unknown;
  try {
    patch = JSON.parse(rule.bodyValue);
  } catch {
    return { body, detail: "skipped: the merge patch is not valid JSON" };
  }
  let original: unknown;
  try {
    original = body.trim() ? JSON.parse(body) : {};
  } catch {
    return { body, detail: `skipped: the original ${rule.bodyTarget} body is not JSON` };
  }
  return {
    body: JSON.stringify(mergePatch(original, patch), null, 2),
    detail: `merged fields into ${rule.bodyTarget} body`,
  };
}

function looksLikeJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/* ───────────── redirect helper ───────────── */

export function resolveDestination(destination: string, captures: string[]): string {
  return destination.trim().replace(/\$(\d)/g, (whole, digit: string) => {
    const index = Number(digit) - 1;
    return index >= 0 && index < captures.length ? captures[index] : whole;
  });
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/* ───────────── script injection ───────────── */

function escapeClosing(code: string, tag: "script" | "style"): string {
  return code.replace(new RegExp(`</(${tag})`, "gi"), "<\\/$1");
}

export function injectSnippets(html: string, rule: Rule): { html: string; count: number } {
  let headStart = "";
  let headEnd = "";
  let bodyEnd = "";
  let count = 0;
  for (const snippet of rule.snippets) {
    if (!snippet.code.trim()) continue;
    count += 1;
    if (snippet.language === "css") {
      headEnd += `<style data-risk-rule="${rule.id}">\n${escapeClosing(snippet.code, "style")}\n</style>\n`;
    } else {
      const tag = `<script data-risk-rule="${rule.id}">\n${escapeClosing(snippet.code, "script")}\n</script>\n`;
      if (snippet.when === "before") headStart += tag;
      else bodyEnd += tag;
    }
  }
  if (!count) return { html, count };
  let out = html;
  if (headStart) {
    out = /<head[^>]*>/i.test(out) ? out.replace(/<head[^>]*>/i, (m) => `${m}\n${headStart}`) : headStart + out;
  }
  if (headEnd) {
    out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, () => `${headEnd}</head>`) : headEnd + out;
  }
  if (bodyEnd) {
    const index = out.toLowerCase().lastIndexOf("</body>");
    out = index >= 0 ? out.slice(0, index) + bodyEnd + out.slice(index) : out + bodyEnd;
  }
  return { html: out, count };
}

/* ───────────── pipeline ───────────── */

export interface EngineRequest {
  method: string;
  url: string;
  headers: HeaderMap;
  /** null = no body, or a body that is not text (multipart form). */
  body: string | null;
}

export interface RequestStageResult {
  url: string;
  headers: HeaderMap;
  body: string | null;
  bodyChanged: boolean;
  blocked: boolean;
  delayMs: number;
  applied: AppliedRule[];
}

function note(rule: Rule, detail: string): AppliedRule {
  return { id: rule.id, name: rule.name, type: rule.type, detail };
}

/** `rules` must already be filtered with activeRules(). */
export function applyRequestRules(rules: Rule[], request: EngineRequest): RequestStageResult {
  const result: RequestStageResult = {
    url: request.url,
    headers: { ...request.headers },
    body: request.body,
    bodyChanged: false,
    blocked: false,
    delayMs: 0,
    applied: [],
  };
  const matches = rules
    .map((rule) => ({ rule, match: matchCondition(rule.condition, request.url) }))
    .filter((entry) => entry.match.matched);

  const blocker = matches.find((entry) => entry.rule.type === "block");
  if (blocker) {
    result.blocked = true;
    result.applied.push(note(blocker.rule, "request cancelled before it was sent"));
    return result;
  }

  let redirected = false;
  for (const { rule, match } of matches) {
    switch (rule.type) {
      case "redirect": {
        if (redirected) {
          result.applied.push(note(rule, "skipped: an earlier rule already redirected this request"));
          break;
        }
        const destination = resolveDestination(rule.destination, match.captures);
        if (!isHttpUrl(destination)) {
          result.applied.push(note(rule, `skipped: "${destination}" is not a valid http(s) URL`));
          break;
        }
        redirected = true;
        result.url = destination;
        result.applied.push(note(rule, `redirected to ${destination}`));
        break;
      }
      case "headers": {
        const notes = applyHeaderMods(rule, "request", result.headers);
        if (notes.length) result.applied.push(note(rule, `request: ${notes.join(", ")}`));
        break;
      }
      case "body": {
        if (rule.bodyTarget !== "request") break;
        const out = applyBodyRule(rule, result.body ?? "");
        if (out.body !== (result.body ?? "") || rule.bodyMode === "replace") {
          result.body = out.body;
          result.bodyChanged = true;
          if (!getHeader(result.headers, "content-type") && looksLikeJson(out.body)) {
            setHeader(result.headers, "Content-Type", "application/json");
          }
        }
        result.applied.push(note(rule, out.detail));
        break;
      }
      case "delay": {
        const ms = Math.max(0, Math.round(rule.delayMs));
        if (ms > 0) {
          result.delayMs += ms;
          result.applied.push(note(rule, `delayed by ${ms} ms`));
        }
        break;
      }
      case "query": {
        try {
          const url = new URL(result.url);
          const notes: string[] = [];
          for (const mod of rule.queryParamMods) {
            const name = mod.name.trim();
            if (!name) continue;
            if (mod.op === "remove") {
              url.searchParams.delete(name);
              notes.push(`removed ${name}`);
            } else if (mod.op === "add") {
              url.searchParams.append(name, mod.value);
              notes.push(`added ${name}`);
            } else {
              url.searchParams.set(name, mod.value);
              notes.push(`set ${name}`);
            }
          }
          result.url = url.toString();
          if (notes.length) result.applied.push(note(rule, `query: ${notes.join(", ")}`));
        } catch {
          result.applied.push(note(rule, "skipped: the URL is invalid"));
        }
        break;
      }
      default:
        break;
    }
  }
  return result;
}

export interface EngineResponse {
  headers: HeaderMap;
  body: string;
  /** Binary bodies can be replaced, but not merged or injected into. */
  isBinary: boolean;
}

export interface ResponseStageResult {
  headers: HeaderMap;
  body: string;
  bodyChanged: boolean;
  applied: AppliedRule[];
}

export function applyResponseRules(rules: Rule[], originalUrl: string, response: EngineResponse): ResponseStageResult {
  const result: ResponseStageResult = {
    headers: { ...response.headers },
    body: response.body,
    bodyChanged: false,
    applied: [],
  };
  let binary = response.isBinary;
  for (const rule of rules) {
    if (!matchCondition(rule.condition, originalUrl).matched) continue;
    switch (rule.type) {
      case "headers": {
        const notes = applyHeaderMods(rule, "response", result.headers);
        if (notes.length) result.applied.push(note(rule, `response: ${notes.join(", ")}`));
        break;
      }
      case "body": {
        if (rule.bodyTarget !== "response") break;
        if (binary && rule.bodyMode === "merge") {
          result.applied.push(note(rule, "skipped: the response is binary"));
          break;
        }
        const out = applyBodyRule(rule, binary ? "" : result.body);
        if (rule.bodyMode === "replace" || out.body !== result.body) {
          result.body = out.body;
          result.bodyChanged = true;
          binary = false;
          if (rule.bodyMode === "replace") {
            setHeader(result.headers, "content-type", looksLikeJson(out.body) ? "application/json" : "text/plain; charset=utf-8");
          }
        }
        result.applied.push(note(rule, out.detail));
        break;
      }
      case "script": {
        const contentType = getHeader(result.headers, "content-type") ?? "";
        if (binary || !/text\/html|application\/xhtml/i.test(contentType)) {
          result.applied.push(note(rule, "skipped: the response is not an HTML page"));
          break;
        }
        const out = injectSnippets(result.body, rule);
        if (out.count) {
          result.body = out.html;
          result.bodyChanged = true;
          result.applied.push(note(rule, `injected ${out.count} snippet${out.count === 1 ? "" : "s"} into the page`));
        }
        break;
      }
      default:
        break;
    }
  }
  return result;
}

/** One-line human summary of what a rule does, for lists. */
export function describeRule(rule: Rule): string {
  switch (rule.type) {
    case "redirect":
      return rule.destination ? `→ ${rule.destination}` : "No destination set";
    case "headers": {
      const count = rule.headerMods.filter((m) => m.name.trim()).length;
      return `${count} header change${count === 1 ? "" : "s"}`;
    }
    case "body":
      return `${rule.bodyMode === "merge" ? "Merge into" : "Replace"} ${rule.bodyTarget} body`;
    case "delay":
      return `+${rule.delayMs} ms`;
    case "script": {
      const count = rule.snippets.filter((s) => s.code.trim()).length;
      return `${count} snippet${count === 1 ? "" : "s"}`;
    }
    case "block":
      return "Cancel request";
    case "query": {
      const count = rule.queryParamMods.filter((m) => m.name.trim()).length;
      return `${count} query change${count === 1 ? "" : "s"}`;
    }
  }
}

export const OPERATOR_LABEL: Record<RuleCondition["operator"], string> = {
  equals: "equals",
  contains: "contains",
  wildcard: "matches wildcard",
  regex: "matches regex",
};
export const TARGET_LABEL: Record<RuleCondition["target"], string> = { url: "URL", host: "Host", path: "Path" };
