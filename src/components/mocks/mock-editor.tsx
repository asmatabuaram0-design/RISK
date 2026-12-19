"use client";

import { ArrowLeft, Play, Save, Server, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { COMMON_HEADERS, CodeArea, CodeView, CopyButton, KVEditor } from "@/components/code";
import { useToast } from "@/components/overlays";
import { Button, Card, EmptyState, Field, IconButton, MethodBadge, Select, StatusBadge, Switch, TextInput } from "@/components/ui";
import { publishMocks } from "@/lib/mock-sync";
import { newMock, normalizeMockPath } from "@/lib/normalize";
import { deleteMock, getState, mockBaseUrl, saveMock, update, useStore } from "@/lib/store";
import { sendRequest, type SendResult } from "@/lib/transport";
import { MAX_MOCK_DELAY_MS, MOCK_METHODS, MOCK_STATUS_PRESETS, type MockEndpoint } from "@/lib/types";
import { cx, formatBytes, formatMs, isJsonText } from "@/lib/utils";

const CONTENT_TYPES = [
  "application/json",
  "text/plain; charset=utf-8",
  "text/html; charset=utf-8",
  "application/xml",
  "text/csv",
];

const STATUS_NAMES: Record<number, string> = {
  200: "OK",
  201: "Created",
  400: "Bad Request",
  401: "Unauthorized",
  404: "Not Found",
  500: "Server Error",
};

export function MockEditor({ mockId }: { mockId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const mocks = useStore((s) => s.mocks);
  const workspaceId = useStore((s) => s.identity.workspaceId);
  const id = useId();

  const [baseline, setBaseline] = useState<MockEndpoint | null>(() =>
    mockId ? (getState().mocks.find((m) => m.id === mockId) ?? null) : { ...newMock(), path: "/hello", name: "" },
  );
  const [draft, setDraft] = useState<MockEndpoint | null>(baseline);
  const [showErrors, setShowErrors] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [testError, setTestError] = useState("");

  const exists = mocks.some((m) => m.id === draft?.id);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(baseline), [draft, baseline]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!draft) {
    return (
      <Card>
        <EmptyState
          icon={Server}
          title="This endpoint no longer exists"
          action={
            <Link href="/mocks" className="text-accent-text underline underline-offset-2">
              Back to all endpoints
            </Link>
          }
        >
          It may have been deleted in another tab.
        </EmptyState>
      </Card>
    );
  }

  const mock = draft;
  const set = (patch: Partial<MockEndpoint>) => setDraft({ ...mock, ...patch });
  const base = mockBaseUrl(workspaceId);
  const cleanPath = normalizeMockPath(mock.path || "/");
  const liveUrl = `${base}${cleanPath}`;

  const pathError = /\s/.test(mock.path.trim()) ? "Paths cannot contain spaces." : null;
  const statusError = mock.status >= 200 && mock.status <= 599 ? null : "Use a status code between 200 and 599.";
  const delayError =
    mock.delayMs >= 0 && mock.delayMs <= MAX_MOCK_DELAY_MS ? null : `Use a delay between 0 and ${MAX_MOCK_DELAY_MS.toLocaleString()} ms.`;
  const duplicate = mocks.find((m) => m.id !== mock.id && m.enabled && m.method === mock.method && m.path === cleanPath);
  const isJsonType = /json/i.test(mock.contentType);
  const contentTypeOptions = CONTENT_TYPES.includes(mock.contentType) ? CONTENT_TYPES : [mock.contentType, ...CONTENT_TYPES];

  function save(): MockEndpoint | null {
    if (pathError || statusError || delayError) {
      setShowErrors(true);
      toast({ tone: "error", message: "Fix the highlighted fields, then save again." });
      return null;
    }
    const saved: MockEndpoint = { ...mock, path: cleanPath, name: mock.name.trim(), updatedAt: Date.now() };
    saveMock(saved);
    setBaseline(saved);
    setDraft(saved);
    setShowErrors(false);
    return saved;
  }

  function onSave() {
    const saved = save();
    if (!saved) return;
    toast({ tone: "success", message: saved.enabled ? "Endpoint saved and published." : "Endpoint saved. It is disabled, so its URL returns 404." });
    if (!mockId) router.replace(`/mocks/${saved.id}`);
  }

  async function runTest() {
    let target: MockEndpoint | null = mock;
    if (dirty || !exists) {
      target = save();
      if (!target) return;
    }
    setTesting(true);
    setTestError("");
    setResult(null);
    try {
      const published = await publishMocks();
      if (!published) {
        setTestError("The endpoint could not be published to the mock server, so there is nothing to call yet. Check your connection and try again.");
        return;
      }
      const response = await sendRequest({
        method: target.method,
        url: `${base}${target.path}`,
        headers: {},
        body: null,
        source: "mock-test",
        applyRules: false,
      });
      setResult(response);
    } catch {
      setTestError("The test request was interrupted. Try again.");
    } finally {
      setTesting(false);
    }
  }

  function remove() {
    const index = getState().mocks.findIndex((m) => m.id === mock.id);
    const original = getState().mocks[index];
    deleteMock(mock.id);
    setBaseline(mock);
    router.push("/mocks");
    if (!original) return;
    toast({
      message: `Deleted ${original.method} ${original.path}.`,
      action: {
        label: "Undo",
        onClick: () => {
          const current = getState().mocks;
          if (current.some((m) => m.id === original.id)) return;
          update({ mocks: [...current.slice(0, index), original, ...current.slice(index)] });
        },
      },
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="sticky top-14 z-20 -mx-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg px-4 py-3 sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-8 lg:px-8">
        <Link
          href="/mocks"
          aria-label="Back to all endpoints"
          title="Back to all endpoints"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-raised hover:text-ink"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-ink-3">{exists ? "Edit mock endpoint" : "New mock endpoint"}</p>
          <label htmlFor={`${id}-name`} className="sr-only">
            Endpoint name
          </label>
          <input
            id={`${id}-name`}
            value={mock.name}
            maxLength={120}
            placeholder="Name this endpoint (optional)"
            onChange={(event) => set({ name: event.target.value })}
            className="-ml-1 block w-full rounded bg-transparent px-1 text-[18px] font-bold text-ink placeholder:font-normal placeholder:text-ink-3 hover:bg-raised focus:bg-raised"
          />
        </div>
        <div className="flex items-center gap-1">
          <span className={cx("text-[13px] font-medium", mock.enabled ? "text-ok" : "text-ink-3")}>{mock.enabled ? "Enabled" : "Disabled"}</span>
          <Switch checked={mock.enabled} onChange={(enabled) => set({ enabled })} label="Endpoint is enabled" />
        </div>
        {exists ? <IconButton label="Delete endpoint" icon={Trash2} tone="danger" onClick={remove} /> : null}
        <Button variant="primary" icon={Save} onClick={onSave} disabled={exists && !dirty}>
          {!exists ? "Create endpoint" : dirty ? "Save changes" : "Saved"}
        </Button>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="flex flex-col gap-4 p-4 sm:p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-[0.06em] text-ink-2">Request</h2>
            <div className="flex gap-2">
              <Select aria-label="HTTP method" value={mock.method} onChange={(event) => set({ method: event.target.value })} className="font-mono">
                {MOCK_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
              <TextInput
                mono
                aria-label="Path"
                className="flex-1"
                value={mock.path}
                invalid={showErrors && !!pathError}
                placeholder="/users/:id"
                spellCheck={false}
                autoCapitalize="off"
                onChange={(event) => set({ path: event.target.value })}
              />
            </div>
            {showErrors && pathError ? (
              <p role="alert" className="-mt-2 text-[13px] text-err">
                {pathError}
              </p>
            ) : null}
            {duplicate ? (
              <p className="-mt-1 flex items-start gap-2 text-[13px] text-warn">
                <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                Another enabled endpoint already answers {mock.method} {cleanPath}. Only the first one saved is served.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-line bg-bg px-3 py-2">
              <p className="min-w-0 flex-1 basis-60 break-all font-mono text-[12.5px] text-ink">
                <MethodBadge method={mock.method} className="mr-2" />
                {liveUrl}
              </p>
              <CopyButton text={liveUrl} label="Copy URL" />
            </div>
          </Card>

          <Card className="flex flex-col gap-5 p-4 sm:p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-[0.06em] text-ink-2">Response</h2>

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Status code" htmlFor={`${id}-status`} error={showErrors ? statusError : null}>
                  <TextInput
                    id={`${id}-status`}
                    type="number"
                    inputMode="numeric"
                    min={200}
                    max={599}
                    className="w-28 font-mono"
                    invalid={showErrors && !!statusError}
                    value={Number.isFinite(mock.status) ? mock.status : 200}
                    onChange={(event) => set({ status: Math.round(Number(event.target.value) || 0) })}
                  />
                </Field>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Common status codes">
                  {MOCK_STATUS_PRESETS.map((code) => (
                    <button
                      key={code}
                      type="button"
                      title={STATUS_NAMES[code]}
                      aria-pressed={mock.status === code}
                      onClick={() => set({ status: code })}
                      className={cx(
                        "h-10 rounded-md border px-2.5 font-mono text-[12.5px] transition-colors sm:h-9",
                        mock.status === code
                          ? "border-accent-text bg-accent-soft text-accent-text"
                          : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Content type" htmlFor={`${id}-type`}>
                <Select id={`${id}-type`} className="w-full" value={mock.contentType} onChange={(event) => set({ contentType: event.target.value })}>
                  {contentTypeOptions.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Response delay (ms)"
                htmlFor={`${id}-delay`}
                error={showErrors ? delayError : null}
                hint={`0 to ${MAX_MOCK_DELAY_MS.toLocaleString()} ms`}
              >
                <TextInput
                  id={`${id}-delay`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_MOCK_DELAY_MS}
                  step={100}
                  className="font-mono"
                  invalid={showErrors && !!delayError}
                  value={Number.isFinite(mock.delayMs) ? mock.delayMs : 0}
                  onChange={(event) => set({ delayMs: Math.max(0, Math.round(Number(event.target.value) || 0)) })}
                />
              </Field>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="text-[13px] font-medium text-ink-2">Response headers</h3>
              <KVEditor
                noun="header"
                items={mock.headers}
                onChange={(headers) => set({ headers })}
                keyPlaceholder="Header name"
                suggestions={COMMON_HEADERS}
              />
              <p className="text-[13px] text-ink-3">
                CORS is open by default (<span className="font-mono">Access-Control-Allow-Origin: *</span>). Add a header with the same name to
                override it.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-body`} className="text-[13px] font-medium text-ink-2">
                Response body
              </label>
              <CodeArea
                id={`${id}-body`}
                label="Response body"
                json={isJsonType}
                rows={16}
                value={mock.body}
                placeholder={isJsonType ? '{\n  "ok": true\n}' : "Response text"}
                onChange={(body) => set({ body })}
              />
              {isJsonType ? (
                <p className="text-[13px] text-ink-3">Invalid JSON can still be saved, which is handy for testing how a client handles a broken response.</p>
              ) : null}
            </div>
          </Card>
        </div>

        <Card className="flex min-w-0 flex-col gap-3 p-4 lg:sticky lg:top-24">
          <div>
            <h2 className="text-[13px] font-bold uppercase tracking-[0.06em] text-ink-2">Live test</h2>
            <p className="mt-1 text-[13px] text-ink-3">
              Sends a real {mock.method} request to the URL above and shows exactly what comes back. Rules are not applied.
            </p>
          </div>
          <Button variant={result ? "secondary" : "primary"} icon={Play} loading={testing} onClick={() => void runTest()} disabled={!mock.enabled}>
            {testing ? "Calling endpoint…" : !exists ? "Create and test" : dirty ? "Save and test" : "Send test request"}
          </Button>
          {!mock.enabled ? <p className="text-[13px] text-ink-3">Enable the endpoint to test it.</p> : null}
          <div aria-live="polite" className="flex flex-col gap-3">
            {testError ? (
              <p role="alert" className="rounded-md bg-err-soft px-3 py-2 text-[13px] text-err">
                {testError}
              </p>
            ) : null}
            {result?.outcome === "error" ? (
              <p role="alert" className="rounded-md bg-err-soft px-3 py-2 text-[13px] text-err">
                {result.error}
              </p>
            ) : null}
            {result && result.outcome === "ok" ? (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                  <StatusBadge status={result.status} />
                  <span className="text-ink-2">
                    <span className="text-ink-3">Time </span>
                    <span className="font-mono text-ink">{formatMs(result.timeMs)}</span>
                  </span>
                  <span className="text-ink-2">
                    <span className="text-ink-3">Size </span>
                    <span className="font-mono text-ink">{formatBytes(result.size)}</span>
                  </span>
                </div>
                <CodeView text={result.body || "(empty body)"} json={isJsonText(result.body)} className="max-h-72" />
                <details className="text-[13px]">
                  <summary className="rounded py-1 text-ink-2 hover:text-ink">Response headers ({Object.keys(result.headers).length})</summary>
                  <dl className="mt-2 flex flex-col gap-1 font-mono text-[12px]">
                    {Object.entries(result.headers).map(([name, value]) => (
                      <div key={name} className="break-all">
                        <dt className="inline text-ink-3">{name}: </dt>
                        <dd className="inline text-ink">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  );
}
