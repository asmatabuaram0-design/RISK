import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { desktopAuthCodes } from "@/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Desktop app / extension auth bridge.
 *  POST { uid, state? }  → issues a one-time code (valid 5 minutes) that the
 *                          /auth/desktop page hands to the desktop app.
 *  GET  ?code=…          → the desktop app exchanges the code, once, for the uid.
 */

const CODE_TTL_MS = 5 * 60 * 1000;

export async function POST(request: Request) {
  let payload: { uid?: unknown; state?: unknown };
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const uid = typeof payload.uid === "string" ? payload.uid : "";
  const state = typeof payload.state === "string" && payload.state.length <= 200 ? payload.state : null;
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(uid)) {
    return Response.json({ ok: false, error: "Invalid user id." }, { status: 400 });
  }
  try {
    await ensureSchema();
    const code = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await db.insert(desktopAuthCodes).values({ code, uid, state, expiresAt });
    // Opportunistic clean-up of codes that expired more than a day ago.
    await db.delete(desktopAuthCodes).where(lt(desktopAuthCodes.expiresAt, new Date(Date.now() - 86_400_000)));
    return Response.json({ ok: true, code, expiresAt: expiresAt.toISOString() });
  } catch (error) {
    console.error("desktop auth code failed", error);
    return Response.json({ ok: false, error: "Sign-in is temporarily unavailable." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code") ?? "";
  if (!code || code.length > 100) {
    return Response.json({ ok: false, error: "invalid_or_expired_code" }, { status: 400 });
  }
  try {
    await ensureSchema();
    const [row] = await db
      .update(desktopAuthCodes)
      .set({ usedAt: new Date() })
      .where(and(eq(desktopAuthCodes.code, code), isNull(desktopAuthCodes.usedAt), gt(desktopAuthCodes.expiresAt, new Date())))
      .returning({ uid: desktopAuthCodes.uid, state: desktopAuthCodes.state });
    if (!row) return Response.json({ ok: false, error: "invalid_or_expired_code" }, { status: 400 });
    return Response.json({ ok: true, uid: row.uid, state: row.state }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("desktop auth exchange failed", error);
    return Response.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
