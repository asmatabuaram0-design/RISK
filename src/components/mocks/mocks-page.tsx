"use client";

import { CopyPlus, Pencil, Plus, RotateCcw, Search, Send, Server, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CopyButton } from "@/components/code";
import { Menu, useToast } from "@/components/overlays";
import { Badge, Button, Card, EmptyState, MethodBadge, PageHeader, Select, StatusBadge, Switch, TextInput } from "@/components/ui";
import { publishMocks, useSyncState } from "@/lib/mock-sync";
import { newRequest } from "@/lib/normalize";
import { deleteMock, getState, mockBaseUrl, patchMock, setDraft, update, useStore } from "@/lib/store";
import { MOCK_METHODS, type MockEndpoint } from "@/lib/types";
import { cx, randomId } from "@/lib/utils";

function cloneMock(mock: MockEndpoint): MockEndpoint {
  const now = Date.now();
  return {
    ...mock,
    id: randomId(12),
    name: mock.name ? `${mock.name} (copy)` : "",
    path: `${mock.path === "/" ? "" : mock.path}-copy`,
    createdAt: now,
    updatedAt: now,
  };
}

export function SyncBadge() {
  const sync = useSyncState();
  if (sync.status === "error") {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <Badge tone="err">Not published</Badge>
        <Button size="sm" icon={RotateCcw} onClick={() => void publishMocks()}>
          Retry
        </Button>
      </span>
    );
  }
  if (sync.status === "live") {
    return (
      <Badge tone="ok">
        <span className="size-1.5 rounded-full bg-ok" aria-hidden="true" />
        Live
      </Badge>
    );
  }
  return <Badge>Publishing…</Badge>;
}

export function MocksPage() {
  const mocks = useStore((s) => s.mocks);
  const workspaceId = useStore((s) => s.identity.workspaceId);
  const sync = useSyncState();
  const toast = useToast();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState("all");

  const base = mockBaseUrl(workspaceId);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mocks.filter((m) => {
      if (method !== "all" && m.method !== method) return false;
      return !q || `${m.name}\n${m.path}\n${m.status}`.toLowerCase().includes(q);
    });
  }, [mocks, query, method]);

  function remove(mock: MockEndpoint) {
    const index = getState().mocks.findIndex((m) => m.id === mock.id);
    deleteMock(mock.id);
    toast({
      message: `Deleted ${mock.method} ${mock.path}.`,
      action: {
        label: "Undo",
        onClick: () => {
          const current = getState().mocks;
          if (current.some((m) => m.id === mock.id)) return;
          const at = Math.min(Math.max(index, 0), current.length);
          update({ mocks: [...current.slice(0, at), mock, ...current.slice(at)] });
        },
      },
    });
  }

  function duplicate(mock: MockEndpoint) {
    const copy = cloneMock(mock);
    const current = getState().mocks;
    const index = current.findIndex((m) => m.id === mock.id);
    update({ mocks: [...current.slice(0, index + 1), copy, ...current.slice(index + 1)] });
    router.push(`/mocks/${copy.id}`);
  }

  function openInClient(mock: MockEndpoint) {
    setDraft({
      request: {
        ...newRequest(),
        name: mock.name || `${mock.method} ${mock.path}`,
        method: mock.method,
        url: `${base}${mock.path}`,
      },
      collectionId: null,
      savedId: null,
    });
    router.push("/api-client");
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Mock Server"
        description="Each endpoint answers real HTTP requests at your workspace URL. Call them from your app, a phone, or cURL."
        actions={
          <Link
            href="/mocks/new"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-3.5 text-sm font-medium text-accent-ink transition-colors hover:bg-accent-hover sm:h-9"
          >
            <Plus size={16} aria-hidden="true" />
            New endpoint
          </Link>
        }
      />

      <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:px-4">
        <div className="min-w-0 flex-1 basis-72">
          <p className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-3">
            Base URL <SyncBadge />
          </p>
          <p className="mt-1 break-all font-mono text-[13px] text-ink">{base}</p>
          {sync.status === "error" ? (
            <p role="alert" className="mt-1 text-[13px] text-err">
              {sync.error}
            </p>
          ) : null}
        </div>
        <CopyButton text={base} label="Copy base URL" size="md" />
      </Card>

      {mocks.length === 0 ? (
        <Card>
          <EmptyState
            icon={Server}
            title="No mock endpoints yet"
            action={
              <Link
                href="/mocks/new"
                className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-3.5 text-sm font-medium text-accent-ink hover:bg-accent-hover sm:h-9"
              >
                <Plus size={16} aria-hidden="true" />
                New endpoint
              </Link>
            }
          >
            Pick a method and path, choose a status code, write the response, and you get a live URL to call.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 basis-64">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <TextInput
                type="search"
                aria-label="Search endpoints"
                placeholder="Search by path, name or status"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-9"
              />
            </div>
            <Select aria-label="Filter by method" value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="all">All methods</option>
              {MOCK_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
            <p className="ml-auto text-[13px] text-ink-2" aria-live="polite">
              {filtered.length === mocks.length ? `${mocks.length} endpoint${mocks.length === 1 ? "" : "s"}` : `${filtered.length} of ${mocks.length} shown`}
            </p>
          </div>

          <Card>
            {filtered.length === 0 ? (
              <EmptyState
                icon={Search}
                title="No endpoints match"
                action={
                  <Button
                    onClick={() => {
                      setQuery("");
                      setMethod("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <ul className="[&>li:first-child]:border-t-0">
                {filtered.map((mock) => (
                  <li key={mock.id} className="flex items-center gap-1 border-t border-line pl-4 pr-2 transition-colors hover:bg-raised/50">
                    <Link
                      href={`/mocks/${mock.id}`}
                      className={cx("flex min-w-0 flex-1 items-center gap-3 rounded-md py-3", !mock.enabled && "opacity-60")}
                    >
                      <MethodBadge method={mock.method} className="w-14" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[13px] text-ink">{mock.path}</span>
                        {mock.name ? <span className="block truncate text-[13px] text-ink-2">{mock.name}</span> : null}
                      </span>
                      {mock.delayMs > 0 ? (
                        <span className="hidden sm:block">
                          <Badge>+{mock.delayMs} ms</Badge>
                        </span>
                      ) : null}
                      <StatusBadge status={mock.status} />
                    </Link>
                    <Switch
                      checked={mock.enabled}
                      onChange={(enabled) => patchMock(mock.id, { enabled })}
                      label={`${mock.enabled ? "Disable" : "Enable"} ${mock.method} ${mock.path}`}
                    />
                    <span className="hidden sm:block">
                      <CopyButton text={`${base}${mock.path}`} label="Copy URL" />
                    </span>
                    <Menu
                      label={`Actions for ${mock.method} ${mock.path}`}
                      items={[
                        { label: "Edit", icon: Pencil, onSelect: () => router.push(`/mocks/${mock.id}`) },
                        { label: "Open in API Client", icon: Send, onSelect: () => openInClient(mock) },
                        { label: "Duplicate", icon: CopyPlus, onSelect: () => duplicate(mock) },
                        "divider",
                        { label: "Delete", icon: Trash2, danger: true, onSelect: () => remove(mock) },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <p className="text-[13px] text-ink-3">
            Paths can contain parameters such as <span className="font-mono">/users/:id</span>. Disabled endpoints return 404. Mock URLs
            belong to this browser&rsquo;s workspace.
          </p>
        </>
      )}
    </div>
  );
}
