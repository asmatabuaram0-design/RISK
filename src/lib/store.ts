"use client";

import { useSyncExternalStore } from "react";
import {
  newRequest,
  normalizeCollection,
  normalizeGroup,
  normalizeList,
  normalizeLog,
  normalizeMock,
  normalizeRequest,
  normalizeRule,
  normalizeSession,
} from "./normalize";
import { buildSamples } from "./samples";
import type {
  ApiRequest,
  Collection,
  Draft,
  Identity,
  LogEntry,
  MockEndpoint,
  Rule,
  RuleGroup,
  SavedSession,
  Settings,
} from "./types";
import { randomId, uuid } from "./utils";

export type ThemeChoice = "system" | "dark" | "light";

export interface State {
  /** false on the server and until localStorage has been read. */
  ready: boolean;
  rules: Rule[];
  groups: RuleGroup[];
  mocks: MockEndpoint[];
  collections: Collection[];
  draft: Draft;
  logs: LogEntry[];
  sessions: SavedSession[];
  settings: Settings;
  identity: Identity;
  theme: ThemeChoice;
}

export const MAX_LOGS = 300;
/** Bodies kept in the log are capped so the log cannot exhaust browser storage. */
export const LOG_BODY_LIMIT = 16 * 1024;

const K = {
  seeded: "risk.seeded",
  rules: "risk.rules",
  groups: "risk.groups",
  mocks: "risk.mocks",
  collections: "risk.collections",
  draft: "risk.apiDraft",
  logs: "risk.logs",
  sessions: "risk.sessions",
  settings: "risk.settings",
  workspace: "risk.workspace",
  theme: "risk.theme",
  deviceId: "__risk_deviceId",
  uid: "__risk_uid",
  dataCollection: "dataCollectionStatus",
} as const;

const EMPTY: State = {
  ready: false,
  rules: [],
  groups: [],
  mocks: [],
  collections: [],
  draft: { request: newRequest(), collectionId: null, savedId: null },
  logs: [],
  sessions: [],
  settings: { recording: true, transport: "auto" },
  identity: { deviceId: "", uid: "", dataCollectionStatus: "enabled", workspaceId: "", workspaceKey: "" },
  theme: "system",
};

/* ───────────── raw storage access ───────────── */

function getRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function reportStorageError(): void {
  window.dispatchEvent(new CustomEvent("risk:storage-error"));
}

function setRaw(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    reportStorageError();
    return false;
  }
}

function removeRaw(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* nothing to do */
  }
}

function getJson(key: string): unknown {
  const raw = getRaw(key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function persistLogs(logs: LogEntry[]): void {
  let attempt = logs;
  for (;;) {
    try {
      window.localStorage.setItem(K.logs, JSON.stringify(attempt));
      return;
    } catch {
      if (attempt.length <= 10) {
        reportStorageError();
        return;
      }
      attempt = attempt.slice(0, Math.floor(attempt.length / 2));
    }
  }
}

/* ───────────── loading ───────────── */

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function loadIdentity(): Identity {
  let deviceId = getRaw(K.deviceId) ?? "";
  if (!deviceId) {
    deviceId = uuid();
    setRaw(K.deviceId, deviceId);
  }
  const status = getRaw(K.dataCollection) === "disabled" ? "disabled" : "enabled";
  if (getRaw(K.dataCollection) === null) setRaw(K.dataCollection, status);

  const workspace = getJson(K.workspace);
  let workspaceId = isObj(workspace) && typeof workspace.id === "string" ? workspace.id : "";
  let workspaceKey = isObj(workspace) && typeof workspace.key === "string" ? workspace.key : "";
  if (!/^[a-z0-9]{8,40}$/.test(workspaceId) || workspaceKey.length < 16) {
    workspaceId = randomId(16);
    workspaceKey = randomId(40);
    setRaw(K.workspace, JSON.stringify({ id: workspaceId, key: workspaceKey }));
  }
  return { deviceId, uid: getRaw(K.uid) ?? "", dataCollectionStatus: status, workspaceId, workspaceKey };
}

export function mockBaseUrl(workspaceId: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/api/mock/${workspaceId}`;
}

function loadDraft(): Draft {
  const raw = getJson(K.draft);
  if (isObj(raw)) {
    const request = normalizeRequest(raw.request);
    if (request) {
      return {
        request,
        collectionId: typeof raw.collectionId === "string" ? raw.collectionId : null,
        savedId: typeof raw.savedId === "string" ? raw.savedId : null,
      };
    }
  }
  return { request: newRequest(), collectionId: null, savedId: null };
}

function load(): State {
  const identity = loadIdentity();
  const themeRaw = getRaw(K.theme);
  const theme: ThemeChoice = themeRaw === "dark" || themeRaw === "light" ? themeRaw : "system";
  const settingsRaw = getJson(K.settings);
  const settings: Settings = {
    recording: isObj(settingsRaw) && typeof settingsRaw.recording === "boolean" ? settingsRaw.recording : true,
    transport:
      isObj(settingsRaw) && (settingsRaw.transport === "proxy" || settingsRaw.transport === "direct")
        ? settingsRaw.transport
        : "auto",
  };

  if (getRaw(K.seeded) === null) {
    const samples = buildSamples(mockBaseUrl(identity.workspaceId));
    setRaw(K.rules, JSON.stringify(samples.rules));
    setRaw(K.groups, JSON.stringify(samples.groups));
    setRaw(K.mocks, JSON.stringify(samples.mocks));
    setRaw(K.collections, JSON.stringify(samples.collections));
    setRaw(K.draft, JSON.stringify(samples.draft));
    setRaw(K.seeded, new Date().toISOString());
    return { ...EMPTY, ...samples, ready: true, settings, identity, theme };
  }

  return {
    ready: true,
    rules: normalizeList(getJson(K.rules), normalizeRule),
    groups: normalizeList(getJson(K.groups), normalizeGroup),
    mocks: normalizeList(getJson(K.mocks), normalizeMock),
    collections: normalizeList(getJson(K.collections), normalizeCollection),
    draft: loadDraft(),
    logs: normalizeList(getJson(K.logs), normalizeLog),
    sessions: normalizeList(getJson(K.sessions), normalizeSession),
    settings,
    identity,
    theme,
  };
}

/* ───────────── store core ───────────── */

let state: State | null = null;
const listeners = new Set<() => void>();
let storageListenerAttached = false;

export function getState(): State {
  if (typeof window === "undefined") return EMPTY;
  if (!state) state = load();
  return state;
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageListenerAttached && typeof window !== "undefined") {
    storageListenerAttached = true;
    // Another tab changed something: re-read so both tabs stay in sync.
    window.addEventListener("storage", (event) => {
      if (event.key === null || event.key.startsWith("risk.") || event.key.startsWith("__risk_") || event.key === K.dataCollection) {
        state = load();
        applyTheme(state.theme);
        emit();
      }
    });
  }
  return () => listeners.delete(listener);
}

function persist(key: keyof State, next: State): void {
  switch (key) {
    case "rules":
      setRaw(K.rules, JSON.stringify(next.rules));
      break;
    case "groups":
      setRaw(K.groups, JSON.stringify(next.groups));
      break;
    case "mocks":
      setRaw(K.mocks, JSON.stringify(next.mocks));
      break;
    case "collections":
      setRaw(K.collections, JSON.stringify(next.collections));
      break;
    case "draft":
      setRaw(K.draft, JSON.stringify(next.draft));
      break;
    case "logs":
      persistLogs(next.logs);
      break;
    case "sessions":
      setRaw(K.sessions, JSON.stringify(next.sessions));
      break;
    case "settings":
      setRaw(K.settings, JSON.stringify(next.settings));
      break;
    case "identity":
      if (next.identity.uid) setRaw(K.uid, next.identity.uid);
      else removeRaw(K.uid);
      setRaw(K.dataCollection, next.identity.dataCollectionStatus);
      break;
    case "theme":
      if (next.theme === "system") removeRaw(K.theme);
      else setRaw(K.theme, next.theme);
      break;
    default:
      break;
  }
}

export function update(patch: Partial<Omit<State, "ready">>): void {
  const next: State = { ...getState(), ...patch };
  state = next;
  (Object.keys(patch) as Array<keyof State>).forEach((key) => persist(key, next));
  emit();
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(getState()),
    () => selector(EMPTY),
  );
}

/* ───────────── theme ───────────── */

export function resolveTheme(choice: ThemeChoice): "dark" | "light" {
  if (choice !== "system") return choice;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme(choice: ThemeChoice): void {
  document.documentElement.setAttribute("data-theme", resolveTheme(choice));
}

export function setTheme(choice: ThemeChoice): void {
  update({ theme: choice });
  applyTheme(choice);
}

/* ───────────── rules ───────────── */

export function saveRule(rule: Rule): void {
  const { rules } = getState();
  const stamped = { ...rule, updatedAt: Date.now() };
  const exists = rules.some((r) => r.id === rule.id);
  update({ rules: exists ? rules.map((r) => (r.id === rule.id ? stamped : r)) : [stamped, ...rules] });
}

export function patchRule(id: string, patch: Partial<Rule>): void {
  update({ rules: getState().rules.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: Date.now() } : r)) });
}

export function deleteRule(id: string): void {
  update({ rules: getState().rules.filter((r) => r.id !== id) });
}

export function duplicateRule(id: string): Rule | null {
  const { rules } = getState();
  const index = rules.findIndex((r) => r.id === id);
  if (index < 0) return null;
  const now = Date.now();
  const copy: Rule = { ...rules[index], id: randomId(12), name: `${rules[index].name} (copy)`, createdAt: now, updatedAt: now };
  update({ rules: [...rules.slice(0, index + 1), copy, ...rules.slice(index + 1)] });
  return copy;
}

export function addGroup(name: string): RuleGroup {
  const group: RuleGroup = { id: randomId(10), name: name.trim() || "Untitled group", enabled: true, collapsed: false };
  update({ groups: [...getState().groups, group] });
  return group;
}

export function patchGroup(id: string, patch: Partial<RuleGroup>): void {
  update({ groups: getState().groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
}

/** Deleting a group keeps its rules and moves them to "Ungrouped". */
export function deleteGroup(id: string): void {
  const current = getState();
  update({
    groups: current.groups.filter((g) => g.id !== id),
    rules: current.rules.map((r) => (r.groupId === id ? { ...r, groupId: null } : r)),
  });
}

/* ───────────── mocks ───────────── */

export function saveMock(mock: MockEndpoint): void {
  const { mocks } = getState();
  const stamped = { ...mock, updatedAt: Date.now() };
  const exists = mocks.some((m) => m.id === mock.id);
  update({ mocks: exists ? mocks.map((m) => (m.id === mock.id ? stamped : m)) : [stamped, ...mocks] });
}

export function patchMock(id: string, patch: Partial<MockEndpoint>): void {
  update({ mocks: getState().mocks.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: Date.now() } : m)) });
}

export function deleteMock(id: string): void {
  update({ mocks: getState().mocks.filter((m) => m.id !== id) });
}

/* ───────────── API client ───────────── */

export function setDraft(draft: Draft): void {
  update({ draft });
}

export function patchDraftRequest(patch: Partial<ApiRequest>): void {
  const { draft } = getState();
  update({ draft: { ...draft, request: { ...draft.request, ...patch } } });
}

export function addCollection(name: string): Collection {
  const collection: Collection = {
    id: randomId(10),
    name: name.trim() || "Untitled collection",
    createdAt: Date.now(),
    requests: [],
  };
  update({ collections: [...getState().collections, collection] });
  return collection;
}

export function renameCollection(id: string, name: string): void {
  update({
    collections: getState().collections.map((c) => (c.id === id ? { ...c, name: name.trim() || c.name } : c)),
  });
}

export function deleteCollection(id: string): void {
  const current = getState();
  update({
    collections: current.collections.filter((c) => c.id !== id),
    draft: current.draft.collectionId === id ? { ...current.draft, collectionId: null, savedId: null } : current.draft,
  });
}

/** Saves the request into a collection (updating it in place if it is already there) and links the draft to it. */
export function saveRequestToCollection(collectionId: string, request: ApiRequest): void {
  const current = getState();
  const collections = current.collections.map((c) => {
    const withoutCopy = c.requests.filter((r) => r.id !== request.id);
    if (c.id !== collectionId) return withoutCopy.length === c.requests.length ? c : { ...c, requests: withoutCopy };
    const exists = c.requests.some((r) => r.id === request.id);
    return {
      ...c,
      requests: exists ? c.requests.map((r) => (r.id === request.id ? request : r)) : [...c.requests, request],
    };
  });
  update({ collections, draft: { request, collectionId, savedId: request.id } });
}

export function deleteSavedRequest(collectionId: string, requestId: string): void {
  const current = getState();
  update({
    collections: current.collections.map((c) =>
      c.id === collectionId ? { ...c, requests: c.requests.filter((r) => r.id !== requestId) } : c,
    ),
    draft:
      current.draft.savedId === requestId ? { ...current.draft, collectionId: null, savedId: null } : current.draft,
  });
}

/* ───────────── logs & sessions ───────────── */

export function addLog(entry: LogEntry): void {
  const current = getState();
  if (!current.settings.recording) return;
  update({ logs: [entry, ...current.logs].slice(0, MAX_LOGS) });
}

export function clearLogs(): void {
  update({ logs: [] });
}

export function saveSession(name: string, entries: LogEntry[]): SavedSession {
  const session: SavedSession = {
    id: randomId(10),
    name: name.trim() || "Untitled session",
    createdAt: Date.now(),
    entries,
  };
  update({ sessions: [session, ...getState().sessions] });
  return session;
}

export function deleteSession(id: string): void {
  update({ sessions: getState().sessions.filter((s) => s.id !== id) });
}

/* ───────────── settings & identity ───────────── */

export function patchSettings(patch: Partial<Settings>): void {
  update({ settings: { ...getState().settings, ...patch } });
}

export function setDataCollection(enabled: boolean): void {
  update({ identity: { ...getState().identity, dataCollectionStatus: enabled ? "enabled" : "disabled" } });
}

/** Risk has no accounts: "signing in" creates a local identity stored as __risk_uid. */
export function signInLocally(): string {
  const current = getState();
  if (current.identity.uid) return current.identity.uid;
  const uid = `local_${randomId(20)}`;
  update({ identity: { ...current.identity, uid } });
  return uid;
}

export function signOut(): void {
  update({ identity: { ...getState().identity, uid: "" } });
}

/* ───────────── backup, import & reset ───────────── */

export interface PortableData {
  rules: Rule[];
  groups: RuleGroup[];
  mocks: MockEndpoint[];
  collections: Collection[];
}

export function buildExport(kind: "backup" | "rules", data: Partial<PortableData>): string {
  return JSON.stringify(
    { app: "risk", kind, version: 1, exportedAt: new Date().toISOString(), ...data },
    null,
    2,
  );
}

export function buildBackup(): string {
  const { rules, groups, mocks, collections } = getState();
  return buildExport("backup", { rules, groups, mocks, collections });
}

/** Accepts a Risk backup, a Risk rules export, or a bare array of rules. Throws with a readable message. */
export function parseImport(text: string): PortableData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  let requestlyRules: unknown[] = [];
  if (Array.isArray(raw)) requestlyRules = raw;
  else if (isObj(raw)) requestlyRules = Array.isArray(raw.rules) ? raw.rules : Array.isArray(raw.records) ? raw.records : [];
  const converted = requestlyRules.map((item, index) => {
    if (!isObj(item)) return null;
    const ruleType = String(item.ruleType ?? item.type ?? "").toLowerCase();
    let type: Rule["type"] = "redirect";
    if (ruleType.includes("header")) type = "headers";
    else if (ruleType.includes("response") && ruleType.includes("body")) type = "body";
    else if (ruleType.includes("body")) type = "body";
    else if (ruleType.includes("delay")) type = "delay";
    else if (ruleType.includes("script") || ruleType.includes("inject")) type = "script";
    else if (ruleType.includes("cancel") || ruleType.includes("block")) type = "block";
    else if (ruleType.includes("query")) type = "query";
    const filter = isObj(item.filter) ? item.filter : {};
    const sourceFilter = isObj(filter.source) ? filter.source : filter;
    const value = String(sourceFilter.value ?? sourceFilter.url ?? item.source ?? item.url ?? item.pattern ?? "");
    const operatorRaw = String(sourceFilter.operator ?? item.operator ?? "contains").toLowerCase();
    const operator = operatorRaw.includes("wild") ? "wildcard" : operatorRaw.includes("regex") ? "regex" : operatorRaw.includes("equal") ? "equals" : "contains";
    const pair = Array.isArray(item.pairs) && isObj(item.pairs[0]) ? item.pairs[0] : {};
    return {
      id: typeof item.id === "string" ? item.id : `requestly-${Date.now()}-${index}`,
      name: typeof item.name === "string" ? item.name : `Imported Requestly rule ${index + 1}`,
      description: typeof item.description === "string" ? item.description : "",
      type,
      enabled: item.status ? String(item.status).toLowerCase() !== "disabled" && String(item.status).toLowerCase() !== "inactive" : item.enabled !== false,
      groupId: null,
      condition: { target: "url", operator, value },
      createdAt: typeof item.creationDate === "number" ? item.creationDate : Date.now(),
      updatedAt: typeof item.modificationDate === "number" ? item.modificationDate : Date.now(),
      destination: String(pair.to ?? item.destination ?? item.redirect ?? ""),
      headerMods: Array.isArray(item.headerPairs) ? item.headerPairs.map((h: unknown, i: number) => isObj(h) ? {
        id: `import-${i}`, target: h.headerType === "response" ? "response" : "request",
        op: h.operation === "remove" ? "remove" : h.operation === "add" ? "add" : "override",
        name: String(h.headerName ?? h.name ?? ""), value: String(h.headerValue ?? h.value ?? ""),
      } : null).filter(Boolean) : [],
      bodyTarget: "response",
      bodyMode: "replace",
      bodyValue: String(pair.body ?? item.body ?? ""),
      bodyFind: "",
      bodyReplace: "",
      bodyScript: "",
      queryParamMods: [],
      delayMs: typeof item.delay === "number" ? item.delay : 0,
      snippets: [],
    };
  }).filter(Boolean);
  const first = Array.isArray(raw) && isObj(raw[0]) ? raw[0] : null;
  const looksLikeRequestly =
    (isObj(raw) && ((raw.rules || raw.records) && converted.length > 0)) ||
    !!(first && ("ruleType" in first || "pairs" in first || "headerPairs" in first));
  const source: Record<string, unknown> = looksLikeRequestly
    ? { rules: converted }
    : Array.isArray(raw) ? { rules: raw } : isObj(raw) ? raw : {};
  const data: PortableData = {
    rules: normalizeList(source.rules, normalizeRule),
    groups: normalizeList(source.groups, normalizeGroup),
    mocks: normalizeList(source.mocks, normalizeMock),
    collections: normalizeList(source.collections, normalizeCollection),
  };
  if (!data.rules.length && !data.groups.length && !data.mocks.length && !data.collections.length) {
    throw new Error("No Risk rules, mocks or collections were found in that file.");
  }
  return data;
}

export function applyImport(data: PortableData, mode: "merge" | "replace"): void {
  const current = getState();
  if (mode === "replace") {
    const groupIds = new Set(data.groups.map((g) => g.id));
    update({
      rules: data.rules.map((r) => (r.groupId && !groupIds.has(r.groupId) ? { ...r, groupId: null } : r)),
      groups: data.groups,
      mocks: data.mocks,
      collections: data.collections,
      draft: { ...current.draft, collectionId: null, savedId: null },
    });
    return;
  }
  // Merge: everything imported gets a fresh id so nothing existing is overwritten.
  const groupIdMap = new Map<string, string>();
  const groups = data.groups.map((g) => {
    const id = randomId(10);
    groupIdMap.set(g.id, id);
    return { ...g, id };
  });
  const rules = data.rules.map((r) => ({
    ...r,
    id: randomId(12),
    groupId: r.groupId ? (groupIdMap.get(r.groupId) ?? null) : null,
  }));
  const mocks = data.mocks.map((m) => ({ ...m, id: randomId(12) }));
  const collections = data.collections.map((c) => ({
    ...c,
    id: randomId(10),
    requests: c.requests.map((r) => ({ ...r, id: randomId(12) })),
  }));
  update({
    rules: [...rules, ...current.rules],
    groups: [...current.groups, ...groups],
    mocks: [...mocks, ...current.mocks],
    collections: [...current.collections, ...collections],
  });
}

export function resetToSamples(): void {
  const current = getState();
  const samples = buildSamples(mockBaseUrl(current.identity.workspaceId));
  update({ ...samples, logs: [], sessions: [] });
}

export function eraseEverything(): void {
  const current = getState();
  update({
    rules: [],
    groups: [],
    mocks: [],
    collections: [],
    logs: [],
    sessions: [],
    draft: { request: newRequest(), collectionId: null, savedId: null },
    identity: current.identity,
  });
}
