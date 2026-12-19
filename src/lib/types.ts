export const APP_TITLE = "Risk - Free HTTP Interceptor & Mocking Tool for Web & Mobile Apps";
export const APP_DESCRIPTION =
  "Risk is a free HTTP interceptor, API client and mock server. Redirect requests, modify headers and bodies, delay or block calls, and mock APIs — with no limits.";
export const PRICING_DESCRIPTION =
  "Risk is 100% Free Forever: $0/month, unlimited rules, unlimited mocks, unlimited team members, and every Pro and Enterprise feature unlocked by default.";

export const CLIENT_METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"] as const;
export const MOCK_METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH"] as const;
export const MOCK_STATUS_PRESETS = [200, 201, 400, 401, 404, 500] as const;
export const MAX_MOCK_DELAY_MS = 30000;
export const MAX_RULE_DELAY_MS = 60000;

export interface KV {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

/* ───────────── Rules ───────────── */

export type RuleType = "redirect" | "headers" | "body" | "delay" | "script" | "block" | "query";
export const RULE_TYPES: RuleType[] = ["redirect", "headers", "body", "delay", "script", "block", "query"];

export type ConditionTarget = "url" | "host" | "path";
export type ConditionOperator = "equals" | "contains" | "wildcard" | "regex";

export interface RuleCondition {
  target: ConditionTarget;
  operator: ConditionOperator;
  value: string;
}

export interface HeaderMod {
  id: string;
  target: "request" | "response";
  op: "add" | "override" | "remove";
  name: string;
  value: string;
}

export interface ScriptSnippet {
  id: string;
  language: "js" | "css";
  when: "before" | "after";
  code: string;
}

export interface QueryParamMod {
  id: string;
  op: "add" | "override" | "remove";
  name: string;
  value: string;
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  type: RuleType;
  enabled: boolean;
  groupId: string | null;
  condition: RuleCondition;
  createdAt: number;
  updatedAt: number;
  /** redirect */
  destination: string;
  /** headers */
  headerMods: HeaderMod[];
  /** body */
  bodyTarget: "request" | "response";
  bodyMode: "replace" | "merge" | "find_replace" | "programmatic";
  bodyValue: string;
  bodyFind: string;
  bodyReplace: string;
  bodyScript: string;
  /** query */
  queryParamMods: QueryParamMod[];
  /** delay */
  delayMs: number;
  /** script */
  snippets: ScriptSnippet[];
}

export interface RuleGroup {
  id: string;
  name: string;
  enabled: boolean;
  collapsed: boolean;
}

export interface AppliedRule {
  id: string;
  name: string;
  type: RuleType;
  detail: string;
}

/* ───────────── Mocks ───────────── */

export interface MockEndpoint {
  id: string;
  name: string;
  method: string;
  path: string;
  status: number;
  contentType: string;
  headers: KV[];
  body: string;
  delayMs: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

/* ───────────── API client ───────────── */

export type AuthType = "none" | "bearer" | "basic" | "apikey";
export interface AuthConfig {
  type: AuthType;
  token: string;
  username: string;
  password: string;
  keyName: string;
  keyValue: string;
  keyIn: "header" | "query";
}

export type BodyType = "none" | "json" | "form" | "raw";

export interface ApiRequest {
  id: string;
  name: string;
  method: string;
  url: string;
  params: KV[];
  headers: KV[];
  auth: AuthConfig;
  bodyType: BodyType;
  bodyJson: string;
  bodyRaw: string;
  bodyRawType: string;
  bodyForm: KV[];
}

export interface Collection {
  id: string;
  name: string;
  createdAt: number;
  requests: ApiRequest[];
}

export interface Draft {
  request: ApiRequest;
  /** Where this draft was loaded from / saved to, if anywhere. */
  collectionId: string | null;
  savedId: string | null;
}

/* ───────────── Logs & sessions ───────────── */

export type LogSource = "api-client" | "simulator" | "mock-test";
export type LogOutcome = "ok" | "blocked" | "error";

export interface LogEntry {
  id: string;
  ts: number;
  source: LogSource;
  method: string;
  url: string;
  finalUrl: string;
  outcome: LogOutcome;
  status: number;
  statusText: string;
  timeMs: number;
  size: number;
  transport: "direct" | "proxy" | "none";
  applied: AppliedRule[];
  reqHeaders: Record<string, string>;
  reqBody: string;
  resHeaders: Record<string, string>;
  resBody: string;
  resBodyTruncated: boolean;
  error: string;
}

export interface SavedSession {
  id: string;
  name: string;
  createdAt: number;
  entries: LogEntry[];
}

/* ───────────── Settings ───────────── */

export type TransportMode = "auto" | "proxy" | "direct";
export interface Settings {
  recording: boolean;
  transport: TransportMode;
}

export interface Identity {
  /** localStorage: __risk_deviceId */
  deviceId: string;
  /** localStorage: __risk_uid ("" when signed out) */
  uid: string;
  /** localStorage: dataCollectionStatus */
  dataCollectionStatus: "enabled" | "disabled";
  /** Public namespace of this browser's live mock URLs. */
  workspaceId: string;
  /** Secret that authorises publishing mocks to the workspace. */
  workspaceKey: string;
}

export const RULE_META: Record<RuleType, { label: string; short: string; blurb: string }> = {
  redirect: {
    label: "Redirect Request",
    short: "Redirect",
    blurb: "Send matching URLs to a different URL — swap prod for staging, or an API for a mock.",
  },
  headers: {
    label: "Modify Headers",
    short: "Headers",
    blurb: "Add, override or remove request and response headers, like CORS or Authorization.",
  },
  body: {
    label: "Modify Request/Response Body",
    short: "Body",
    blurb: "Replace a JSON or text payload, or merge fields into the original JSON.",
  },
  delay: {
    label: "Delay Request",
    short: "Delay",
    blurb: "Add latency in milliseconds to see how your app behaves on a slow network.",
  },
  script: {
    label: "Insert Custom Scripts",
    short: "Script",
    blurb: "Inject JavaScript or CSS snippets into matching HTML pages.",
  },
  block: {
    label: "Cancel/Block Request",
    short: "Block",
    blurb: "Stop matching requests before they leave — trackers, ads or flaky API calls.",
  },
  query: {
    label: "Modify Query Params",
    short: "Query",
    blurb: "Add, override or remove URL query parameters before a request is sent.",
  },
};
