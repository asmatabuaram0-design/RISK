const RESOURCE_TYPES = ["mainFrame","subFrame","stylesheet","script","image","font","object","xmlhttprequest","ping","csp_report","media","websocket","other"];

chrome.runtime.onInstalled.addListener(() => applyAllRules());
chrome.runtime.onStartup.addListener(() => applyAllRules());

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "SYNC_RULES" && Array.isArray(msg.rules)) {
    chrome.storage.local.set({ risk_rules: msg.rules }, () => applyAllRules());
  } else if (msg.type === "TOGGLE_PAUSE") {
    applyAllRules();
  } else if (msg.type === "GET_NETWORK_LOGS") {
    chrome.storage.local.get(["risk_network_logs"], (data) => sendResponse(data.risk_network_logs || []));
    return true;
  } else if (msg.type === "CLEAR_NETWORK_LOGS") {
    chrome.storage.local.set({ risk_network_logs: [] });
  }
});

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function conditionFor(rule) {
  const c = rule.condition || {};
  const value = c.value || rule.source || rule.matchValue || "";
  if (!value) return null;
  if (c.operator === "equals") {
    if (c.target === "host") return { regexFilter: `^https?:\\/\\/${escapeRegex(value)}(?:[\\/:]|$)`, resourceTypes: RESOURCE_TYPES };
    return { regexFilter: `^${escapeRegex(value)}$`, resourceTypes: RESOURCE_TYPES };
  }
  if (c.operator === "regex") {
    let pattern = value.trim();
    const slash = /^\/(.+)\/([a-z]*)$/i.exec(pattern);
    if (slash) pattern = slash[1];
    try {
      return { regexFilter: c.target === "host" ? `https?:\\/\\/(${pattern})[\\/:]` : pattern, resourceTypes: RESOURCE_TYPES };
    } catch (_) { return null; }
  }
  if (c.operator === "wildcard") {
    const pattern = value.replace(/[.*+?^${}()|[\]\\]/g, (ch) => ch === "*" ? "(.*)" : `\\${ch}`);
    return { regexFilter: `^${pattern}$`, resourceTypes: RESOURCE_TYPES };
  }
  return { urlFilter: `*${value}*`, resourceTypes: RESOURCE_TYPES };
}

async function applyAllRules() {
  const data = await chrome.storage.local.get(["risk_rules", "risk_paused"]);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((rule) => rule.id);
  if (data.risk_paused) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    return;
  }
  const addRules = [];
  let id = 1;
  for (const rule of data.risk_rules || []) {
    if (!(rule.enabled ?? rule.active ?? false)) continue;
    const condition = conditionFor(rule);
    if (!condition) continue;
    if (rule.type === "redirect") {
      const destination = rule.destination || rule.targetUrl || rule.redirectUrl;
      if (!destination) continue;
      if (rule.condition?.operator === "regex" || rule.condition?.operator === "wildcard") {
        let pattern = rule.condition.value.trim();
        const slash = /^\/(.+)\/([a-z]*)$/i.exec(pattern);
        if (slash) pattern = slash[1];
        if (rule.condition.operator === "wildcard") {
          pattern = "^" + pattern.replace(/[.*+?^${}()|[\]\\]/g, (ch) => ch === "*" ? "(.*)" : `\\${ch}`) + "$";
        }
        addRules.push({
          id: id++,
          priority: 20,
          action: { type: "redirect", redirect: { regexSubstitution: destination.replace(/\$(\d+)/g, "\\$1") } },
          condition: { regexFilter: pattern, resourceTypes: RESOURCE_TYPES },
        });
      } else {
        addRules.push({
          id: id++,
          priority: 20,
          action: { type: "redirect", redirect: { url: destination } },
          condition,
        });
      }
    } else if (rule.type === "block") {
      addRules.push({ id: id++, priority: 30, action: { type: "block" }, condition });
    } else if (rule.type === "headers") {
      const requestHeaders = [];
      const responseHeaders = [];
      for (const mod of rule.headerMods || []) {
        if (!mod.name) continue;
        const operation = mod.op === "remove" ? "remove" : mod.op === "override" ? "set" : "append";
        const header = { header: mod.name, operation };
        if (operation !== "remove") header.value = mod.value || "";
        if (mod.target === "response") responseHeaders.push(header);
        else requestHeaders.push(header);
      }
      if (requestHeaders.length || responseHeaders.length) {
        addRules.push({
          id: id++,
          priority: 10,
          action: { type: "modifyHeaders", requestHeaders: requestHeaders.length ? requestHeaders : undefined, responseHeaders: responseHeaders.length ? responseHeaders : undefined },
          condition,
        });
      }
    }
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
}

chrome.webRequest?.onBeforeRequest?.addListener((details) => {
  if (details.tabId < 0) return;
  const entry = {
    id: `${Date.now()}-${details.requestId}`, ts: Date.now(), source: "browser",
    method: details.method, url: details.url, finalUrl: details.url, outcome: "ok",
    status: 0, statusText: "", timeMs: 0, size: 0, transport: "none", applied: [],
    reqHeaders: {}, reqBody: "", resHeaders: {}, resBody: "", resBodyTruncated: false, error: "",
  };
  chrome.storage.local.get(["risk_network_logs"], (data) => {
    chrome.storage.local.set({ risk_network_logs: [entry, ...(data.risk_network_logs || [])].slice(0, 300) });
  });
}, { urls: ["http://*/*", "https://*/*"] });

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status !== "loading") return;
  const data = await chrome.storage.local.get(["risk_rules", "risk_paused"]);
  if (data.risk_paused) return;
  const rules = (data.risk_rules || []).filter((rule) => rule.enabled ?? rule.active);
  if (!rules.length) return;
  await chrome.scripting.executeScript({
    target: { tabId }, world: "MAIN", func: installRiskPageRules, args: [rules],
  }).catch(() => {});
});

function installRiskPageRules(rules) {
  if (window.__riskPageRulesInstalled) return;
  window.__riskPageRulesInstalled = true;
  const match = (rule, url) => {
    let subject = url;
    try {
      const u = new URL(url, location.href);
      const c = rule.condition || {};
      subject = c.target === "host" ? u.host : c.target === "path" ? u.pathname : u.toString();
      const value = c.value || "";
      if (c.operator === "equals") return subject === value;
      if (c.operator === "contains") return subject.includes(value);
      if (c.operator === "wildcard") {
        const re = new RegExp("^" + value.replace(/[.*+?^${}()|[\]\\]/g, (ch) => ch === "*" ? "(.*)" : "\\" + ch) + "$");
        return re.test(subject);
      }
      if (c.operator === "regex") {
        let p = value.trim();
        const m = /^\/(.+)\/([a-z]*)$/i.exec(p);
        if (m) p = m[1];
        return new RegExp(p).test(subject);
      }
    } catch (_) {}
    return false;
  };
  const merge = (target, patch) => {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) return patch;
    const out = target && typeof target === "object" && !Array.isArray(target) ? { ...target } : {};
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete out[key];
      else out[key] = merge(out[key], value);
    }
    return out;
  };
  const transformBody = (rule, body) => {
    if (rule.bodyMode === "replace") return rule.bodyValue ?? body;
    if (rule.bodyMode === "find_replace") return rule.bodyFind ? body.split(rule.bodyFind).join(rule.bodyReplace ?? "") : body;
    if (rule.bodyMode === "merge") {
      try { return JSON.stringify(merge(JSON.parse(body), JSON.parse(rule.bodyValue))); } catch (_) { return body; }
    }
    if (rule.bodyMode === "programmatic") {
      try {
        const factory = new Function("body", "context", `${rule.bodyScript}\n; if (typeof modify === "function") return modify(body, context);`);
        const out = factory(body, { target: rule.bodyTarget, url: location.href });
        return typeof out === "string" ? out : JSON.stringify(out);
      } catch (_) { return body; }
    }
    return body;
  };
  const active = rules.filter((rule) => rule.enabled ?? rule.active);
  const originalFetch = window.fetch;
  window.fetch = async function(input, init) {
    let url = typeof input === "string" ? input : input.url;
    let options = init ? { ...init } : {};
    for (const rule of active) {
      if (!match(rule, url)) continue;
      if (rule.type === "block") throw new DOMException("Blocked by Risk", "AbortError");
      if (rule.type === "delay") await new Promise((resolve) => setTimeout(resolve, rule.delayMs || 0));
      if (rule.type === "query") {
        try {
          const u = new URL(url, location.href);
          for (const mod of rule.queryParamMods || []) {
            if (!mod.name) continue;
            if (mod.op === "remove") u.searchParams.delete(mod.name);
            else if (mod.op === "add") u.searchParams.append(mod.name, mod.value || "");
            else u.searchParams.set(mod.name, mod.value || "");
          }
          url = u.toString();
        } catch (_) {}
      }
      if (rule.type === "body" && rule.bodyTarget === "request" && options.body) options.body = transformBody(rule, String(options.body));
      if (rule.type === "headers") {
        const headers = new Headers(options.headers);
        for (const mod of rule.headerMods || []) {
          if (mod.target !== "request") continue;
          if (mod.op === "remove") headers.delete(mod.name);
          else if (mod.op === "add") headers.append(mod.name, mod.value || "");
          else headers.set(mod.name, mod.value || "");
        }
        options.headers = headers;
      }
    }
    let response = await originalFetch.call(this, url, options);
    const matched = active.filter((rule) => match(rule, url));
    const headers = new Headers(response.headers);
    let text = null;
    for (const rule of matched) {
      if (rule.type === "headers") {
        for (const mod of rule.headerMods || []) {
          if (mod.target !== "response") continue;
          if (mod.op === "remove") headers.delete(mod.name);
          else if (mod.op === "override") headers.set(mod.name, mod.value || "");
          else headers.append(mod.name, mod.value || "");
        }
      }
      if (rule.type === "body" && rule.bodyTarget === "response") {
        if (text === null) text = await response.text();
        text = transformBody(rule, text);
      }
    }
    return text === null ? new Response(response.body, { status: response.status, statusText: response.statusText, headers }) : new Response(text, { status: response.status, statusText: response.statusText, headers });
  };
  if (window.XMLHttpRequest) {
    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url, ...args) {
      let next = String(url);
      this.__riskUrl = next;
      for (const rule of active) {
        if (!match(rule, next)) continue;
        if (rule.type === "block") this.__riskBlocked = true;
        if (rule.type === "query") {
          try {
            const u = new URL(next, location.href);
            for (const mod of rule.queryParamMods || []) {
              if (!mod.name) continue;
              if (mod.op === "remove") u.searchParams.delete(mod.name);
              else if (mod.op === "add") u.searchParams.append(mod.name, mod.value || "");
              else u.searchParams.set(mod.name, mod.value || "");
            }
            next = u.toString();
          } catch (_) {}
        }
      }
      this.__riskUrl = next;
      return originalOpen.call(this, method, next, ...args);
    };
    XMLHttpRequest.prototype.send = async function(body) {
      if (this.__riskBlocked) throw new DOMException("Blocked by Risk", "AbortError");
      let delay = 0;
      let nextBody = body;
      for (const rule of active) {
        if (rule.type === "delay" && match(rule, this.responseURL || location.href)) delay += rule.delayMs || 0;
        if (rule.type === "body" && rule.bodyTarget === "request" && typeof nextBody === "string" && match(rule, this.responseURL || location.href)) nextBody = transformBody(rule, nextBody);
      }
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      originalSend.call(this, nextBody);
    };
    const originalResponseText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText");
    if (originalResponseText?.get) {
      Object.defineProperty(XMLHttpRequest.prototype, "responseText", {
        configurable: true,
        get() {
          let text = originalResponseText.get.call(this);
          const url = this.__riskUrl || location.href;
          for (const rule of active) {
            if (rule.type === "body" && rule.bodyTarget === "response" && match(rule, url)) text = transformBody(rule, text);
          }
          return text;
        },
      });
    }
  }
}
