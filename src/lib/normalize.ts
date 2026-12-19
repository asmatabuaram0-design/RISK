import {
  type ApiRequest,
  type AuthConfig,
  type Collection,
  type HeaderMod,
  type KV,
  type LogEntry,
  type MockEndpoint,
  type Rule,
  type RuleGroup,
  type RuleType,
  type SavedSession,
  type ScriptSnippet,
  type QueryParamMod,
  MAX_MOCK_DELAY_MS,
  MAX_RULE_DELAY_MS,
  RULE_META,
  RULE_TYPES,
} from "./types";
import { randomId } from "./utils";

/* Factories and defensive normalisers. Everything read from localStorage or
   from an imported file passes through here, so malformed data is repaired or
   dropped instead of crashing the UI. */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const num = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
function oneOf<T extends string>(v: unknown, options: readonly T[], d: T): T {
  return typeof v === "string" && (options as readonly string[]).includes(v) ? (v as T) : d;
}
function compact<T>(items: Array<T | null>): T[] {
  return items.filter((item): item is T => item !== null);
}
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function newKV(key = "", value = "", enabled = true): KV {
  return { id: randomId(8), key, value, enabled };
}

export function normalizeKVs(v: unknown): KV[] {
  return compact(
    list(v).map((item) =>
      isObj(item)
        ? { id: str(item.id) || randomId(8), key: str(item.key), value: str(item.value), enabled: bool(item.enabled, true) }
        : null,
    ),
  );
}

export function newHeaderMod(target: HeaderMod["target"] = "request"): HeaderMod {
  return { id: randomId(8), target, op: "add", name: "", value: "" };
}

export function newSnippet(language: ScriptSnippet["language"] = "js"): ScriptSnippet {
  return { id: randomId(8), language, when: "after", code: "" };
}

export function newQueryParamMod(): QueryParamMod {
  return { id: randomId(8), op: "override", name: "", value: "" };
}

export function newRule(type: RuleType): Rule {
  const now = Date.now();
  return {
    id: randomId(12),
    name: "",
    description: "",
    type,
    enabled: true,
    groupId: null,
    condition: { target: "url", operator: "contains", value: "" },
    createdAt: now,
    updatedAt: now,
    destination: "",
    headerMods: type === "headers" ? [newHeaderMod("request")] : [],
    bodyTarget: "response",
    bodyMode: "replace",
    bodyValue: type === "body" ? '{\n  "message": "Hello from Risk"\n}' : "",
    bodyFind: "",
    bodyReplace: "",
    bodyScript: "export default function modify(body, context) {\n  const json = JSON.parse(body);\n  json.modifiedByRisk = true;\n  return JSON.stringify(json, null, 2);\n}",
    queryParamMods: type === "query" ? [newQueryParamMod()] : [],
    delayMs: type === "delay" ? 1000 : 0,
    snippets: type === "script" ? [newSnippet("js")] : [],
  };
}

export function normalizeRule(raw: unknown): Rule | null {
  if (!isObj(raw)) return null;
  const type = oneOf(raw.type, RULE_TYPES, "redirect");
  if (raw.type !== type) return null;
  const base = newRule(type);
  const condition = isObj(raw.condition) ? raw.condition : {};
  return {
    id: str(raw.id) || base.id,
    name: str(raw.name) || `Untitled ${RULE_META[type].short.toLowerCase()} rule`,
    description: str(raw.description),
    type,
    enabled: bool(raw.enabled, true),
    groupId: typeof raw.groupId === "string" && raw.groupId ? raw.groupId : null,
    condition: {
      target: oneOf(condition.target, ["url", "host", "path"] as const, "url"),
      operator: oneOf(condition.operator, ["equals", "contains", "wildcard", "regex"] as const, "contains"),
      value: str(condition.value),
    },
    createdAt: num(raw.createdAt, base.createdAt),
    updatedAt: num(raw.updatedAt, base.updatedAt),
    destination: str(raw.destination),
    headerMods: compact(
      list(raw.headerMods).map((item) =>
        isObj(item)
          ? {
              id: str(item.id) || randomId(8),
              target: oneOf(item.target, ["request", "response"] as const, "request"),
              op: oneOf(item.op, ["add", "override", "remove"] as const, "add"),
              name: str(item.name),
              value: str(item.value),
            }
          : null,
      ),
    ),
    bodyTarget: oneOf(raw.bodyTarget, ["request", "response"] as const, "response"),
    bodyMode: oneOf(raw.bodyMode, ["replace", "merge", "find_replace", "programmatic"] as const, "replace"),
    bodyValue: str(raw.bodyValue),
    bodyFind: str(raw.bodyFind),
    bodyReplace: str(raw.bodyReplace),
    bodyScript: str(raw.bodyScript),
    queryParamMods: compact(
      list(raw.queryParamMods).map((item) =>
        isObj(item)
          ? {
              id: str(item.id) || randomId(8),
              op: oneOf(item.op, ["add", "override", "remove"] as const, "override"),
              name: str(item.name),
              value: str(item.value),
            }
          : null,
      ),
    ),
    delayMs: clamp(Math.round(num(raw.delayMs, 0)), 0, MAX_RULE_DELAY_MS),
    snippets: compact(
      list(raw.snippets).map((item) =>
        isObj(item)
          ? {
              id: str(item.id) || randomId(8),
              language: oneOf(item.language, ["js", "css"] as const, "js"),
              when: oneOf(item.when, ["before", "after"] as const, "after"),
              code: str(item.code),
            }
          : null,
      ),
    ),
  };
}

export function normalizeGroup(raw: unknown): RuleGroup | null {
  if (!isObj(raw) || !str(raw.id)) return null;
  return {
    id: str(raw.id),
    name: str(raw.name) || "Untitled group",
    enabled: bool(raw.enabled, true),
    collapsed: bool(raw.collapsed, false),
  };
}

/** "/users/:id/" → "/users/:id"; adds the leading slash; drops query and hash. */
export function normalizeMockPath(path: string): string {
  let out = path.trim().split(/[?#]/)[0];
  if (!out.startsWith("/")) out = `/${out}`;
  out = out.replace(/\/{2,}/g, "/");
  if (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

export function newMock(): MockEndpoint {
  const now = Date.now();
  return {
    id: randomId(12),
    name: "",
    method: "GET",
    path: "/",
    status: 200,
    contentType: "application/json",
    headers: [],
    body: '{\n  "ok": true\n}',
    delayMs: 0,
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeMock(raw: unknown): MockEndpoint | null {
  if (!isObj(raw)) return null;
  const base = newMock();
  return {
    id: str(raw.id) || base.id,
    name: str(raw.name),
    method: oneOf(str(raw.method).toUpperCase(), ["GET", "POST", "PUT", "DELETE", "PATCH"] as const, "GET"),
    path: normalizeMockPath(str(raw.path, "/")),
    status: clamp(Math.round(num(raw.status, 200)), 200, 599),
    contentType: str(raw.contentType) || "application/json",
    headers: normalizeKVs(raw.headers),
    body: str(raw.body),
    delayMs: clamp(Math.round(num(raw.delayMs, 0)), 0, MAX_MOCK_DELAY_MS),
    enabled: bool(raw.enabled, true),
    createdAt: num(raw.createdAt, base.createdAt),
    updatedAt: num(raw.updatedAt, base.updatedAt),
  };
}

export function newAuth(): AuthConfig {
  return { type: "none", token: "", username: "", password: "", keyName: "X-API-Key", keyValue: "", keyIn: "header" };
}

export function newRequest(): ApiRequest {
  return {
    id: randomId(12),
    name: "Untitled request",
    method: "GET",
    url: "",
    params: [],
    headers: [],
    auth: newAuth(),
    bodyType: "none",
    bodyJson: "",
    bodyRaw: "",
    bodyRawType: "text/plain",
    bodyForm: [],
  };
}

export function normalizeRequest(raw: unknown): ApiRequest | null {
  if (!isObj(raw)) return null;
  const base = newRequest();
  const auth = isObj(raw.auth) ? raw.auth : {};
  return {
    id: str(raw.id) || base.id,
    name: str(raw.name) || base.name,
    method: oneOf(
      str(raw.method).toUpperCase(),
      ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"] as const,
      "GET",
    ),
    url: str(raw.url),
    params: normalizeKVs(raw.params),
    headers: normalizeKVs(raw.headers),
    auth: {
      type: oneOf(auth.type, ["none", "bearer", "basic", "apikey"] as const, "none"),
      token: str(auth.token),
      username: str(auth.username),
      password: str(auth.password),
      keyName: str(auth.keyName, "X-API-Key"),
      keyValue: str(auth.keyValue),
      keyIn: oneOf(auth.keyIn, ["header", "query"] as const, "header"),
    },
    bodyType: oneOf(raw.bodyType, ["none", "json", "form", "raw"] as const, "none"),
    bodyJson: str(raw.bodyJson),
    bodyRaw: str(raw.bodyRaw),
    bodyRawType: str(raw.bodyRawType, "text/plain"),
    bodyForm: normalizeKVs(raw.bodyForm),
  };
}

export function normalizeCollection(raw: unknown): Collection | null {
  if (!isObj(raw)) return null;
  return {
    id: str(raw.id) || randomId(12),
    name: str(raw.name) || "Untitled collection",
    createdAt: num(raw.createdAt, Date.now()),
    requests: compact(list(raw.requests).map(normalizeRequest)),
  };
}

function stringRecord(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (isObj(v)) for (const [key, value] of Object.entries(v)) if (typeof value === "string") out[key] = value;
  return out;
}

export function normalizeLog(raw: unknown): LogEntry | null {
  if (!isObj(raw) || !str(raw.id)) return null;
  return {
    id: str(raw.id),
    ts: num(raw.ts, Date.now()),
    source: oneOf(raw.source, ["api-client", "simulator", "mock-test"] as const, "api-client"),
    method: str(raw.method, "GET"),
    url: str(raw.url),
    finalUrl: str(raw.finalUrl) || str(raw.url),
    outcome: oneOf(raw.outcome, ["ok", "blocked", "error"] as const, "ok"),
    status: num(raw.status, 0),
    statusText: str(raw.statusText),
    timeMs: num(raw.timeMs, 0),
    size: num(raw.size, 0),
    transport: oneOf(raw.transport, ["direct", "proxy", "none"] as const, "none"),
    applied: compact(
      list(raw.applied).map((item) =>
        isObj(item)
          ? {
              id: str(item.id),
              name: str(item.name),
              type: oneOf(item.type, RULE_TYPES, "redirect"),
              detail: str(item.detail),
            }
          : null,
      ),
    ),
    reqHeaders: stringRecord(raw.reqHeaders),
    reqBody: str(raw.reqBody),
    resHeaders: stringRecord(raw.resHeaders),
    resBody: str(raw.resBody),
    resBodyTruncated: bool(raw.resBodyTruncated, false),
    error: str(raw.error),
  };
}

export function normalizeSession(raw: unknown): SavedSession | null {
  if (!isObj(raw) || !str(raw.id)) return null;
  return {
    id: str(raw.id),
    name: str(raw.name) || "Untitled session",
    createdAt: num(raw.createdAt, Date.now()),
    entries: compact(list(raw.entries).map(normalizeLog)),
  };
}

export function normalizeList<T>(v: unknown, fn: (raw: unknown) => T | null): T[] {
  return compact(list(v).map(fn));
}
