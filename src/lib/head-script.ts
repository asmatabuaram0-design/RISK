import { APP_TITLE } from "./types";

export interface HeadConfig {
  /** Canonical app URL. Always normalised to end with "/". */
  appUrl: string;
  /** Retired domains that must forward to appUrl, keeping path, query and hash. */
  legacyHosts: string[];
  /** Extra hosts allowed on top of the built-in allowlist (self-hosting, previews). */
  extraHosts: string[];
  /** When false, an unauthorised host is reported on window.__riskHost but not redirected. */
  enforce: boolean;
  title: string;
}

export interface HostCheck {
  host: string;
  allowed: boolean;
  enforced: boolean;
  legacy: boolean;
  appUrl: string;
}

/**
 * Runs first thing in <head>, before anything renders.
 *
 * IMPORTANT: this function is serialised with .toString() and inlined into the
 * page, so it must stay fully self-contained (no imports, no outer variables)
 * and use plain ES5 syntax.
 */
export function headBootstrap(w: any, cfg: HeadConfig): void {
  var loc = w.location;
  var doc = w.document;
  var host = String(loc.hostname || "").toLowerCase();

  // The redirect base must end with "/". Combined with slicing the leading
  // slash off the pathname, a path such as "//evil.com" can only ever become
  // "https://app.risk.io//evil.com" (same origin) — never a protocol-relative
  // or attacker-controlled URL. This closes the open-redirect hole.
  var appUrl = cfg.appUrl;
  if (appUrl.charAt(appUrl.length - 1) !== "/") appUrl += "/";

  var check: HostCheck = { host: host, allowed: false, enforced: cfg.enforce, legacy: false, appUrl: appUrl };
  w.__riskHost = check;

  // 1. Legacy domain → canonical domain, preserving pathname, search and hash.
  if (cfg.legacyHosts.indexOf(host) !== -1) {
    check.legacy = true;
    loc.replace(appUrl + loc.pathname.slice(1) + loc.search + loc.hash);
    return;
  }

  // 2. Host allowlist: production, beta, localhost, risk-dev* preview
  //    subdomains and numeric IP addresses.
  var isNumericIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[[0-9a-f:.]+\]$/.test(host);
  check.allowed =
    host === "app.risk.io" ||
    host === "beta.risk.io" ||
    host === "localhost" ||
    host.indexOf("risk-dev") === 0 ||
    isNumericIp ||
    cfg.extraHosts.indexOf(host) !== -1;
  if (!check.allowed && cfg.enforce) {
    loc.replace(appUrl);
    return;
  }

  // 3. Theme, applied before first paint so there is no flash.
  var theme = "";
  try {
    theme = w.localStorage.getItem("risk.theme") || "";
  } catch (e) {
    theme = "";
  }
  if (theme !== "dark" && theme !== "light") {
    theme = w.matchMedia && w.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  doc.documentElement.setAttribute("data-theme", theme);

  // 4. Branding: inject the favicon, and make sure a title is always present.
  var icon = doc.createElement("link");
  icon.rel = "icon";
  icon.type = "image/png";
  icon.href = "/favicon.png";
  doc.head.appendChild(icon);
  var touch = doc.createElement("link");
  touch.rel = "apple-touch-icon";
  touch.href = "/icons/icon-192.png";
  doc.head.appendChild(touch);
  doc.addEventListener("DOMContentLoaded", function () {
    if (!doc.title) doc.title = cfg.title;
  });
}

function csv(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  return value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function headConfigFromEnv(): HeadConfig {
  let appUrl = process.env.RISK_APP_URL || "https://app.risk.io/";
  if (!appUrl.endsWith("/")) appUrl += "/";
  return {
    appUrl,
    legacyHosts: csv(process.env.RISK_LEGACY_HOSTS, ["app.risk.in"]),
    extraHosts: csv(process.env.RISK_EXTRA_ALLOWED_HOSTS, []),
    enforce: process.env.RISK_ENFORCE_HOST_ALLOWLIST === "true",
    title: APP_TITLE,
  };
}

export function buildHeadScript(cfg: HeadConfig): string {
  const config = JSON.stringify(cfg).replace(/</g, "\\u003c");
  return `(${headBootstrap.toString()})(window, ${config});`;
}
