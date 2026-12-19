import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { telemetryEvents } from "@/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Receives navigator.sendBeacon() payloads. The only event Risk sends is
 * `extension_uninstalled` (from /goodbye/), and only while
 * localStorage.dataCollectionStatus is not "disabled".
 */

const EVENTS = new Set(["extension_uninstalled"]);
const short = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= 128 ? value : null;

export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4096) return new Response(null, { status: 413 });
    payload = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const event = short(payload?.event);
  const date = short(payload?.date);
  if (!event || !EVENTS.has(event) || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return new Response(null, { status: 400 });
  }
  try {
    await ensureSchema();
    await db.insert(telemetryEvents).values({
      event,
      deviceId: short(payload.device_id),
      userId: short(payload.user_id),
      eventDate: date,
    });
  } catch (error) {
    console.error("telemetry insert failed", error);
    return new Response(null, { status: 500 });
  }
  return new Response(null, { status: 204 });
}
