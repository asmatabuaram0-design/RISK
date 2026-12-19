"use client";

import {
  Activity,
  Download,
  Infinity as InfinityIcon,
  Menu as MenuIcon,
  Moon,
  Puzzle,
  Send,
  Server,
  Settings,
  Shuffle,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Modal } from "@/components/overlays";
import { activeRules } from "@/lib/engine";
import { publishMocks } from "@/lib/mock-sync";
import { setTheme, useStore } from "@/lib/store";
import { cx } from "@/lib/utils";
import { Button, IconButton, LogoMark, PageSkeleton } from "./ui";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  countLabel?: string;
  also?: string[];
}

const EXTENSION_FILES = ["manifest.json", "background.js", "sync.js", "popup.html", "popup.js", "icon.png"] as const;

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>;
}

function subscribeToBrowserCapabilities() {
  return () => {};
}

function getDirectoryPickerSupport(): boolean {
  if (typeof window === "undefined" || !window.isSecureContext) return false;
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function";
}

function getServerDirectoryPickerSupport(): boolean {
  return false;
}

function useNav(): Array<{ heading: string; items: NavItem[] }> {
  const ready = useStore((s) => s.ready);
  const rules = useStore((s) => s.rules);
  const groups = useStore((s) => s.groups);
  const mocks = useStore((s) => s.mocks);
  const logs = useStore((s) => s.logs);
  const active = activeRules(rules, groups).length;
  return [
    {
      heading: "Intercept",
      items: [
        { href: "/rules", label: "HTTP Rules", icon: Shuffle, count: ready ? active : undefined, countLabel: "active" },
        { href: "/mocks", label: "Mock Server", icon: Server, count: ready ? mocks.length : undefined, countLabel: "endpoints" },
      ],
    },
    {
      heading: "Debug",
      items: [
        { href: "/api-client", label: "API Client", icon: Send },
        { href: "/sessions", label: "Network Logs", icon: Activity, count: ready && logs.length ? logs.length : undefined, countLabel: "requests" },
      ],
    },
    {
      heading: "Workspace",
      items: [
        { href: "/pricing", label: "Pricing", icon: InfinityIcon, also: ["/plans"] },
        { href: "/settings", label: "Settings", icon: Settings },
      ],
    },
  ];
}

function ThemeToggle() {
  return (
    <button
      type="button"
      aria-label="Switch between dark and light theme"
      title="Switch theme"
      onClick={() => setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark")}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-raised hover:text-ink"
    >
      <Sun size={16} aria-hidden="true" className="hidden dark:block" />
      <Moon size={16} aria-hidden="true" className="dark:hidden" />
    </button>
  );
}

function FreeBadge({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/pricing"
      onClick={onNavigate}
      className="group block overflow-hidden rounded-lg border border-line bg-bg transition-colors hover:border-line-strong"
    >
      <span className="hazard block h-1.5" aria-hidden="true" />
      <span className="block px-3 py-2.5">
        <span className="block text-[13px] font-bold tracking-[0.01em] text-ink">100% Free Forever</span>
        <span className="mt-0.5 block text-[12px] leading-4 text-ink-2">Every feature unlocked. No limits, no upgrades.</span>
      </span>
    </Link>
  );
}

function NavContent({
  onNavigate,
  extensionInstalled,
  onInstallClick,
}: {
  onNavigate?: () => void;
  extensionInstalled: boolean;
  onInstallClick: () => void;
}) {
  const pathname = usePathname();
  const sections = useNav();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
        <Link href="/rules" onClick={onNavigate} className="flex items-center gap-2.5 rounded-md" aria-label="Risk home">
          <LogoMark size={26} />
          <span className="text-[19px] font-black tracking-[-0.02em] text-ink">Risk</span>
        </Link>
        <ThemeToggle />
      </div>
      <nav aria-label="Main" className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4 pt-2">
        {sections.map((section) => (
          <div key={section.heading} className="mb-4">
            <p className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3">{section.heading}</p>
            <ul className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const current = [item.href, ...(item.also ?? [])].some(
                  (href) => pathname === href || pathname.startsWith(`${href}/`),
                );
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={current ? "page" : undefined}
                      className={cx(
                        "relative flex h-10 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors lg:h-9",
                        current ? "bg-raised font-medium text-ink" : "text-ink-2 hover:bg-raised hover:text-ink",
                      )}
                    >
                      {current ? <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent" aria-hidden="true" /> : null}
                      <item.icon size={16} aria-hidden="true" className="shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.count !== undefined ? (
                        <span
                          className="rounded-full bg-bg px-1.5 font-mono text-[11px] text-ink-2"
                          title={`${item.count} ${item.countLabel}`}
                        >
                          {item.count}
                          <span className="sr-only"> {item.countLabel}</span>
                        </span>
                      ) : item.href === "/pricing" ? (
                        <span className="rounded bg-accent px-1.5 text-[11px] font-bold text-accent-ink">$0</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="shrink-0 px-3 pb-3">
        {extensionInstalled ? (
          <div
            role="status"
            className="flex h-10 items-center gap-2 rounded-md border border-ok/40 bg-ok-soft px-3 text-[13px] font-medium text-ok"
          >
            <span className="size-2 rounded-full bg-ok" aria-hidden="true" />
            Extension Connected
          </div>
        ) : (
          <Button variant="primary" icon={Puzzle} className="w-full" onClick={onInstallClick}>
            Install Chrome Extension
          </Button>
        )}
      </div>
      <div className="shrink-0 p-3">
        <FreeBadge onNavigate={onNavigate} />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const ready = useStore((s) => s.ready);
  const mocks = useStore((s) => s.mocks);
  const [navOpen, setNavOpen] = useState(false);
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [creatingExtensionFolder, setCreatingExtensionFolder] = useState(false);
  const [extensionFolderMessage, setExtensionFolderMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const supportsDirectoryPicker = useSyncExternalStore(
    subscribeToBrowserCapabilities,
    getDirectoryPickerSupport,
    getServerDirectoryPickerSupport,
  );
  const drawerRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const updateStatus = () => {
      setExtensionInstalled(root.getAttribute("data-risk-extension") === "installed");
    };
    updateStatus();
    const observer = new MutationObserver(updateStatus);
    observer.observe(root, { attributes: true, attributeFilter: ["data-risk-extension"] });
    return () => observer.disconnect();
  }, []);

  async function createUnpackedExtension() {
    const pickerWindow = window as DirectoryPickerWindow;
    if (!pickerWindow.showDirectoryPicker) {
      setExtensionFolderMessage({ tone: "error", text: "Direct folder creation is not supported in this browser. Download the ZIP instead." });
      return;
    }

    setCreatingExtensionFolder(true);
    setExtensionFolderMessage(null);
    try {
      const parentDirectory = await pickerWindow.showDirectoryPicker({ mode: "readwrite" });
      let extensionDirectory: FileSystemDirectoryHandle;
      try {
        await parentDirectory.getDirectoryHandle("risk-extension");
        throw new Error('A "risk-extension" folder already exists in that location. Choose another folder or rename the existing one.');
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== "NotFoundError") throw error;
        extensionDirectory = await parentDirectory.getDirectoryHandle("risk-extension", { create: true });
      }

      const files = await Promise.all(
        EXTENSION_FILES.map(async (name) => {
          const response = await fetch(`/extension-files/${name}`, { cache: "no-store" });
          if (!response.ok) throw new Error(`Could not download ${name} (HTTP ${response.status}).`);
          return { name, contents: await response.blob() };
        }),
      );

      for (const file of files) {
        const handle = await extensionDirectory.getFileHandle(file.name, { create: true });
        const writable = await handle.createWritable();
        await writable.write(file.contents);
        await writable.close();
      }

      setExtensionFolderMessage({
        tone: "success",
        text: "تم إنشاء مجلد risk-extension مفكوكاً وجاهزاً! افتح chrome://extensions واضغط Load unpacked واختر المجلد مباشرة",
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setExtensionFolderMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not create the unpacked extension folder. Try downloading the ZIP instead.",
      });
    } finally {
      setCreatingExtensionFolder(false);
    }
  }

  // Keep the live mock server in step with the mocks saved in this browser.
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => void publishMocks(), 250);
    return () => window.clearTimeout(timer);
  }, [ready, mocks]);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (navOpen && !dialog.open) dialog.showModal();
    if (!navOpen && dialog.open) dialog.close();
  }, [navOpen]);

  return (
    <div className="min-h-dvh lg:pl-60">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-ink"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 border-r border-line bg-surface lg:block">
        <NavContent
          extensionInstalled={extensionInstalled}
          onInstallClick={() => setInstallModalOpen(true)}
        />
      </aside>

      <div className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface px-2 lg:hidden">
        <IconButton label="Open navigation" icon={MenuIcon} className="size-10" onClick={() => setNavOpen(true)} />
        <Link href="/rules" className="flex items-center gap-2 rounded-md" aria-label="Risk home">
          <LogoMark size={24} />
          <span className="text-[18px] font-black tracking-[-0.02em]">Risk</span>
        </Link>
        <Link
          href="/pricing"
          className="ml-auto mr-1 rounded bg-accent px-2 py-1 text-[11px] font-bold uppercase tracking-[0.04em] text-accent-ink"
        >
          100% Free Forever
        </Link>
      </div>

      <dialog
        ref={drawerRef}
        aria-label="Navigation"
        onClose={() => setNavOpen(false)}
        onClick={(event) => {
          if (event.target === drawerRef.current) setNavOpen(false);
        }}
        className="m-0 h-dvh max-h-dvh w-72 max-w-[85vw] border-r border-line bg-surface p-0 text-ink lg:hidden"
      >
        {navOpen ? (
          <div className="relative h-dvh">
            <NavContent
              onNavigate={() => setNavOpen(false)}
              extensionInstalled={extensionInstalled}
              onInstallClick={() => setInstallModalOpen(true)}
            />
            <IconButton
              label="Close navigation"
              icon={X}
              className="absolute right-12 top-2.5"
              onClick={() => setNavOpen(false)}
            />
          </div>
        ) : null}
      </dialog>

      <Modal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        title="Install the Risk Chrome Extension"
      >
        <div className="flex flex-col gap-4 text-[14px] text-ink-2">
          <p>Create a ready-to-load extension folder directly on your device:</p>
          {supportsDirectoryPicker ? (
            <Button
              variant="primary"
              icon={Download}
              loading={creatingExtensionFolder}
              onClick={() => void createUnpackedExtension()}
            >
              {creatingExtensionFolder ? "Creating unpacked folder…" : "Create unpacked extension folder"}
            </Button>
          ) : (
            <p className="rounded-md bg-raised px-3 py-2 text-[13px] text-ink-2">
              This browser cannot create a folder directly. Use the ZIP download below instead.
            </p>
          )}
          {extensionFolderMessage ? (
            <p
              role={extensionFolderMessage.tone === "error" ? "alert" : "status"}
              className={cx(
                "rounded-md px-3 py-2 text-[13px]",
                extensionFolderMessage.tone === "success" ? "bg-ok-soft text-ok" : "bg-err-soft text-err",
              )}
            >
              {extensionFolderMessage.text}
            </p>
          ) : null}
          <a
            href="/risk-extension.zip"
            download
            className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-md border border-line-strong bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:bg-raised"
          >
            <Download size={16} aria-hidden="true" />
            Download extension ZIP (fallback)
          </a>
          <ol className="list-decimal space-y-2 pl-5">
            <li>If using the ZIP fallback, extract it to a folder.</li>
            <li>
              Open <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[13px] text-ink">chrome://extensions</code>.
            </li>
            <li>Turn on Developer mode, select Load unpacked, and choose the extracted folder.</li>
          </ol>
          <p className="text-[13px] text-ink-3">Reload Risk after installation; this sidebar will show Extension Connected.</p>
        </div>
      </Modal>

      <main id="main" className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {children}
      </main>
    </div>
  );
}

/** Renders children only once localStorage has been read, so pages never flash empty data. */
export function Ready({ children }: { children: ReactNode }) {
  const ready = useStore((s) => s.ready);
  return ready ? <>{children}</> : <PageSkeleton />;
}
