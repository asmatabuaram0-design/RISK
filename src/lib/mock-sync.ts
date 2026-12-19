"use client";

import { useSyncExternalStore } from "react";
import { getState } from "./store";

/**
 * Mock endpoints live in localStorage (the source of truth) and are published
 * to the server so that their URLs answer real HTTP requests from any client.
 */

export type SyncStatus = "idle" | "syncing" | "live" | "error";
interface SyncState {
  status: SyncStatus;
  error: string;
}

let syncState: SyncState = { status: "idle", error: "" };
const IDLE: SyncState = { status: "idle", error: "" };
const listeners = new Set<() => void>();

function set(next: SyncState): void {
  syncState = next;
  listeners.forEach((listener) => listener());
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => syncState,
    () => IDLE,
  );
}

async function doPublish(): Promise<boolean> {
  const { identity, mocks } = getState();
  if (!identity.workspaceId) return false;
  set({ status: "syncing", error: "" });
  try {
    const response = await fetch("/api/mocks/sync", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceId: identity.workspaceId,
        workspaceKey: identity.workspaceKey,
        mocks: mocks
          .filter((m) => m.enabled)
          .map((m) => ({
            method: m.method,
            path: m.path,
            status: m.status,
            contentType: m.contentType,
            headers: m.headers.filter((h) => h.enabled && h.key.trim()).map((h) => ({ key: h.key.trim(), value: h.value })),
            body: m.body,
            delayMs: m.delayMs,
          })),
      }),
    });
    if (!response.ok) {
      let message = `Publishing failed (HTTP ${response.status}).`;
      try {
        const data = (await response.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        /* keep the generic message */
      }
      set({ status: "error", error: message });
      return false;
    }
    set({ status: "live", error: "" });
    return true;
  } catch {
    set({ status: "error", error: "Could not reach the mock server. Your mocks are saved locally and will publish on retry." });
    return false;
  }
}

let chain: Promise<boolean> = Promise.resolve(true);

/** Publishes the current mocks. Calls are serialised so the last one always wins. */
export function publishMocks(): Promise<boolean> {
  chain = chain.then(doPublish, doPublish);
  return chain;
}
