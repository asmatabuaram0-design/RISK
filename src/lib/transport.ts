"use client";

import { activeRules, applyRequestRules, applyResponseRules, getHeader, removeHeader } from "./engine";
import { publishMocks } from "./mock-sync";
import { SIMULATED_TRAFFIC } from "./samples";
import { LOG_BODY_LIMIT, addLog, getState, patchSettings } from "./store";
import type { AppliedRule, LogEntry, LogOutcome, LogSource } from "./types";
import { base64ToBytes, byteLength, randomId, sleep } from "./utils";

export interface SendInput {
  method: string;
  url: string;
  headers: Record<string, string>;
  /** Text body, or null for none. */
  body: string | null;
  /** multipart/form-data fields; takes precedence over `body` unless a rule rewrites the body. */
  form?: Array<{ key: string; value: string }> | null;
  source: LogSource;
  /** Mock tests bypass rules so they show exactly what the mock returns. */
  applyRules?: boolean;
  signal?: AbortSignal;
}

export interface SendResult {
  outcome: LogOutcome;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  isBinary: boolean;
  truncated: boolean;
  size: number;
  timeMs: number;
  finalUrl: string;
  transport: "direct" | "proxy" | "none";
  applied: AppliedRule[];
  warnings: string[];
  error: string;
}

const BROWSER_FORBIDDEN = new Set([
  "accept-charset",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method",
  "connection",
  "content-length",
  "cookie",
  "date",
  "dnt",
  "expect",
  "host",
  "keep-alive",
  "origin",
  "referer",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "user-agent",
  "via",
]);

function isLocalHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "[::1]" ||
    /^127\./.test(hostname) ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  );
}

/** Same-origin requests always go direct. Otherwise "auto" proxies public hosts and goes direct for local ones. */
export function chooseTransport(url: string): "direct" | "proxy" {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "direct";
  }
  if (parsed.origin === window.location.origin) return "direct";
  const mode = getState().settings.transport;
  if (mode !== "auto") return mode;
  return isLocalHost(parsed.hostname) ? "direct" : "proxy";
}

interface WireResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  bytes: Uint8Array;
  truncated: boolean;
  finalUrl: string;
}

function decode(bytes: Uint8Array): { text: string; isBinary: boolean } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), isBinary: false };
  } catch {
    return { text: "", isBinary: true };
  }
}

async function sendDirect(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: string | null,
  form: Array<{ key: string; value: string }> | null,
  signal?: AbortSignal,
): Promise<WireResponse> {
  const init: RequestInit = { method, signal, redirect: "follow", credentials: "omit", cache: "no-store" };
  const sendHeaders = { ...headers };
  if (method !== "GET" && method !== "HEAD") {
    if (form) {
      const data = new FormData();
      form.forEach((field) => data.append(field.key, field.value));
      init.body = data;
      removeHeader(sendHeaders, "content-type"); // the browser adds the multipart boundary
    } else if (body !== null) {
      init.body = body;
    }
  }
  init.headers = sendHeaders;
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error(
      "The browser could not complete this request. The server may be unreachable, or it does not allow cross-origin requests from this page. Switching Transport to \u201cServer proxy\u201d in Settings avoids CORS.",
    );
  }
  const responseHeaders: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  return {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders,
    bytes,
    truncated: false,
    finalUrl: response.url || url,
  };
}

async function sendViaProxy(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: string | null,
  form: Array<{ key: string; value: string }> | null,
  signal?: AbortSignal,
): Promise<WireResponse> {
  let response: Response;
  try {
    response = await fetch("/api/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method, url, headers, body: form ? null : body, form }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("Could not reach the Risk proxy. Check your connection and try again.");
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`The Risk proxy returned an unexpected response (HTTP ${response.status}).`);
  }
  const data = payload as {
    ok?: boolean;
    error?: string;
    status?: number;
    statusText?: string;
    headers?: Array<[string, string]>;
    bodyBase64?: string;
    truncated?: boolean;
    finalUrl?: string;
  };
  if (!data.ok) throw new Error(data.error || `The Risk proxy failed (HTTP ${response.status}).`);
  const responseHeaders: Record<string, string> = {};
  for (const [key, value] of data.headers ?? []) {
    responseHeaders[key] = key in responseHeaders ? `${responseHeaders[key]}, ${value}` : value;
  }
  return {
    status: data.status ?? 0,
    statusText: data.statusText ?? "",
    headers: responseHeaders,
    bytes: base64ToBytes(data.bodyBase64 ?? ""),
    truncated: !!data.truncated,
    finalUrl: data.finalUrl || url,
  };
}

function clip(text: string): { text: string; truncated: boolean } {
  return text.length > LOG_BODY_LIMIT ? { text: text.slice(0, LOG_BODY_LIMIT), truncated: true } : { text, truncated: false };
}

function record(input: SendInput, sent: { headers: Record<string, string>; body: string }, result: SendResult): void {
  const clipped = clip(result.isBinary ? "" : result.body);
  const entry: LogEntry = {
    id: randomId(12),
    ts: Date.now() - Math.round(result.timeMs),
    source: input.source,
    method: input.method,
    url: input.url,
    finalUrl: result.finalUrl,
    outcome: result.outcome,
    status: result.status,
    statusText: result.statusText,
    timeMs: Math.round(result.timeMs),
    size: result.size,
    transport: result.transport,
    applied: result.applied,
    reqHeaders: sent.headers,
    reqBody: clip(sent.body).text,
    resHeaders: result.headers,
    resBody: clipped.text,
    resBodyTruncated: clipped.truncated || result.truncated,
    error: result.error,
  };
  addLog(entry);
}

export async function sendRequest(input: SendInput): Promise<SendResult> {
  const started = performance.now();
  const current = getState();
  const rules = input.applyRules === false ? [] : activeRules(current.rules, current.groups);
  const warnings: string[] = [];
  const form = input.form && input.form.length ? input.form : null;

  const stage = applyRequestRules(rules, {
    method: input.method,
    url: input.url,
    headers: input.headers,
    body: form ? null : input.body,
  });
  const sendForm = stage.bodyChanged ? null : form;
  const sentBody = sendForm ? sendForm.map((f) => `${f.key}=${f.value}`).join("\n") : (stage.body ?? "");
  const sent = { headers: stage.headers, body: sentBody };

  const base: SendResult = {
    outcome: "ok",
    status: 0,
    statusText: "",
    headers: {},
    body: "",
    isBinary: false,
    truncated: false,
    size: 0,
    timeMs: 0,
    finalUrl: stage.url,
    transport: "none",
    applied: stage.applied,
    warnings,
    error: "",
  };

  if (stage.blocked) {
    const result: SendResult = {
      ...base,
      outcome: "blocked",
      statusText: "Blocked by Risk",
      timeMs: performance.now() - started,
    };
    record(input, sent, result);
    return result;
  }

  try {
    if (stage.delayMs > 0) await sleep(stage.delayMs, input.signal);

    const transport = chooseTransport(stage.url);
    base.transport = transport;
    if (transport === "direct") {
      const dropped = Object.keys(stage.headers).filter((name) => {
        const lower = name.toLowerCase();
        return BROWSER_FORBIDDEN.has(lower) || lower.startsWith("proxy-") || lower.startsWith("sec-");
      });
      if (dropped.length) {
        warnings.push(`Sent directly from the browser, which does not allow setting: ${dropped.join(", ")}.`);
      }
    }
    if ((input.method === "GET" || input.method === "HEAD") && (sendForm || (stage.body ?? "") !== "")) {
      warnings.push(`${input.method} requests cannot carry a body, so the body was not sent.`);
    }

    const wire =
      transport === "direct"
        ? await sendDirect(input.method, stage.url, stage.headers, stage.body, sendForm, input.signal)
        : await sendViaProxy(input.method, stage.url, stage.headers, stage.body, sendForm, input.signal);

    const decoded = decode(wire.bytes);
    const after = applyResponseRules(rules, input.url, {
      headers: wire.headers,
      body: decoded.text,
      isBinary: decoded.isBinary,
    });
    const isBinary = decoded.isBinary && !after.bodyChanged;
    const result: SendResult = {
      ...base,
      status: wire.status,
      statusText: wire.statusText,
      headers: after.headers,
      body: after.body,
      isBinary,
      truncated: wire.truncated,
      size: after.bodyChanged ? byteLength(after.body) : wire.bytes.length,
      timeMs: performance.now() - started,
      finalUrl: stage.url,
      applied: [...stage.applied, ...after.applied],
    };
    if (isBinary && !getHeader(result.headers, "content-type")) warnings.push("The response is binary and has no content type.");
    record(input, sent, result);
    return result;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    const result: SendResult = {
      ...base,
      outcome: "error",
      statusText: "Request failed",
      timeMs: performance.now() - started,
      error: error instanceof Error ? error.message : "The request failed.",
    };
    record(input, sent, result);
    return result;
  }
}

/**
 * Replays a short storefront checkout flow through the rules engine. These are
 * real requests: with the sample rules on they are redirected to this
 * browser's live mock endpoints, modified, delayed or blocked.
 */
export async function simulateTraffic(onProgress?: (done: number, total: number) => void): Promise<void> {
  if (!getState().settings.recording) patchSettings({ recording: true });
  await publishMocks();
  const total = SIMULATED_TRAFFIC.length;
  for (let i = 0; i < total; i += 1) {
    const item = SIMULATED_TRAFFIC[i];
    onProgress?.(i, total);
    await sendRequest({
      method: item.method,
      url: item.url,
      headers: { ...(item.headers ?? {}) },
      body: item.body ?? null,
      source: "simulator",
    });
    await sleep(120);
  }
  onProgress?.(total, total);
}
