"use client";

import { Download, LogOut, RotateCcw, ShieldCheck, Trash2, TriangleAlert, Upload, UserRound } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { CopyButton } from "@/components/code";
import { ConfirmDialog, Modal, useToast } from "@/components/overlays";
import { Badge, Button, Card, PageHeader, Segmented, Switch } from "@/components/ui";
import type { HostCheck } from "@/lib/head-script";
import {
  applyImport,
  buildBackup,
  eraseEverything,
  parseImport,
  patchSettings,
  resetToSamples,
  setDataCollection,
  setTheme,
  signInLocally,
  signOut,
  useStore,
  type PortableData,
  type ThemeChoice,
} from "@/lib/store";
import type { TransportMode } from "@/lib/types";
import { downloadFile, formatBytes, isoDate } from "@/lib/utils";

function SettingCard({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-[16px] font-medium text-ink">{title}</h2>
      {description ? <p className="mt-1 max-w-2xl text-ink-2">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

function IdRow({ label, value, action }: { label: string; value: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-[13px] text-ink-3">{label}</p>
        <p className="break-all font-mono text-[12.5px] text-ink">{value}</p>
      </div>
      {action}
    </div>
  );
}

export function SettingsPage() {
  const identity = useStore((s) => s.identity);
  const settings = useStore((s) => s.settings);
  const theme = useStore((s) => s.theme);
  const rules = useStore((s) => s.rules);
  const groups = useStore((s) => s.groups);
  const mocks = useStore((s) => s.mocks);
  const collections = useStore((s) => s.collections);
  const logs = useStore((s) => s.logs);
  const sessions = useStore((s) => s.sessions);
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [pending, setPending] = useState<{ data: PortableData; fileName: string } | null>(null);
  const [confirm, setConfirm] = useState<"samples" | "erase" | "replace" | null>(null);
  const [hostCheck] = useState<HostCheck | null>(
    () => (window as unknown as { __riskHost?: HostCheck }).__riskHost ?? null,
  );

  const telemetryOn = identity.dataCollectionStatus !== "disabled";
  const requestCount = collections.reduce((sum, c) => sum + c.requests.length, 0);

  const storageUsed = useMemo(() => {
    let total = 0;
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i) ?? "";
        if (key.startsWith("risk.") || key.startsWith("__risk_") || key === "dataCollectionStatus") {
          total += key.length + (window.localStorage.getItem(key)?.length ?? 0);
        }
      }
    } catch {
      total = 0;
    }
    return total * 2; // localStorage stores UTF-16
    // Recomputed whenever any stored slice changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules, groups, mocks, collections, logs, sessions, settings, identity, theme]);

  function exportBackup() {
    downloadFile(`risk-backup-${isoDate()}.json`, buildBackup());
    toast({
      tone: "success",
      message: `Backup downloaded: ${rules.length} rules, ${mocks.length} mocks, ${requestCount} saved requests.`,
    });
  }

  async function chooseFile(file: File) {
    try {
      setPending({ data: parseImport(await file.text()), fileName: file.name });
    } catch (error) {
      toast({ tone: "error", message: error instanceof Error ? error.message : "That file could not be read." });
    }
  }

  function restore(mode: "merge" | "replace") {
    if (!pending) return;
    applyImport(pending.data, mode);
    setPending(null);
    toast({ tone: "success", message: mode === "merge" ? "Backup merged into your data." : "Your data was replaced with the backup." });
  }

  const pendingCounts = pending
    ? [
        `${pending.data.rules.length} rule${pending.data.rules.length === 1 ? "" : "s"}`,
        `${pending.data.groups.length} group${pending.data.groups.length === 1 ? "" : "s"}`,
        `${pending.data.mocks.length} mock endpoint${pending.data.mocks.length === 1 ? "" : "s"}`,
        `${pending.data.collections.length} collection${pending.data.collections.length === 1 ? "" : "s"}`,
      ]
    : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Settings"
        description="Everything Risk stores lives in this browser. Nothing here is locked, and there is no account to manage."
        actions={
          <Badge tone="accent" className="h-7 px-2.5 text-[13px] font-bold">
            100% Free Forever
          </Badge>
        }
      />

      <SettingCard title="Appearance">
        <Segmented<ThemeChoice>
          label="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: "system", label: "Match system" },
            { value: "dark", label: "Dark" },
            { value: "light", label: "Light" },
          ]}
        />
      </SettingCard>

      <SettingCard
        title="Privacy"
        description={
          <>
            Risk has one telemetry event, <span className="font-mono text-[13px]">extension_uninstalled</span>. It is sent when the{" "}
            <Link href="/goodbye" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
              goodbye page
            </Link>{" "}
            opens, and contains your device ID, your user ID if you have one, and the date. Your rules, mocks, requests and logs are never
            included.
          </>
        }
      >
        <div className="flex items-center justify-between gap-4 rounded-md border border-line p-3">
          <div>
            <p className="font-medium text-ink">Share the uninstall event</p>
            <p className="text-[13px] text-ink-2">
              {telemetryOn ? "On. Turn this off and Risk sends nothing at all." : "Off. Risk sends no telemetry of any kind."}
            </p>
            <p className="mt-1 font-mono text-[12px] text-ink-3">dataCollectionStatus = &quot;{identity.dataCollectionStatus}&quot;</p>
          </div>
          <Switch checked={telemetryOn} onChange={setDataCollection} label="Share the uninstall telemetry event" />
        </div>

        <div className="mt-4">
          <IdRow label="Device ID (__risk_deviceId)" value={identity.deviceId} action={<CopyButton text={identity.deviceId} />} />
          <IdRow
            label="User ID (__risk_uid)"
            value={identity.uid || "Not signed in"}
            action={
              identity.uid ? (
                <Button
                  size="sm"
                  icon={LogOut}
                  onClick={() => {
                    signOut();
                    toast({ message: "Signed out. Your data in this browser is unchanged." });
                  }}
                >
                  Sign out
                </Button>
              ) : (
                <Button
                  size="sm"
                  icon={UserRound}
                  onClick={() => {
                    signInLocally();
                    toast({ tone: "success", message: "Local identity created." });
                  }}
                >
                  Create local identity
                </Button>
              )
            }
          />
        </div>
        <p className="mt-3 text-[13px] text-ink-3">
          Risk has no accounts or passwords. A user ID is a random local identifier, only needed to pair with the desktop app through the{" "}
          <Link href="/auth/desktop" className="underline underline-offset-2 hover:text-ink">
            desktop sign-in bridge
          </Link>
          .
        </p>
      </SettingCard>

      <SettingCard
        title="Request transport"
        description="How the API Client and the recorder send requests. Requests to this app's own mock URLs always go straight from the browser."
      >
        <Segmented<TransportMode>
          label="Request transport"
          value={settings.transport}
          onChange={(transport) => patchSettings({ transport })}
          options={[
            { value: "auto", label: "Automatic" },
            { value: "proxy", label: "Server proxy" },
            { value: "direct", label: "Browser" },
          ]}
        />
        <p className="mt-3 max-w-2xl text-[13px] text-ink-2">
          {settings.transport === "auto"
            ? "Public URLs go through the Risk server proxy, so CORS never gets in the way. localhost and private network addresses are called directly from your browser."
            : settings.transport === "proxy"
              ? "Everything goes through the Risk server proxy. It cannot reach localhost or private network addresses."
              : "Everything is sent directly from your browser. Servers that do not allow cross-origin requests will fail, and some headers (Cookie, User-Agent, Host) cannot be set."}
        </p>
      </SettingCard>

      <SettingCard
        title="Backup and restore"
        description="Download every rule, group, mock endpoint and API collection as one JSON file, and bring it back any time, in any browser."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={Download} onClick={exportBackup}>
            Export backup (.json)
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void chooseFile(file);
            }}
          />
          <Button icon={Upload} onClick={() => fileRef.current?.click()}>
            Import backup…
          </Button>
        </div>
        <p className="mt-3 text-[13px] text-ink-2">
          Currently stored: {rules.length} rules in {groups.length} groups, {mocks.length} mock endpoints, {requestCount} saved requests in{" "}
          {collections.length} collections, {logs.length} logged requests and {sessions.length} saved sessions, using about{" "}
          {formatBytes(storageUsed)} of browser storage.
        </p>
        <p className="mt-1 text-[13px] text-ink-3">
          Backups include any credentials saved in API requests. Network logs and sessions are not part of a backup; export those as HAR
          from Network Logs.
        </p>
      </SettingCard>

      {hostCheck ? (
        <SettingCard
          title="Host validation"
          description="On every page load Risk checks the host it is served from. Only app.risk.io, beta.risk.io, localhost, risk-dev* subdomains and numeric IP addresses are authorised; legacy domains are forwarded to the main app with their path, query and hash."
        >
          <div className="flex items-start gap-3 rounded-md border border-line p-3">
            {hostCheck.allowed ? (
              <ShieldCheck size={18} className="mt-0.5 shrink-0 text-ok" aria-hidden="true" />
            ) : (
              <TriangleAlert size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
            )}
            <div className="min-w-0 text-[13px]">
              <p className="break-all font-mono text-ink">{hostCheck.host}</p>
              <p className="mt-0.5 text-ink-2">
                {hostCheck.allowed
                  ? "This host is on the allowlist."
                  : hostCheck.enforced
                    ? `This host is not on the allowlist and will be redirected to ${hostCheck.appUrl}.`
                    : `This host is not on the allowlist. Redirecting is switched off for this deployment, so the app stays usable here. With RISK_ENFORCE_HOST_ALLOWLIST=true, visitors would be sent to ${hostCheck.appUrl}.`}
              </p>
            </div>
          </div>
        </SettingCard>
      ) : null}

      <SettingCard title="Reset" description="These replace or remove data stored in this browser. Export a backup first if you want to keep it.">
        <div className="flex flex-wrap gap-2">
          <Button icon={RotateCcw} onClick={() => setConfirm("samples")}>
            Restore sample data
          </Button>
          <Button variant="danger" icon={Trash2} onClick={() => setConfirm("erase")}>
            Erase all data
          </Button>
        </div>
      </SettingCard>

      <Modal
        open={pending !== null}
        onClose={() => setPending(null)}
        title="Import backup"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => setConfirm("replace")}>
              Replace my data
            </Button>
            <Button variant="primary" onClick={() => restore("merge")}>
              Merge
            </Button>
          </>
        }
      >
        {pending ? (
          <div className="flex flex-col gap-3 text-ink-2">
            <p>
              <span className="break-all font-mono text-[13px] text-ink">{pending.fileName}</span> contains {pendingCounts.join(", ")}.
            </p>
            <p>
              <strong className="font-medium text-ink">Merge</strong> adds them alongside what you already have.{" "}
              <strong className="font-medium text-ink">Replace</strong> removes your current rules, groups, mocks and collections first.
            </p>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirm === "replace"}
        onClose={() => setConfirm(null)}
        onConfirm={() => restore("replace")}
        title="Replace all current data?"
        confirmLabel="Replace my data"
        danger
      >
        Your {rules.length} rules, {mocks.length} mock endpoints and {collections.length} collections will be removed and replaced with the
        contents of the backup. This cannot be undone.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "samples"}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          resetToSamples();
          toast({ tone: "success", message: "Sample rules, mocks and collections restored." });
        }}
        title="Restore sample data?"
        confirmLabel="Restore samples"
        danger
      >
        This replaces your rules, groups, mock endpoints and collections with the original samples, and clears the network log and saved
        sessions. This cannot be undone.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "erase"}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          eraseEverything();
          toast({ message: "All rules, mocks, collections, logs and sessions were erased." });
        }}
        title="Erase all data?"
        confirmLabel="Erase everything"
        danger
      >
        This permanently removes every rule, group, mock endpoint, collection, logged request and saved session from this browser. Your
        mock URLs will stop responding. This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
