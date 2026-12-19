"use client";

import { Activity, Circle, Download, Eraser, Pause, Play, Plus, Save, Search, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { CodeView } from "@/components/code";
import { ConfirmDialog, Modal, PromptDialog, useToast } from "@/components/overlays";
import { Badge, Button, Card, EmptyState, MethodBadge, PageHeader, RULE_VISUAL, RuleIcon, Select, StatusBadge, Tabs, TextInput } from "@/components/ui";
import { newKV, newRequest, newRule } from "@/lib/normalize";
import { MAX_LOGS, clearLogs, deleteSession, getState, patchSettings, saveRule, saveSession, setDraft, update, useStore } from "@/lib/store";
import { simulateTraffic } from "@/lib/transport";
import { RULE_META, type LogEntry } from "@/lib/types";
import { cx, downloadFile, formatBytes, formatClock, formatDate, formatMs, isJsonText, isoDate } from "@/lib/utils";

type StatusFilter = "all" | "2xx" | "3xx" | "4xx" | "5xx" | "blocked" | "failed";
type DetailTab = "overview" | "request" | "response" | "rules";

const SOURCE_LABEL: Record<LogEntry["source"], string> = {
  "api-client": "API Client",
  simulator: "Traffic simulator",
  "mock-test": "Mock test",
};

function matchesStatus(entry: LogEntry, filter: StatusFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "blocked":
      return entry.outcome === "blocked";
    case "failed":
      return entry.outcome === "error";
    default:
      return entry.outcome === "ok" && String(entry.status).startsWith(filter[0]);
  }
}

/** HAR 1.2, so sessions open in browser devtools and other HTTP tools. */
function toHar(entries: LogEntry[]): string {
  const pairs = (record: Record<string, string>) => Object.entries(record).map(([name, value]) => ({ name, value }));
  const find = (record: Record<string, string>, name: string) =>
    Object.entries(record).find(([key]) => key.toLowerCase() === name)?.[1] ?? "";
  return JSON.stringify(
    {
      log: {
        version: "1.2",
        creator: { name: "Risk", version: "1.0" },
        entries: [...entries].reverse().map((entry) => {
          let queryString: Array<{ name: string; value: string }> = [];
          try {
            queryString = [...new URL(entry.finalUrl).searchParams.entries()].map(([name, value]) => ({ name, value }));
          } catch {
            queryString = [];
          }
          return {
            startedDateTime: new Date(entry.ts).toISOString(),
            time: entry.timeMs,
            request: {
              method: entry.method,
              url: entry.finalUrl,
              httpVersion: "HTTP/1.1",
              cookies: [],
              headers: pairs(entry.reqHeaders),
              queryString,
              headersSize: -1,
              bodySize: entry.reqBody.length,
              ...(entry.reqBody
                ? { postData: { mimeType: find(entry.reqHeaders, "content-type") || "text/plain", text: entry.reqBody } }
                : {}),
            },
            response: {
              status: entry.status,
              statusText: entry.statusText,
              httpVersion: "HTTP/1.1",
              cookies: [],
              headers: pairs(entry.resHeaders),
              content: { size: entry.size, mimeType: find(entry.resHeaders, "content-type") || "application/octet-stream", text: entry.resBody },
              redirectURL: "",
              headersSize: -1,
              bodySize: entry.size,
            },
            cache: {},
            timings: { send: 0, wait: entry.timeMs, receive: 0 },
            _risk: {
              originalUrl: entry.url,
              outcome: entry.outcome,
              source: entry.source,
              appliedRules: entry.applied,
              error: entry.error || undefined,
            },
          };
        }),
      },
    },
    null,
    2,
  );
}

export function SessionsPage() {
  const logs = useStore((s) => s.logs);
  const sessions = useStore((s) => s.sessions);
  const recording = useStore((s) => s.settings.recording);
  const toast = useToast();
  const router = useRouter();

  const [viewing, setViewing] = useState("live");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [rulesOnly, setRulesOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [saveName, setSaveName] = useState<string | null>(null);
  // Rows that arrive after the page opened get a brief highlight.
  const [openedAt] = useState(() => Date.now());
  const [clearOpen, setClearOpen] = useState(false);

  const session = viewing === "live" ? null : (sessions.find((s) => s.id === viewing) ?? null);
  const isLive = session === null;
  const entries = session ? session.entries : logs;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (!matchesStatus(entry, statusFilter)) return false;
      if (rulesOnly && entry.applied.length === 0) return false;
      if (!q) return true;
      return `${entry.method} ${entry.url} ${entry.finalUrl} ${entry.status} ${entry.applied.map((a) => a.name).join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [entries, query, statusFilter, rulesOnly]);

  const selected = selectedId ? (entries.find((e) => e.id === selectedId) ?? null) : null;
  const filtering = query.trim() !== "" || statusFilter !== "all" || rulesOnly;

  async function simulate() {
    if (progress) return;
    setViewing("live");
    setProgress({ done: 0, total: 0 });
    try {
      await simulateTraffic((done, total) => setProgress({ done, total }));
    } catch {
      toast({ tone: "error", message: "The simulation was interrupted. Try again." });
    } finally {
      setProgress(null);
    }
  }

  function exportHar() {
    const name = session ? session.name : "live-log";
    downloadFile(`risk-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${isoDate()}.har`, toHar(filtered));
    toast({ tone: "success", message: `Exported ${filtered.length} request${filtered.length === 1 ? "" : "s"} as HAR.` });
  }

  function removeSession() {
    if (!session) return;
    const removed = session;
    deleteSession(removed.id);
    setViewing("live");
    toast({
      message: `Deleted session “${removed.name}”.`,
      action: {
        label: "Undo",
        onClick: () => {
          if (!getState().sessions.some((s) => s.id === removed.id)) update({ sessions: [removed, ...getState().sessions] });
        },
      },
    });
  }

  function openInClient(entry: LogEntry) {
    const contentType = Object.entries(entry.reqHeaders).find(([key]) => key.toLowerCase() === "content-type")?.[1] ?? "";
    const isJson = entry.reqBody !== "" && isJsonText(entry.reqBody);
    setDraft({
      request: {
        ...newRequest(),
        name: `${entry.method} ${entry.url}`.slice(0, 80),
        method: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"].includes(entry.method) ? entry.method : "GET",
        url: entry.url,
        headers: Object.entries(entry.reqHeaders)
          .filter(([key]) => key.toLowerCase() !== "content-type")
          .map(([key, value]) => newKV(key, value)),
        bodyType: entry.reqBody === "" ? "none" : isJson ? "json" : "raw",
        bodyJson: isJson ? entry.reqBody : "",
        bodyRaw: isJson ? "" : entry.reqBody,
        bodyRawType: contentType.split(";")[0] || "text/plain",
      },
      collectionId: null,
      savedId: null,
    });
    router.push("/api-client");
  }

  function createRuleFromRequest(entry: LogEntry, type: "redirect" | "body" | "block") {
    const rule = newRule(type);
    rule.name = `${type === "redirect" ? "Redirect" : type === "body" ? "Modify body" : "Block"} ${entry.method} ${new URL(entry.url, window.location.href).pathname}`;
    rule.condition = { target: "url", operator: "equals", value: entry.url };
    if (type === "redirect") rule.destination = entry.url;
    if (type === "body") {
      rule.bodyTarget = "response";
      rule.bodyMode = "replace";
      rule.bodyValue = entry.resBody || '{\n  "ok": true\n}';
    }
    saveRule(rule);
    toast({ tone: "success", message: `${RULE_META[type].label} rule created from this request.` });
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Network Logs"
        description="Every request sent through Risk, with its status, timing, payloads and the rules that touched it."
        actions={
          <>
            <Button
              icon={recording ? Pause : Circle}
              aria-pressed={recording}
              onClick={() => patchSettings({ recording: !recording })}
              title={recording ? "Pause recording" : "Resume recording"}
            >
              {recording ? "Pause recording" : "Resume recording"}
            </Button>
            <Button variant="primary" icon={Play} loading={progress !== null} onClick={() => void simulate()}>
              {progress ? `Replaying ${Math.min(progress.done + 1, progress.total || 1)} of ${progress.total || "…"}` : "Simulate traffic"}
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cx(
            "inline-flex h-9 items-center gap-2 rounded-md border px-2.5 text-[13px] font-medium",
            recording ? "border-err/40 text-err" : "border-line text-ink-2",
          )}
        >
          <span className={cx("size-2 rounded-full", recording ? "animate-pulse bg-err" : "bg-ink-3")} aria-hidden="true" />
          {recording ? "Recording" : "Paused"}
        </span>
        <Select aria-label="Choose what to view" value={session ? session.id : "live"} onChange={(event) => { setViewing(event.target.value); setSelectedId(null); }}>
          <option value="live">Live log ({logs.length})</option>
          {sessions.length ? (
            <optgroup label="Saved sessions">
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.entries.length})
                </option>
              ))}
            </optgroup>
          ) : null}
        </Select>
        <div className="ml-auto flex flex-wrap gap-2">
          {isLive ? (
            <Button icon={Save} disabled={logs.length === 0} onClick={() => setSaveName(`Session ${formatDate(Date.now())}`)}>
              Save session
            </Button>
          ) : (
            <Button icon={Trash2} variant="danger" onClick={removeSession}>
              Delete session
            </Button>
          )}
          <Button icon={Download} disabled={filtered.length === 0} onClick={exportHar}>
            Export HAR
          </Button>
          {isLive ? (
            <Button icon={Eraser} disabled={logs.length === 0} onClick={() => setClearOpen(true)}>
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {session ? (
        <p className="text-[13px] text-ink-2">
          Viewing saved session “{session.name}” from {formatDate(session.createdAt)}.{" "}
          <button type="button" className="text-accent-text underline underline-offset-2" onClick={() => setViewing("live")}>
            Back to the live log
          </button>
        </p>
      ) : null}

      {entries.length === 0 ? (
        <Card>
          <EmptyState
            icon={Activity}
            title={recording ? "No traffic recorded yet" : "Recording is paused"}
            action={
              <>
                <Button variant="primary" icon={Play} loading={progress !== null} onClick={() => void simulate()}>
                  Simulate traffic
                </Button>
                <Link
                  href="/api-client"
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-3.5 text-sm font-medium hover:bg-raised sm:h-9"
                >
                  <Send size={16} aria-hidden="true" />
                  Open API Client
                </Link>
              </>
            }
          >
            Requests you send from the API Client are logged here. Or replay a sample storefront checkout: eight real requests that your
            rules redirect to the mock server, modify, delay and block.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 basis-64">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <TextInput
                type="search"
                aria-label="Filter requests"
                placeholder="Filter by URL, method, status or rule name"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-9"
              />
            </div>
            <Select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              <option value="all">Any status</option>
              <option value="2xx">2xx Success</option>
              <option value="3xx">3xx Redirect</option>
              <option value="4xx">4xx Client error</option>
              <option value="5xx">5xx Server error</option>
              <option value="blocked">Blocked</option>
              <option value="failed">Failed</option>
            </Select>
            <label className="flex h-10 items-center gap-2 rounded-md px-1 text-[13px] text-ink-2 sm:h-9">
              <input type="checkbox" className="size-4 accent-accent" checked={rulesOnly} onChange={(event) => setRulesOnly(event.target.checked)} />
              Rules applied
            </label>
            <p className="ml-auto text-[13px] text-ink-2" aria-live="polite">
              {filtering ? `${filtered.length} of ${entries.length} shown` : `${entries.length} request${entries.length === 1 ? "" : "s"}`}
            </p>
          </div>

          <Card>
            <div className="hidden h-9 items-center gap-3 border-b border-line px-4 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3 md:flex">
              <span className="w-[92px]">Time</span>
              <span className="w-14">Method</span>
              <span className="w-[68px]">Status</span>
              <span className="min-w-0 flex-1">URL</span>
              <span className="w-52">Rules</span>
              <span className="w-16 text-right">Duration</span>
              <span className="w-16 text-right">Size</span>
            </div>
            {filtered.length === 0 ? (
              <EmptyState
                icon={Search}
                title="No requests match these filters"
                action={
                  <Button
                    onClick={() => {
                      setQuery("");
                      setStatusFilter("all");
                      setRulesOnly(false);
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <ul className="[&>li:first-child]:border-t-0">
                {filtered.map((entry) => (
                  <li key={entry.id} className={cx("border-t border-line", isLive && entry.ts + entry.timeMs > openedAt && "row-in")}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(entry.id)}
                      className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left transition-colors hover:bg-raised/60 md:flex-nowrap md:py-2"
                    >
                      {/* Small screens: method · status · duration · size, then the URL, then rules + time. */}
                      <span className="hidden w-[92px] shrink-0 font-mono text-[12px] text-ink-3 md:block">{formatClock(entry.ts)}</span>
                      <MethodBadge method={entry.method} className="w-14" />
                      <span className="w-[68px] shrink-0">
                        <StatusBadge status={entry.status} outcome={entry.outcome} />
                      </span>
                      <span className="order-1 w-full min-w-0 truncate font-mono text-[12.5px] text-ink md:order-none md:w-auto md:flex-1">
                        {entry.url}
                      </span>
                      <span className="order-2 flex w-full items-center gap-1 md:order-none md:w-52">
                        {entry.applied.length === 0 ? (
                          <span className="text-[12px] text-ink-3">No rules</span>
                        ) : (
                          <AppliedChips entry={entry} />
                        )}
                        <span className="ml-auto font-mono text-[12px] text-ink-3 md:hidden">{formatClock(entry.ts)}</span>
                      </span>
                      <span className="ml-auto w-16 shrink-0 text-right font-mono text-[12px] text-ink-2 md:ml-0">
                        {formatMs(entry.timeMs)}
                      </span>
                      <span className="w-16 shrink-0 text-right font-mono text-[12px] text-ink-2">
                        {entry.outcome === "ok" ? formatBytes(entry.size) : "–"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {isLive ? (
            <p className="text-[13px] text-ink-3">
              The live log keeps the latest {MAX_LOGS} requests in this browser, and trims bodies over 16 KB. Save a session to keep a
              snapshot.
            </p>
          ) : null}
        </>
      )}

      <DetailDrawer
        entry={selected}
        onClose={() => setSelectedId(null)}
        onOpenInClient={openInClient}
        onCreateRule={createRuleFromRequest}
      />

      <PromptDialog
        open={saveName !== null}
        onClose={() => setSaveName(null)}
        title="Save session"
        label="Session name"
        initialValue={saveName ?? ""}
        confirmLabel={`Save ${logs.length} request${logs.length === 1 ? "" : "s"}`}
        onSubmit={(name) => {
          const saved = saveSession(name, getState().logs);
          toast({ tone: "success", message: `Saved “${saved.name}”.` });
        }}
      />
      <ConfirmDialog
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        onConfirm={() => {
          clearLogs();
          setSelectedId(null);
        }}
        title="Clear the live log?"
        confirmLabel={`Clear ${logs.length} request${logs.length === 1 ? "" : "s"}`}
        danger
      >
        This removes every request from the live log. Saved sessions are not affected.
      </ConfirmDialog>
    </div>
  );
}

function AppliedChips({ entry }: { entry: LogEntry }) {
  const types = [...new Set(entry.applied.map((a) => a.type))];
  return (
    <>
      {types.slice(0, 2).map((type) => {
        const visual = RULE_VISUAL[type];
        return (
          <Badge key={type} tone={visual.tone} className="capitalize">
            <visual.icon size={12} aria-hidden="true" />
            {type}
          </Badge>
        );
      })}
      {types.length > 2 ? (
        <Badge title={types.slice(2).join(", ")}>
          +{types.length - 2}
          <span className="sr-only"> more: {types.slice(2).join(", ")}</span>
        </Badge>
      ) : null}
    </>
  );
}

function HeaderTable({ headers, empty }: { headers: Record<string, string>; empty: string }) {
  const rows = Object.entries(headers);
  if (!rows.length) return <p className="text-[13px] text-ink-3">{empty}</p>;
  return (
    <dl className="divide-y divide-line rounded-md border border-line font-mono text-[12.5px]">
      {rows.map(([name, value]) => (
        <div key={name} className="grid gap-x-4 px-3 py-2 sm:grid-cols-[200px_minmax(0,1fr)]">
          <dt className="break-all text-ink-2">{name}</dt>
          <dd className="break-all text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DetailDrawer({
  entry,
  onClose,
  onOpenInClient,
  onCreateRule,
}: {
  entry: LogEntry | null;
  onClose: () => void;
  onOpenInClient: (entry: LogEntry) => void;
  onCreateRule: (entry: LogEntry, type: "redirect" | "body" | "block") => void;
}) {
  const [tab, setTab] = useState<DetailTab>("overview");
  return (
    <Modal
      open={entry !== null}
      onClose={onClose}
      variant="drawer"
      title={
        entry ? (
          <span className="flex min-w-0 items-center gap-2.5">
            <MethodBadge method={entry.method} />
            <StatusBadge status={entry.status} outcome={entry.outcome} />
            <span className="truncate font-mono text-[13px] font-normal">{entry.url}</span>
          </span>
        ) : (
          "Request"
        )
      }
      footer={
        entry ? (
          <div className="flex flex-wrap gap-2">
            <Button icon={Send} onClick={() => onOpenInClient(entry)}>Open in API Client</Button>
            <Button icon={Plus} onClick={() => onCreateRule(entry, "redirect")}>Redirect</Button>
            <Button icon={Plus} onClick={() => onCreateRule(entry, "body")}>Modify body</Button>
            <Button icon={Plus} variant="danger" onClick={() => onCreateRule(entry, "block")}>Block</Button>
          </div>
        ) : undefined
      }
    >
      {entry ? (
        <div className="flex flex-col gap-4">
          <Tabs<DetailTab>
            label="Request details"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "overview", label: "Overview" },
              { id: "request", label: "Request" },
              { id: "response", label: "Response" },
              { id: "rules", label: "Rules", count: entry.applied.length },
            ]}
          />
          {tab === "overview" ? (
            <dl className="grid gap-x-4 gap-y-3 text-[13px] sm:grid-cols-[130px_minmax(0,1fr)]">
              <Row label="Result">
                {entry.outcome === "blocked"
                  ? "Blocked by a rule before it was sent"
                  : entry.outcome === "error"
                    ? "Failed"
                    : `${entry.status} ${entry.statusText}`}
              </Row>
              {entry.error ? <Row label="Error">{entry.error}</Row> : null}
              <Row label="Requested URL" mono>
                {entry.url}
              </Row>
              {entry.finalUrl !== entry.url ? (
                <Row label="Sent to" mono>
                  {entry.finalUrl}
                </Row>
              ) : null}
              <Row label="Started">{new Date(entry.ts).toLocaleString()}</Row>
              <Row label="Duration" mono>
                {formatMs(entry.timeMs)}
              </Row>
              <Row label="Response size" mono>
                {entry.outcome === "ok" ? formatBytes(entry.size) : "–"}
              </Row>
              <Row label="Source">{SOURCE_LABEL[entry.source]}</Row>
              <Row label="Transport">
                {entry.transport === "proxy" ? "Risk server proxy" : entry.transport === "direct" ? "Directly from this browser" : "Not sent"}
              </Row>
            </dl>
          ) : tab === "request" ? (
            <div className="flex flex-col gap-4">
              <Section title="Request headers">
                <HeaderTable headers={entry.reqHeaders} empty="No request headers were set." />
              </Section>
              <Section title="Request body">
                {entry.reqBody ? (
                  <CodeView text={entry.reqBody} json={isJsonText(entry.reqBody)} className="max-h-96" />
                ) : (
                  <p className="text-[13px] text-ink-3">No request body.</p>
                )}
              </Section>
            </div>
          ) : tab === "response" ? (
            entry.outcome !== "ok" ? (
              <p className="text-[13px] text-ink-2">
                {entry.outcome === "blocked" ? "The request was blocked, so there is no response." : "The request failed, so there is no response."}
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                <Section title="Response headers">
                  <HeaderTable headers={entry.resHeaders} empty="No response headers were readable." />
                </Section>
                <Section title="Response body">
                  {entry.resBody ? (
                    <>
                      <CodeView text={entry.resBody} json={isJsonText(entry.resBody)} className="max-h-[480px]" />
                      {entry.resBodyTruncated ? (
                        <p className="mt-2 text-[13px] text-warn">Only the first 16 KB of this body is kept in the log.</p>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-[13px] text-ink-3">Empty or binary body.</p>
                  )}
                </Section>
              </div>
            )
          ) : entry.applied.length ? (
            <ul className="flex flex-col gap-2">
              {entry.applied.map((applied, index) => (
                <li key={`${applied.id}-${index}`} className="flex items-start gap-3 rounded-md border border-line p-2.5">
                  <RuleIcon type={applied.type} size={28} />
                  <div className="min-w-0">
                    <Link
                      href={`/rules/${applied.id}`}
                      className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                    >
                      {applied.name}
                    </Link>
                    <p className="break-all text-[13px] text-ink-2">{applied.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-2">No rule matched this request. It was sent exactly as written.</p>
          )}
        </div>
      ) : null}
    </Modal>
  );
}

function Row({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-ink-3">{label}</dt>
      <dd className={cx("min-w-0 break-all text-ink", mono && "font-mono text-[12.5px]")}>{children}</dd>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-ink-2">{title}</h3>
      {children}
    </section>
  );
}
