import { index, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

/**
 * A mock workspace is the namespace behind a live mock URL
 * (/api/mock/<workspaceId>/...). The id is public (it is part of the URL),
 * so writes are protected by a separate secret whose hash is stored here.
 */
export const mockWorkspaces = pgTable("mock_workspaces", {
  id: text("id").primaryKey(),
  keyHash: text("key_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mockEndpoints = pgTable(
  "mock_endpoints",
  {
    id: serial("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => mockWorkspaces.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    path: text("path").notNull(),
    status: integer("status").notNull().default(200),
    contentType: text("content_type").notNull().default("application/json"),
    headers: jsonb("headers").$type<{ key: string; value: string }[]>().notNull().default([]),
    body: text("body").notNull().default(""),
    delayMs: integer("delay_ms").notNull().default(0),
  },
  (t) => [index("mock_endpoints_workspace_idx").on(t.workspaceId)],
);

/** Telemetry sink. The only event Risk ever sends is `extension_uninstalled`. */
export const telemetryEvents = pgTable("telemetry_events", {
  id: serial("id").primaryKey(),
  event: text("event").notNull(),
  deviceId: text("device_id"),
  userId: text("user_id"),
  eventDate: text("event_date").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One-time codes handed to the desktop app by the /auth/desktop bridge. */
export const desktopAuthCodes = pgTable("desktop_auth_codes", {
  code: text("code").primaryKey(),
  uid: text("uid").notNull(),
  state: text("state"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});
