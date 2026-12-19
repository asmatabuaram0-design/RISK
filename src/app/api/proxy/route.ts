import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Sends an HTTP request on behalf of the API client so that the browser's
 * CORS rules do not apply. Guard rails:
 *  - only same-origin pages may call it (it is not an open CORS endpoint),
 *  - private / loopback / link-local targets are refused (SSRF), on every
 *    redirect hop, unless RISK_PROXY_ALLOW_PRIVATE=true (self-hosting),
 *  - upstream calls time out after 30 s and responses are capped at 10 MB.
 */

const METHODS = new Set(["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"]);
const HOP_BY_HOP = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "keep-alive",
  "upgrade",
  "expect",
  "te",
  "trailer",
  "proxy-authorization",
  "proxy-connection",
]);
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;

function fail(error: string, status = 200) {
  return Response.json({ ok: false, error }, { status });
}

function isPrivateV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) return isPrivateV4(address);
  const ip = address.toLowerCase();
  if (ip === "::" || ip === "::1") return true;
  if (ip.startsWith("::ffff:")) {
    const tail = ip.slice(7);
    return isIP(tail) === 4 ? isPrivateV4(tail) : true;
  }
  return /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || ip.startsWith("64:ff9b:");
}

async function assertAllowedTarget(url: URL): Promise<string | null> {
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Only http:// and https:// URLs can be requested.";
  if (process.env.RISK_PROXY_ALLOW_PRIVATE === "true") return null;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const privateMessage = `${url.hostname} is a private or local address, which the server proxy will not call. Set Transport to \u201cBrowser\u201d in Settings to reach services on your own machine or network.`;
  if (isIP(hostname)) return isPrivateAddress(hostname) ? privateMessage : null;
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return privateMessage;
  try {
    const addresses = await lookup(hostname, { all: true });
    if (!addresses.length) return `Could not resolve host ${url.hostname}.`;
    if (addresses.some((entry) => isPrivateAddress(entry.address))) return privateMessage;
    return null;
  } catch {
    return `Could not resolve host ${url.hostname}. Check the URL for typos.`;
  }
}

function describeFetchError(error: unknown, url: URL): string {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return `No response from ${url.hostname} after ${TIMEOUT_MS / 1000} seconds.`;
  }
  const cause = error instanceof Error ? (error.cause as { code?: string; message?: string } | undefined) : undefined;
  switch (cause?.code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return `Could not resolve host ${url.hostname}. Check the URL for typos.`;
    case "ECONNREFUSED":
      return `${url.host} refused the connection.`;
    case "ECONNRESET":
    case "UND_ERR_SOCKET":
      return `${url.host} closed the connection before responding.`;
    case "UND_ERR_CONNECT_TIMEOUT":
      return `Timed out while connecting to ${url.host}.`;
    default:
      break;
  }
  if (cause?.code && /CERT|SSL|TLS/.test(cause.code)) return `TLS error for ${url.host}: ${cause.message ?? cause.code}.`;
  return `The request to ${url.host} failed${cause?.message ? `: ${cause.message}` : "."}`;
}

function isSameOriginCaller(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  if (!origin) return true; // not a browser cross-site call
  try {
    const originHost = new URL(origin).host;
    return originHost === request.headers.get("host") || originHost === request.headers.get("x-forwarded-host");
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!isSameOriginCaller(request)) return fail("The Risk proxy only accepts requests from the Risk app.", 403);

  let payload: {
    url?: unknown;
    method?: unknown;
    headers?: unknown;
    body?: unknown;
    form?: unknown;
  };
  try {
    payload = await request.json();
  } catch {
    return fail("Invalid proxy request.", 400);
  }

  const method = typeof payload.method === "string" ? payload.method.toUpperCase() : "GET";
  if (!METHODS.has(method)) return fail(`Unsupported HTTP method: ${method}.`, 400);

  let target: URL;
  try {
    target = new URL(typeof payload.url === "string" ? payload.url.trim() : "");
  } catch {
    return fail("That URL is not valid. Include the protocol, for example https://api.example.com/users.");
  }

  const headers = new Headers();
  if (payload.headers && typeof payload.headers === "object") {
    for (const [name, value] of Object.entries(payload.headers as Record<string, unknown>)) {
      if (typeof value !== "string" || HOP_BY_HOP.has(name.toLowerCase())) continue;
      try {
        headers.set(name, value);
      } catch {
        return fail(`"${name}" is not a valid header name or its value contains invalid characters.`);
      }
    }
  }
  if (!headers.has("user-agent")) headers.set("user-agent", "Risk-API-Client/1.0");
  if (!headers.has("accept")) headers.set("accept", "*/*");

  let body: BodyInit | undefined;
  if (method !== "GET" && method !== "HEAD") {
    if (Array.isArray(payload.form)) {
      const form = new FormData();
      for (const field of payload.form as Array<{ key?: unknown; value?: unknown }>) {
        if (field && typeof field.key === "string") form.append(field.key, typeof field.value === "string" ? field.value : "");
      }
      body = form;
      headers.delete("content-type"); // fetch sets the multipart boundary
    } else if (typeof payload.body === "string") {
      body = payload.body;
    }
  }

  let currentUrl = target;
  let currentMethod = method;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const refusal = await assertAllowedTarget(currentUrl);
      if (refusal) return fail(refusal);

      const upstream = await fetch(currentUrl, {
        method: currentMethod,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      const location = upstream.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(upstream.status) && location && hop < MAX_REDIRECTS) {
        await upstream.body?.cancel().catch(() => undefined);
        let next: URL;
        try {
          next = new URL(location, currentUrl);
        } catch {
          return fail(`${currentUrl.host} redirected to an invalid URL.`);
        }
        if (upstream.status === 303 || ((upstream.status === 301 || upstream.status === 302) && currentMethod === "POST")) {
          currentMethod = "GET";
          body = undefined;
          headers.delete("content-type");
        }
        if (next.origin !== currentUrl.origin) headers.delete("authorization");
        currentUrl = next;
        continue;
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      let truncated = false;
      const reader = upstream.body?.getReader();
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (total + value.length > MAX_RESPONSE_BYTES) {
            chunks.push(value.subarray(0, MAX_RESPONSE_BYTES - total));
            total = MAX_RESPONSE_BYTES;
            truncated = true;
            await reader.cancel().catch(() => undefined);
            break;
          }
          chunks.push(value);
          total += value.length;
        }
      }

      return Response.json({
        ok: true,
        status: upstream.status,
        statusText: upstream.statusText,
        headers: [...upstream.headers.entries()],
        bodyBase64: Buffer.concat(chunks).toString("base64"),
        truncated,
        finalUrl: currentUrl.toString(),
      });
    }
    return fail(`Stopped after ${MAX_REDIRECTS} redirects.`);
  } catch (error) {
    return fail(describeFetchError(error, currentUrl));
  }
}
