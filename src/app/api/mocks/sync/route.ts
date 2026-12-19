import { createHash, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { mockEndpoints, mockWorkspaces } from "@/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Publishes a browser's mock endpoints so /api/mock/<workspaceId>/... serves
 * them. The workspace id is public (it is in the URL); the workspace key is a
 * secret known only to the browser that created the workspace, so nobody who
 * merely knows a mock URL can change what it returns.
 */

const METHODS = new Set(["GET", "POST", "PUT", "DELETE", "PATCH"]);
// Technical guard for a single publish request, not a plan limit.
const MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;

function bad(error: string, status = 400) {
  return Response.json({ ok: false, error }, { status });
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

interface CleanMock {
  method: string;
  path: string;
  status: number;
  contentType: string;
  headers: { key: string; value: string }[];
  body: string;
  delayMs: number;
}

function cleanMock(raw: unknown): CleanMock | null {
  if (typeof raw !== "object" || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const method = typeof item.method === "string" ? item.method.toUpperCase() : "";
  const path = typeof item.path === "string" ? item.path : "";
  if (!METHODS.has(method) || !path.startsWith("/") || path.length > 2000) return null;
  const status = typeof item.status === "number" ? Math.round(item.status) : 200;
  const delayMs = typeof item.delayMs === "number" ? Math.round(item.delayMs) : 0;
  const headers = Array.isArray(item.headers)
    ? item.headers
        .filter(
          (h): h is { key: string; value: string } =>
            typeof h === "object" && h !== null && typeof h.key === "string" && typeof h.value === "string" && h.key.trim() !== "",
        )
        .map((h) => ({ key: h.key.trim(), value: h.value }))
    : [];
  return {
    method,
    path,
    status: Math.min(599, Math.max(200, status)),
    contentType: typeof item.contentType === "string" && item.contentType ? item.contentType : "application/json",
    headers,
    body: typeof item.body === "string" ? item.body : "",
    delayMs: Math.min(30000, Math.max(0, delayMs)),
  };
}

export async function PUT(request: Request) {
  const text = await request.text();
  if (text.length > MAX_PAYLOAD_BYTES) {
    return bad("These mocks are too large to publish in one request (8 MB). Shrink the largest response bodies.", 413);
  }
  let payload: { workspaceId?: unknown; workspaceKey?: unknown; mocks?: unknown };
  try {
    payload = JSON.parse(text);
  } catch {
    return bad("Invalid request body.");
  }
  const workspaceId = typeof payload.workspaceId === "string" ? payload.workspaceId : "";
  const workspaceKey = typeof payload.workspaceKey === "string" ? payload.workspaceKey : "";
  if (!/^[a-z0-9]{8,40}$/.test(workspaceId) || workspaceKey.length < 16 || workspaceKey.length > 200) {
    return bad("Invalid workspace credentials.");
  }
  if (!Array.isArray(payload.mocks)) return bad("Invalid mocks list.");
  const mocks = payload.mocks.map(cleanMock).filter((m): m is CleanMock => m !== null);

  try {
    await ensureSchema();
    const keyHash = sha256(workspaceKey);
    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(mockWorkspaces).where(eq(mockWorkspaces.id, workspaceId)).limit(1);
      if (existing) {
        const stored = Buffer.from(existing.keyHash, "hex");
        if (stored.length !== keyHash.length || !timingSafeEqual(stored, keyHash)) return "forbidden" as const;
        await tx.update(mockWorkspaces).set({ updatedAt: new Date() }).where(eq(mockWorkspaces.id, workspaceId));
      } else {
        await tx.insert(mockWorkspaces).values({ id: workspaceId, keyHash: keyHash.toString("hex") });
      }
      await tx.delete(mockEndpoints).where(eq(mockEndpoints.workspaceId, workspaceId));
      if (mocks.length) {
        await tx.insert(mockEndpoints).values(mocks.map((m) => ({ ...m, workspaceId })));
      }
      return "ok" as const;
    });
    if (outcome === "forbidden") return bad("This workspace belongs to another browser.", 403);
    return Response.json({ ok: true, published: mocks.length });
  } catch (error) {
    console.error("mock sync failed", error);
    return bad("The mock server could not save your endpoints. Try again in a moment.", 500);
  }
}
