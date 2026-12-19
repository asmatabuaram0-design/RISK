"use client";

import { Ban, ChevronDown, ChevronRight, CircleAlert, Folder, FolderPlus, Pencil, Plus, Save, Send, Trash2, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { COMMON_HEADERS, CodeArea, CodeView, CopyButton, KVEditor } from "@/components/code";
import { Menu, Modal, PromptDialog, useToast } from "@/components/overlays";
import { Button, Card, Field, IconButton, MethodBadge, RuleIcon, Segmented, Select, StatusBadge, Tabs, TextInput } from "@/components/ui";
import { getHeader } from "@/lib/engine";
import { newRequest } from "@/lib/normalize";
import {
  addCollection,
  deleteCollection,
  deleteSavedRequest,
  getState,
  patchDraftRequest,
  renameCollection,
  saveRequestToCollection,
  setDraft,
  update,
  useStore,
} from "@/lib/store";
import { sendRequest, type SendResult } from "@/lib/transport";
import { CLIENT_METHODS, type ApiRequest, type AuthType, type BodyType, type Collection, type KV } from "@/lib/types";
import { buildQuery, cx, formatBytes, formatMs, isJsonText, parseQuery, randomId, splitUrl } from "@/lib/utils";

type RequestTab = "params" | "auth" | "headers" | "body";
type ResponseTab = "body" | "headers" | "rules";
type BodyView = "pretty" | "raw" | "preview";

interface Outgoing {
  url: string;
  headers: Record<string, string>;
  body: string | null;
  form: Array<{ key: string; value: string }> | null;
}

function base64Utf8(text: string): string {
  let binary = "";
  new TextEncoder().encode(text).forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function buildOutgoing(req: ApiRequest): { ok: true; out: Outgoing } | { ok: false; error: string } {
  let url = req.url.trim();
  if (!url) return { ok: false, error: "Enter a URL to send the request to." };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    url = `${/^(localhost|127\.|\[::1\])/i.test(url) ? "http" : "https"}://${url}`;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Only http:// and https:// URLs can be requested." };
    }
  } catch {
    return { ok: false, error: "That URL is not valid. Check it for spaces or missing parts." };
  }

  const headers: Record<string, string> = {};
  for (const header of req.headers) {
    if (header.enabled && header.key.trim()) headers[header.key.trim()] = header.value;
  }
  const { auth } = req;
  if (auth.type === "bearer" && auth.token.trim() && !getHeader(headers, "authorization")) {
    headers.Authorization = `Bearer ${auth.token.trim()}`;
  } else if (auth.type === "basic" && (auth.username || auth.password) && !getHeader(headers, "authorization")) {
    headers.Authorization = `Basic ${base64Utf8(`${auth.username}:${auth.password}`)}`;
  } else if (auth.type === "apikey" && auth.keyName.trim() && auth.keyValue) {
    if (auth.keyIn === "header") {
      headers[auth.keyName.trim()] = auth.keyValue;
    } else {
      const parts = splitUrl(url);
      const pair = `${encodeURIComponent(auth.keyName.trim())}=${encodeURIComponent(auth.keyValue)}`;
      url = `${parts.base}?${parts.query ? `${parts.query}&` : ""}${pair}${parts.hash}`;
    }
  }

  let body: string | null = null;
  let form: Outgoing["form"] = null;
  if (req.bodyType === "json") {
    body = req.bodyJson;
    if (!getHeader(headers, "content-type")) headers["Content-Type"] = "application/json";
  } else if (req.bodyType === "raw") {
    body = req.bodyRaw;
    if (!getHeader(headers, "content-type")) headers["Content-Type"] = req.bodyRawType || "text/plain";
  } else if (req.bodyType === "form") {
    form = req.bodyForm.filter((f) => f.enabled && f.key.trim()).map((f) => ({ key: f.key.trim(), value: f.value }));
  }
  return { ok: true, out: { url, headers, body, form } };
}

export function ApiClientPage() {
  const draft = useStore((s) => s.draft);
  const collections = useStore((s) => s.collections);
  const toast = useToast();
  const req = draft.request;
  const nameId = useId();

  const [tab, setTab] = useState<RequestTab>("params");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [urlError, setUrlError] = useState("");
  const [saveMode, setSaveMode] = useState<"save" | "copy" | null>(null);
  const [showCollections, setShowCollections] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const savedCopy = useMemo(
    () => collections.find((c) => c.id === draft.collectionId)?.requests.find((r) => r.id === draft.savedId) ?? null,
    [collections, draft.collectionId, draft.savedId],
  );
  const savedIn = savedCopy ? (collections.find((c) => c.id === draft.collectionId) ?? null) : null;
  const modified = savedCopy ? JSON.stringify(savedCopy) !== JSON.stringify(req) : false;

  function onUrlChange(url: string) {
    setUrlError("");
    const parsed = parseQuery(splitUrl(url).query);
    const enabledBefore = req.params.filter((p) => p.enabled);
    const enabled: KV[] = parsed.map((pair, index) => ({
      id: enabledBefore[index]?.id ?? randomId(8),
      key: pair.key,
      value: pair.value,
      enabled: true,
    }));
    patchDraftRequest({ url, params: [...enabled, ...req.params.filter((p) => !p.enabled)] });
  }

  function onParamsChange(params: KV[]) {
    const parts = splitUrl(req.url);
    const query = buildQuery(params.filter((p) => p.enabled));
    patchDraftRequest({ params, url: `${parts.base}${query ? `?${query}` : ""}${parts.hash}` });
  }

  async function send() {
    if (sending) return;
    const built = buildOutgoing(req);
    if (!built.ok) {
      setUrlError(built.error);
      return;
    }
    setUrlError("");
    const controller = new AbortController();
    abortRef.current = controller;
    setSending(true);
    try {
      const response = await sendRequest({
        method: req.method,
        url: built.out.url,
        headers: built.out.headers,
        body: built.out.body,
        form: built.out.form,
        source: "api-client",
        signal: controller.signal,
      });
      setResult(response);
    } catch {
      /* cancelled by the user */
    } finally {
      setSending(false);
      abortRef.current = null;
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  function loadRequest(collection: Collection, request: ApiRequest) {
    setDraft({ request: { ...request }, collectionId: collection.id, savedId: request.id });
    setResult(null);
    setUrlError("");
    setShowCollections(false);
  }

  function startNew() {
    setDraft({ request: newRequest(), collectionId: null, savedId: null });
    setResult(null);
    setUrlError("");
    setShowCollections(false);
  }

  function save() {
    if (savedCopy && draft.collectionId) {
      saveRequestToCollection(draft.collectionId, req);
      toast({ tone: "success", message: `Saved to “${savedIn?.name ?? "collection"}”.` });
    } else {
      setSaveMode("save");
    }
  }

  const enabledParams = req.params.filter((p) => p.enabled && (p.key || p.value)).length;
  const enabledHeaders = req.headers.filter((h) => h.enabled && h.key.trim()).length;
  const totalSaved = collections.reduce((sum, c) => sum + c.requests.length, 0);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold leading-tight tracking-[-0.01em]">API Client</h1>
          <p className="mt-1 text-ink-2">Send any HTTP request. Active rules are applied on the way out and back.</p>
        </div>
        <Button
          className="lg:hidden"
          icon={Folder}
          aria-expanded={showCollections}
          onClick={() => setShowCollections((open) => !open)}
        >
          Collections ({totalSaved})
        </Button>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[264px_minmax(0,1fr)]">
        <div className={cx(showCollections ? "block" : "hidden", "lg:block")}>
          <CollectionsPanel collections={collections} activeId={draft.savedId} onLoad={loadRequest} onNew={startNew} />
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Card className="p-4">
            <form onSubmit={onSubmit} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <label htmlFor={nameId} className="sr-only">
                  Request name
                </label>
                <input
                  id={nameId}
                  value={req.name}
                  maxLength={120}
                  placeholder="Untitled request"
                  onChange={(event) => patchDraftRequest({ name: event.target.value })}
                  className="-ml-1 min-w-0 flex-1 basis-40 rounded bg-transparent px-1 py-0.5 text-[15px] font-medium text-ink placeholder:text-ink-3 hover:bg-raised focus:bg-raised"
                />
                <p className="text-[12px] text-ink-3">
                  {savedIn ? (
                    <>
                      In “{savedIn.name}”{modified ? <span className="text-warn"> · unsaved changes</span> : null}
                    </>
                  ) : (
                    "Not saved to a collection"
                  )}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Select
                  aria-label="HTTP method"
                  value={req.method}
                  onChange={(event) => patchDraftRequest({ method: event.target.value })}
                  className="w-[108px] font-mono font-medium"
                >
                  {CLIENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
                <TextInput
                  mono
                  aria-label="Request URL"
                  className="min-w-0 flex-1 basis-48"
                  value={req.url}
                  invalid={!!urlError}
                  placeholder="https://api.example.com/v1/users"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  inputMode="url"
                  onChange={(event) => onUrlChange(event.target.value)}
                />
                <div className="flex w-full gap-2 sm:w-auto">
                  {sending ? (
                    <Button className="flex-1 sm:flex-none" icon={X} onClick={() => abortRef.current?.abort()}>
                      Cancel
                    </Button>
                  ) : (
                    <Button variant="primary" type="submit" icon={Send} className="flex-1 sm:flex-none">
                      Send
                    </Button>
                  )}
                  <Button icon={Save} onClick={save} disabled={!!savedCopy && !modified}>
                    Save
                  </Button>
                  <Menu
                    label="More save options"
                    icon={ChevronDown}
                    items={[
                      { label: "Save a copy to…", icon: Save, onSelect: () => setSaveMode("copy") },
                      { label: "New blank request", icon: Plus, onSelect: startNew },
                    ]}
                  />
                </div>
              </div>
              {urlError ? (
                <p role="alert" className="text-[13px] text-err">
                  {urlError}
                </p>
              ) : null}
            </form>

            <div className="mt-3">
              <Tabs<RequestTab>
                label="Request settings"
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: "params", label: "Query Params", count: enabledParams },
                  { id: "auth", label: req.auth.type === "none" ? "Authorization" : "Authorization •" },
                  { id: "headers", label: "Headers", count: enabledHeaders },
                  { id: "body", label: req.bodyType === "none" ? "Body" : "Body •" },
                ]}
              />
              <div className="pt-4">
                {tab === "params" ? (
                  <KVEditor noun="parameter" items={req.params} onChange={onParamsChange} keyPlaceholder="Name" />
                ) : tab === "auth" ? (
                  <AuthEditor req={req} />
                ) : tab === "headers" ? (
                  <KVEditor
                    noun="header"
                    items={req.headers}
                    onChange={(headers) => patchDraftRequest({ headers })}
                    keyPlaceholder="Header name"
                    suggestions={COMMON_HEADERS}
                  />
                ) : (
                  <BodyEditor req={req} />
                )}
              </div>
            </div>
          </Card>

          <ResponseCard result={result} sending={sending} />
        </div>
      </div>

      <SaveDialog
        mode={saveMode}
        request={req}
        collections={collections}
        defaultCollectionId={draft.collectionId}
        onClose={() => setSaveMode(null)}
        onSaved={(name) => toast({ tone: "success", message: `Saved to “${name}”.` })}
      />
    </div>
  );
}

/* ───────────── Collections ───────────── */

function CollectionsPanel({
  collections,
  activeId,
  onLoad,
  onNew,
}: {
  collections: Collection[];
  activeId: string | null;
  onLoad: (collection: Collection, request: ApiRequest) => void;
  onNew: () => void;
}) {
  const toast = useToast();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Collection | null>(null);

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function removeCollection(collection: Collection) {
    const before = getState().collections;
    deleteCollection(collection.id);
    toast({
      message: `Deleted “${collection.name}” and its ${collection.requests.length} request${collection.requests.length === 1 ? "" : "s"}.`,
      action: {
        label: "Undo",
        onClick: () => {
          if (getState().collections.some((c) => c.id === collection.id)) return;
          const index = before.findIndex((c) => c.id === collection.id);
          const current = getState().collections;
          update({ collections: [...current.slice(0, index), collection, ...current.slice(index)] });
        },
      },
    });
  }

  function removeRequest(collection: Collection, request: ApiRequest) {
    deleteSavedRequest(collection.id, request.id);
    toast({
      message: `Deleted “${request.name}”.`,
      action: {
        label: "Undo",
        onClick: () => {
          update({
            collections: getState().collections.map((c) =>
              c.id === collection.id && !c.requests.some((r) => r.id === request.id) ? { ...c, requests: [...c.requests, request] } : c,
            ),
          });
        },
      },
    });
  }

  return (
    <Card>
      <div className="flex h-12 items-center gap-1 pl-4 pr-2">
        <h2 className="flex-1 text-[13px] font-bold uppercase tracking-[0.06em] text-ink-2">Collections</h2>
        <IconButton label="New collection" icon={FolderPlus} onClick={() => setCreating(true)} />
        <IconButton label="New blank request" icon={Plus} onClick={onNew} />
      </div>
      {collections.length === 0 ? (
        <p className="border-t border-line px-4 py-4 text-[13px] text-ink-2">
          No collections yet. Build a request, press Save, and it will be filed here.
        </p>
      ) : (
        <ul>
          {collections.map((collection) => {
            const open = !collapsed.has(collection.id);
            return (
              <li key={collection.id} className="border-t border-line">
                <div className="flex items-center pr-1">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggle(collection.id)}
                    className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md pl-3 pr-1 text-left hover:bg-raised"
                  >
                    {open ? (
                      <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-ink-3" />
                    ) : (
                      <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-3" />
                    )}
                    <span className="truncate font-medium text-ink">{collection.name}</span>
                    <span className="shrink-0 text-[12px] text-ink-3">{collection.requests.length}</span>
                  </button>
                  <Menu
                    label={`Actions for collection ${collection.name}`}
                    items={[
                      { label: "Rename", icon: Pencil, onSelect: () => setRenaming(collection) },
                      { label: "Delete collection", icon: Trash2, danger: true, onSelect: () => removeCollection(collection) },
                    ]}
                  />
                </div>
                {open ? (
                  collection.requests.length ? (
                    <ul className="pb-1.5">
                      {collection.requests.map((request) => (
                        <li key={request.id} className="group flex items-center pl-2 pr-1">
                          <button
                            type="button"
                            aria-current={activeId === request.id ? "true" : undefined}
                            onClick={() => onLoad(collection, request)}
                            className={cx(
                              "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors",
                              activeId === request.id ? "bg-raised text-ink" : "text-ink-2 hover:bg-raised hover:text-ink",
                            )}
                          >
                            <MethodBadge method={request.method} className="w-11 text-[11px]" />
                            <span className="truncate">{request.name}</span>
                          </button>
                          <IconButton
                            label={`Delete ${request.name}`}
                            icon={Trash2}
                            tone="danger"
                            className="size-8 opacity-100 lg:opacity-0 lg:focus-visible:opacity-100 lg:group-hover:opacity-100"
                            onClick={() => removeRequest(collection, request)}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 pb-3 text-[13px] text-ink-3">Empty collection.</p>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <PromptDialog
        open={creating}
        onClose={() => setCreating(false)}
        title="New collection"
        label="Collection name"
        placeholder="e.g. Payments API"
        confirmLabel="Create collection"
        onSubmit={(name) => {
          addCollection(name);
        }}
      />
      <PromptDialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename collection"
        label="Collection name"
        initialValue={renaming?.name ?? ""}
        confirmLabel="Rename"
        onSubmit={(name) => {
          if (renaming) renameCollection(renaming.id, name);
        }}
      />
    </Card>
  );
}

function SaveDialog({
  mode,
  request,
  collections,
  defaultCollectionId,
  onClose,
  onSaved,
}: {
  mode: "save" | "copy" | null;
  request: ApiRequest;
  collections: Collection[];
  defaultCollectionId: string | null;
  onClose: () => void;
  onSaved: (collectionName: string) => void;
}) {
  return (
    <Modal open={mode !== null} onClose={onClose} title={mode === "copy" ? "Save a copy" : "Save request"}>
      {mode ? (
        <SaveForm
          mode={mode}
          request={request}
          collections={collections}
          defaultCollectionId={defaultCollectionId}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Modal>
  );
}

function SaveForm({
  mode,
  request,
  collections,
  defaultCollectionId,
  onClose,
  onSaved,
}: {
  mode: "save" | "copy";
  request: ApiRequest;
  collections: Collection[];
  defaultCollectionId: string | null;
  onClose: () => void;
  onSaved: (collectionName: string) => void;
}) {
  const id = useId();
  const initialCollection =
    collections.find((c) => c.id === defaultCollectionId)?.id ?? collections[0]?.id ?? "__new";
  const [name, setName] = useState(
    mode === "copy" ? `${request.name} (copy)` : request.name === "Untitled request" ? "" : request.name,
  );
  const [collectionId, setCollectionId] = useState(initialCollection);
  const [newName, setNewName] = useState("");
  const valid = name.trim() !== "" && (collectionId !== "__new" || newName.trim() !== "");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    const target = collectionId === "__new" ? addCollection(newName) : collections.find((c) => c.id === collectionId);
    if (!target) return;
    saveRequestToCollection(target.id, {
      ...request,
      id: mode === "copy" ? randomId(12) : request.id,
      name: name.trim(),
    });
    onSaved(target.name);
    onClose();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Request name" htmlFor={`${id}-name`}>
        <TextInput
          id={`${id}-name`}
          autoFocus
          value={name}
          maxLength={120}
          placeholder="e.g. List users"
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="Collection" htmlFor={`${id}-collection`}>
        <Select id={`${id}-collection`} className="w-full" value={collectionId} onChange={(event) => setCollectionId(event.target.value)}>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="__new">+ New collection…</option>
        </Select>
      </Field>
      {collectionId === "__new" ? (
        <Field label="New collection name" htmlFor={`${id}-new`}>
          <TextInput
            id={`${id}-new`}
            value={newName}
            maxLength={80}
            placeholder="e.g. Payments API"
            onChange={(event) => setNewName(event.target.value)}
          />
        </Field>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" disabled={!valid}>
          Save
        </Button>
      </div>
    </form>
  );
}

/* ───────────── Request tabs ───────────── */

function AuthEditor({ req }: { req: ApiRequest }) {
  const id = useId();
  const { auth } = req;
  const set = (patch: Partial<ApiRequest["auth"]>) => patchDraftRequest({ auth: { ...auth, ...patch } });
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Field label="Type" htmlFor={`${id}-type`}>
        <Select id={`${id}-type`} className="w-full sm:w-56" value={auth.type} onChange={(event) => set({ type: event.target.value as AuthType })}>
          <option value="none">No auth</option>
          <option value="bearer">Bearer token</option>
          <option value="basic">Basic auth</option>
          <option value="apikey">API key</option>
        </Select>
      </Field>
      {auth.type === "none" ? <p className="text-[13px] text-ink-3">No Authorization header is added to this request.</p> : null}
      {auth.type === "bearer" ? (
        <Field label="Token" htmlFor={`${id}-token`} hint="Sent as Authorization: Bearer <token>.">
          <TextInput
            id={`${id}-token`}
            mono
            value={auth.token}
            placeholder="eyJhbGciOi…"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => set({ token: event.target.value })}
          />
        </Field>
      ) : null}
      {auth.type === "basic" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Username" htmlFor={`${id}-user`}>
            <TextInput id={`${id}-user`} mono value={auth.username} autoComplete="off" onChange={(event) => set({ username: event.target.value })} />
          </Field>
          <Field label="Password" htmlFor={`${id}-pass`}>
            <TextInput
              id={`${id}-pass`}
              mono
              type="password"
              value={auth.password}
              autoComplete="new-password"
              onChange={(event) => set({ password: event.target.value })}
            />
          </Field>
        </div>
      ) : null}
      {auth.type === "apikey" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Key name" htmlFor={`${id}-key`}>
              <TextInput id={`${id}-key`} mono value={auth.keyName} placeholder="X-API-Key" onChange={(event) => set({ keyName: event.target.value })} />
            </Field>
            <Field label="Key value" htmlFor={`${id}-value`}>
              <TextInput id={`${id}-value`} mono value={auth.keyValue} autoComplete="off" onChange={(event) => set({ keyValue: event.target.value })} />
            </Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">Send it in</span>
            <Segmented
              label="Where to send the API key"
              value={auth.keyIn}
              onChange={(keyIn) => set({ keyIn })}
              options={[
                { value: "header", label: "Header" },
                { value: "query", label: "Query parameter" },
              ]}
            />
          </div>
        </>
      ) : null}
      {auth.type !== "none" ? (
        <p className="text-[13px] text-ink-3">
          Credentials stay in this browser&rsquo;s local storage. They are included if you export this request in a backup.
        </p>
      ) : null}
    </div>
  );
}

function BodyEditor({ req }: { req: ApiRequest }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<BodyType>
          label="Body type"
          value={req.bodyType}
          onChange={(bodyType) => patchDraftRequest({ bodyType })}
          options={[
            { value: "none", label: "None" },
            { value: "json", label: "JSON" },
            { value: "form", label: "Form-Data" },
            { value: "raw", label: "Raw" },
          ]}
        />
        {req.bodyType === "raw" ? (
          <Select aria-label="Raw body content type" value={req.bodyRawType} onChange={(event) => patchDraftRequest({ bodyRawType: event.target.value })}>
            <option value="text/plain">text/plain</option>
            <option value="application/xml">application/xml</option>
            <option value="text/html">text/html</option>
            <option value="application/x-www-form-urlencoded">application/x-www-form-urlencoded</option>
            <option value="application/javascript">application/javascript</option>
          </Select>
        ) : null}
      </div>
      {req.bodyType !== "none" && (req.method === "GET" || req.method === "OPTIONS") ? (
        <p className="flex items-start gap-2 text-[13px] text-warn">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          {req.method === "GET" ? "GET requests cannot carry a body, so this one will not be sent. Switch to POST, PUT or PATCH." : "Most servers ignore a body on OPTIONS requests."}
        </p>
      ) : null}
      {req.bodyType === "none" ? <p className="text-[13px] text-ink-3">This request has no body.</p> : null}
      {req.bodyType === "json" ? (
        <CodeArea
          label="JSON body"
          json
          rows={12}
          value={req.bodyJson}
          placeholder={'{\n  "name": "Amara"\n}'}
          onChange={(bodyJson) => patchDraftRequest({ bodyJson })}
        />
      ) : null}
      {req.bodyType === "form" ? (
        <>
          <KVEditor noun="field" items={req.bodyForm} onChange={(bodyForm) => patchDraftRequest({ bodyForm })} keyPlaceholder="Field name" />
          <p className="text-[13px] text-ink-3">Sent as multipart/form-data. Fields are text values.</p>
        </>
      ) : null}
      {req.bodyType === "raw" ? (
        <CodeArea label="Raw body" rows={12} value={req.bodyRaw} placeholder="Request body" onChange={(bodyRaw) => patchDraftRequest({ bodyRaw })} />
      ) : null}
    </div>
  );
}

/* ───────────── Response ───────────── */

function previewDocument(html: string, baseUrl: string): string {
  const base = `<base href="${baseUrl.replace(/"/g, "&quot;")}">`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (match) => `${match}${base}`) : `${base}${html}`;
}

function ResponseCard({ result, sending }: { result: SendResult | null; sending: boolean }) {
  const [tab, setTab] = useState<ResponseTab>("body");
  const [view, setView] = useState<BodyView>("pretty");

  if (sending) {
    return (
      <Card className="flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-ink-2" aria-live="polite">
        <span className="size-6 animate-spin rounded-full border-2 border-line-strong border-t-accent" aria-hidden="true" />
        <p>Waiting for the response…</p>
      </Card>
    );
  }

  if (!result) {
    return (
      <Card className="flex min-h-48 flex-col items-center justify-center gap-1 p-6 text-center">
        <Send size={20} className="mb-2 text-ink-3" aria-hidden="true" />
        <p className="font-medium text-ink">The response will show up here</p>
        <p className="max-w-md text-ink-2">
          Press Send, or Enter in the URL field. Status, time, size, body and headers are shown along with every rule that touched the
          request.
        </p>
      </Card>
    );
  }

  const rulesList = result.applied.length ? (
    <ul className="flex flex-col gap-2">
      {result.applied.map((applied, index) => (
        <li key={`${applied.id}-${index}`} className="flex items-start gap-3 rounded-md border border-line p-2.5">
          <RuleIcon type={applied.type} size={28} />
          <div className="min-w-0">
            <Link href={`/rules/${applied.id}`} className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink">
              {applied.name}
            </Link>
            <p className="break-all text-[13px] text-ink-2">{applied.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-[13px] text-ink-2">
      No active rule matched this request.{" "}
      <Link href="/rules" className="text-accent-text underline underline-offset-2">
        Manage rules
      </Link>
    </p>
  );

  if (result.outcome === "blocked") {
    return (
      <Card className="p-4" aria-live="polite">
        <div className="mb-4 flex items-start gap-3 rounded-md bg-err-soft p-3 text-err">
          <Ban size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Blocked by a Risk rule</p>
            <p className="text-[13px]">The request was cancelled before it was sent. Nothing reached the server.</p>
          </div>
        </div>
        {rulesList}
      </Card>
    );
  }

  if (result.outcome === "error") {
    return (
      <Card className="p-4" aria-live="polite">
        <div className="flex items-start gap-3 rounded-md bg-err-soft p-3 text-err">
          <CircleAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium">The request did not complete</p>
            <p className="break-words text-[13px]">{result.error}</p>
            <p className="mt-1 break-all font-mono text-[12px] opacity-80">{result.finalUrl}</p>
          </div>
        </div>
        {result.applied.length ? <div className="mt-4">{rulesList}</div> : null}
      </Card>
    );
  }

  const contentType = getHeader(result.headers, "content-type") ?? "";
  const isJson = !result.isBinary && isJsonText(result.body);
  const isHtml = !result.isBinary && /text\/html|application\/xhtml/i.test(contentType);
  const activeView: BodyView = view === "preview" && !isHtml ? "pretty" : view;
  const headerEntries = Object.entries(result.headers);
  const viewOptions: Array<{ value: BodyView; label: string }> = [
    { value: "pretty", label: "Pretty" },
    { value: "raw", label: "Raw" },
    ...(isHtml ? [{ value: "preview" as const, label: "Preview" }] : []),
  ];

  return (
    <Card className="p-4" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="flex items-center gap-2">
          <StatusBadge status={result.status} />
          <span className="text-[13px] text-ink-2">{result.statusText}</span>
        </span>
        <Metric label="Time" value={formatMs(result.timeMs)} />
        <Metric label="Size" value={formatBytes(result.size)} />
        <span className="text-[12px] text-ink-3 sm:ml-auto">
          {result.transport === "proxy" ? "Sent via the Risk server proxy" : "Sent directly from this browser"}
        </span>
      </div>
      {result.applied.some((a) => a.type === "redirect") ? (
        <p className="mt-2 break-all text-[13px] text-ink-2">
          Redirected to <span className="font-mono text-[12px] text-ink">{result.finalUrl}</span>
        </p>
      ) : null}
      {result.warnings.map((warning) => (
        <p key={warning} className="mt-2 flex items-start gap-2 text-[13px] text-warn">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          {warning}
        </p>
      ))}

      <div className="mt-3">
        <Tabs<ResponseTab>
          label="Response"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "body", label: "Body" },
            { id: "headers", label: "Headers", count: headerEntries.length },
            { id: "rules", label: "Rules applied", count: result.applied.length },
          ]}
        />
      </div>

      <div className="pt-4">
        {tab === "body" ? (
          result.isBinary ? (
            <p className="text-ink-2">
              This is a binary response ({formatBytes(result.size)}
              {contentType ? `, ${contentType}` : ""}), so it is not shown as text.
            </p>
          ) : result.body === "" ? (
            <p className="text-ink-2">The response has no body.</p>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented<BodyView> label="Body view" value={activeView} onChange={setView} options={viewOptions} />
                <CopyButton text={result.body} label="Copy body" />
              </div>
              {result.truncated ? (
                <p className="text-[13px] text-warn">The response was larger than 10 MB, so only the first 10 MB is shown.</p>
              ) : null}
              {activeView === "preview" ? (
                <iframe
                  title="Rendered response preview"
                  sandbox="allow-scripts"
                  srcDoc={previewDocument(result.body, result.finalUrl)}
                  className="h-[420px] w-full rounded-md border border-line bg-white"
                />
              ) : (
                <CodeView text={result.body} json={activeView === "pretty" && isJson} className="max-h-[520px]" />
              )}
            </div>
          )
        ) : tab === "headers" ? (
          headerEntries.length ? (
            <dl className="divide-y divide-line rounded-md border border-line font-mono text-[12.5px]">
              {headerEntries.map(([name, value]) => (
                <div key={name} className="grid gap-x-4 px-3 py-2 sm:grid-cols-[220px_minmax(0,1fr)]">
                  <dt className="break-all text-ink-2">{name}</dt>
                  <dd className="break-all text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-ink-2">No response headers were readable.</p>
          )
        ) : (
          rulesList
        )}
      </div>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <span className="text-[13px]">
      <span className="text-ink-3">{label} </span>
      <span className="font-mono font-medium text-ink">{value}</span>
    </span>
  );
}
