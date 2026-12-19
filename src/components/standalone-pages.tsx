"use client";

import { CircleCheck, RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CopyButton } from "@/components/code";
import { Button, LogoMark } from "@/components/ui";
import { signInLocally } from "@/lib/store";
import { isoDate } from "@/lib/utils";

function Standalone({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-md">
        <Link href="/rules" className="mb-8 inline-flex items-center gap-2.5 rounded-md" aria-label="Risk home">
          <LogoMark size={30} />
          <span className="text-[21px] font-black tracking-[-0.02em] text-ink">Risk</span>
        </Link>
        {children}
      </div>
    </main>
  );
}

/* ───────────── /goodbye/ : uninstall tracking ───────────── */

type BeaconState = "pending" | "sent" | "failed" | "disabled" | "headless" | "already";

/**
 * Logs `extension_uninstalled` once per browser session, unless the browser is
 * headless/automated or the user disabled data collection.
 */
function trackUninstall(): BeaconState {
  let deviceId: string | null = null;
  let uid: string | null = null;
  let dataCollectionStatus: string | null = null;
  try {
    deviceId = window.localStorage.getItem("__risk_deviceId");
    uid = window.localStorage.getItem("__risk_uid");
    dataCollectionStatus = window.localStorage.getItem("dataCollectionStatus");
  } catch {
    /* storage unavailable: treat ids as unknown */
  }
  const headless = navigator.webdriver === true || /HeadlessChrome/.test(navigator.userAgent);
  if (headless) return "headless";
  if (dataCollectionStatus === "disabled") return "disabled";
  try {
    if (window.sessionStorage.getItem("risk.goodbyeSent")) return "already";
  } catch {
    /* ignore */
  }
  const payload = JSON.stringify({
    event: "extension_uninstalled",
    device_id: deviceId,
    user_id: uid,
    date: isoDate(new Date()), // YYYY-MM-DD
  });
  const queued =
    typeof navigator.sendBeacon === "function" &&
    navigator.sendBeacon("/api/telemetry", new Blob([payload], { type: "application/json" }));
  if (!queued) return "failed";
  try {
    window.sessionStorage.setItem("risk.goodbyeSent", "1");
  } catch {
    /* ignore */
  }
  return "sent";
}

const BEACON_NOTE: Record<BeaconState, string> = {
  pending: "",
  sent: "One uninstall event was sent: your device ID, your user ID if you had one, and today’s date. Nothing else.",
  already: "The uninstall event for this visit was already sent. Nothing new was sent.",
  failed: "The uninstall event could not be queued by this browser, so nothing was sent.",
  disabled: "Data collection is turned off in your settings, so nothing was sent.",
  headless: "This looks like an automated browser, so no uninstall event was sent.",
};

export function GoodbyePage() {
  const [state, setState] = useState<BeaconState>("pending");
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    setState(trackUninstall());
  }, []);

  return (
    <Standalone>
      <h1 className="text-[30px] font-black leading-tight tracking-[-0.02em] text-ink">Sorry to see you go.</h1>
      <p className="mt-3 text-[15px] leading-6 text-ink-2">
        The Risk extension has been removed from this browser. Your rules, mock endpoints and API collections are still saved here, so
        nothing is lost if you come back.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link
          href="/rules"
          className="inline-flex h-10 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:bg-accent-hover"
        >
          Open the Risk web app
        </Link>
        <Link
          href="/settings"
          className="inline-flex h-10 items-center rounded-md border border-line-strong px-4 text-sm font-medium text-ink transition-colors hover:bg-raised"
        >
          Export a backup
        </Link>
      </div>
      <p aria-live="polite" className="mt-8 min-h-10 border-t border-line pt-4 text-[13px] leading-5 text-ink-3">
        {BEACON_NOTE[state]}
      </p>
    </Standalone>
  );
}

/* ───────────── /auth/desktop : desktop app & extension auth bridge ───────────── */

type AuthPhase =
  | { step: "redirecting" }
  | { step: "signed-in"; code: string; delivered: boolean }
  | { step: "error"; message: string; code?: string };

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

async function runDesktopSignIn(): Promise<AuthPhase> {
  const params = new URLSearchParams(window.location.search);
  const state = (params.get("state") ?? "").slice(0, 200);
  const portRaw = params.get("port");
  const port = portRaw && /^\d{2,5}$/.test(portRaw) ? Number(portRaw) : null;
  const validPort = port !== null && port >= 1024 && port <= 65535 ? port : null;

  // Risk has no passwords: signing in means making sure this browser has a
  // local identity (__risk_uid), then issuing a one-time code for the app.
  const uid = signInLocally();
  const [response] = await Promise.all([
    fetch("/api/auth/desktop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, state: state || undefined }),
    }),
    sleep(900),
  ]);
  const data = (await response.json().catch(() => ({}))) as { ok?: boolean; code?: string; error?: string };
  if (!response.ok || !data.ok || !data.code) {
    return { step: "error", message: data.error || "Sign-in is temporarily unavailable. Try again in a moment." };
  }

  if (validPort === null) return { step: "signed-in", code: data.code, delivered: false };

  // Hand the code to the desktop app. Only the loopback interface is ever
  // contacted, so a crafted link cannot send the code to another host.
  const callback = `http://127.0.0.1:${validPort}/auth/callback?code=${encodeURIComponent(data.code)}&state=${encodeURIComponent(state)}`;
  try {
    await fetch(callback, { mode: "no-cors", cache: "no-store" });
    return { step: "signed-in", code: data.code, delivered: true };
  } catch {
    return {
      step: "error",
      code: data.code,
      message: `The Risk desktop app did not answer on port ${validPort}. Make sure it is open, then try again or paste the code below into it.`,
    };
  }
}

export function DesktopAuthPage() {
  const [phase, setPhase] = useState<AuthPhase>({ step: "redirecting" });
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    if (started.current === attempt) return;
    started.current = attempt;
    let cancelled = false;
    runDesktopSignIn()
      .then((next) => {
        if (!cancelled) setPhase(next);
      })
      .catch(() => {
        if (!cancelled) setPhase({ step: "error", message: "Sign-in could not be completed. Check your connection and try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function retry() {
    setPhase({ step: "redirecting" });
    setAttempt((n) => n + 1);
  }

  return (
    <Standalone>
      <div aria-live="polite">
        {phase.step === "redirecting" ? (
          <div className="flex items-center gap-3">
            <span className="size-5 shrink-0 animate-spin rounded-full border-2 border-line-strong border-t-accent" aria-hidden="true" />
            <h1 className="text-[20px] font-medium text-ink">Redirecting to sign in...</h1>
          </div>
        ) : phase.step === "signed-in" ? (
          <>
            <h1 className="flex items-center gap-2.5 text-[30px] font-black leading-tight tracking-[-0.02em] text-ink">
              <CircleCheck size={28} className="shrink-0 text-ok" aria-hidden="true" />
              Signed in
            </h1>
            <p className="mt-3 text-[15px] leading-6 text-ink-2">
              You are now signed in to the Risk desktop app. You can safely close this tab.
            </p>
            {!phase.delivered ? (
              <div className="mt-6 rounded-lg border border-line bg-surface p-4">
                <p className="text-[13px] leading-5 text-ink-2">
                  This link did not include a desktop app callback, so the app could not be notified automatically. If it is still
                  waiting, paste this one-time code into it. The code works once and expires in 5 minutes.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-md bg-bg px-3 py-2 font-mono text-[12.5px] text-ink">{phase.code}</code>
                  <CopyButton text={phase.code} label="Copy code" />
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <h1 className="flex items-center gap-2.5 text-[24px] font-bold leading-tight text-ink">
              <TriangleAlert size={24} className="shrink-0 text-warn" aria-hidden="true" />
              Sign-in did not finish
            </h1>
            <p className="mt-3 text-[15px] leading-6 text-ink-2">{phase.message}</p>
            {phase.code ? (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md bg-surface px-3 py-2 font-mono text-[12.5px] text-ink">{phase.code}</code>
                <CopyButton text={phase.code} label="Copy code" />
              </div>
            ) : null}
            <div className="mt-6">
              <Button variant="primary" icon={RotateCcw} onClick={retry}>
                Try again
              </Button>
            </div>
          </>
        )}
      </div>
    </Standalone>
  );
}
