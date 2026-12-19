import { pool } from "@/db";

/**
 * Creates the tables from src/db/schema.ts if they are missing, so a fresh
 * database works without a separate migration step. Runs once per process.
 */
let ready: Promise<void> | null = null;

const STATEMENTS = `
CREATE TABLE IF NOT EXISTS mock_workspaces (
  id text PRIMARY KEY,
  key_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mock_endpoints (
  id serial PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES mock_workspaces(id) ON DELETE CASCADE,
  method text NOT NULL,
  path text NOT NULL,
  status integer NOT NULL DEFAULT 200,
  content_type text NOT NULL DEFAULT 'application/json',
  headers jsonb NOT NULL DEFAULT '[]'::jsonb,
  body text NOT NULL DEFAULT '',
  delay_ms integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mock_endpoints_workspace_idx ON mock_endpoints (workspace_id);
CREATE TABLE IF NOT EXISTS telemetry_events (
  id serial PRIMARY KEY,
  event text NOT NULL,
  device_id text,
  user_id text,
  event_date text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS desktop_auth_codes (
  code text PRIMARY KEY,
  uid text NOT NULL,
  state text,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
`;

export function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = pool
      .query(STATEMENTS)
      .then(() => undefined)
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  return ready;
}
