import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { mockEndpoints } from "@/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** The live mock server: answers /api/mock/<workspaceId>/<path> with whatever the workspace published. */

type Context = { params: Promise<{ workspace: string; path?: string[] }> };

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, DELETE, PATCH, OPTIONS",
  "access-control-allow-headers": "*",
  "access-control-expose-headers": "*",
};

function json(status: number, body: unknown, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...CORS_HEADERS, "cache-control": "no-store", ...extra } });
}

/** Returns the number of :param segments used (lower is more specific), or -1 when the path does not match. */
function matchPath(pattern: string, path: string): number {
  const a = pattern.split("/").filter(Boolean);
  const b = path.split("/").filter(Boolean);
  if (a.length !== b.length) return -1;
  let params = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].startsWith(":") && a[i].length > 1) params += 1;
    else if (a[i] !== b[i]) return -1;
  }
  return params;
}

async function handle(request: Request, context: Context): Promise<Response> {
  const { workspace, path } = await context.params;
  const requestPath = `/${(path ?? []).join("/")}`;
  const method = request.method.toUpperCase();

  if (!/^[a-z0-9]{8,40}$/.test(workspace)) {
    return json(404, { error: "unknown_workspace", message: "This mock workspace does not exist." });
  }

  let rows: (typeof mockEndpoints.$inferSelect)[];
  try {
    await ensureSchema();
    rows = await db.select().from(mockEndpoints).where(eq(mockEndpoints.workspaceId, workspace));
  } catch (error) {
    console.error("mock lookup failed", error);
    return json(503, { error: "mock_server_unavailable", message: "The mock server is temporarily unavailable." });
  }

  const candidates = rows
    .map((row) => ({ row, score: matchPath(row.path, requestPath) }))
    .filter((entry) => entry.score >= 0)
    .sort((x, y) => x.score - y.score || x.row.id - y.row.id);

  const lookupMethod = method === "HEAD" ? "GET" : method;
  const hit = candidates.find((entry) => entry.row.method === lookupMethod)?.row;

  if (!hit) {
    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...CORS_HEADERS, "access-control-max-age": "600" } });
    }
    if (candidates.length) {
      const allow = [...new Set(candidates.map((entry) => entry.row.method))].join(", ");
      return json(
        405,
        { error: "method_not_allowed", message: `${requestPath} is mocked for ${allow}, not ${method}.` },
        { allow },
      );
    }
    return json(404, {
      error: "mock_not_found",
      message: `No enabled mock endpoint matches ${method} ${requestPath}. Create one in Risk under Mock Server.`,
    });
  }

  if (hit.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(hit.delayMs, 30000)));

  const headers = new Headers({
    ...CORS_HEADERS,
    "cache-control": "no-store",
    "content-type": hit.contentType,
    "x-powered-by": "Risk Mock Server",
  });
  for (const header of hit.headers ?? []) {
    try {
      headers.set(header.key, header.value);
    } catch {
      /* skip header names/values the HTTP layer rejects */
    }
  }

  const status = Math.min(599, Math.max(200, hit.status));
  const bodyless = method === "HEAD" || status === 204 || status === 205 || status === 304;
  return new Response(bodyless ? null : hit.body, { status, headers });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
export const PATCH = handle;
export const OPTIONS = handle;
export const HEAD = handle;
