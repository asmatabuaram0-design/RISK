document.documentElement?.setAttribute("data-risk-extension", "installed");

function syncRules() {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || (!key.includes("rule") && !key.includes("risk"))) continue;
    try {
      const parsed = JSON.parse(localStorage.getItem(key));
      const rules = Array.isArray(parsed) ? parsed : (parsed?.state?.rules || parsed?.rules);
      if (Array.isArray(rules)) chrome.runtime.sendMessage({ type: "SYNC_RULES", rules });
    } catch (_) {}
  }
  chrome.runtime.sendMessage({ type: "GET_NETWORK_LOGS" }, (logs) => {
    if (!Array.isArray(logs) || chrome.runtime.lastError) return;
    try {
      const existing = JSON.parse(localStorage.getItem("risk.logs") || "[]");
      const merged = [...logs.filter((log) => !existing.some((entry) => entry.id === log.id)), ...existing].slice(0, 300);
      localStorage.setItem("risk.logs", JSON.stringify(merged));
    } catch (_) {}
  });
}

syncRules();
setInterval(syncRules, 2000);

chrome.storage?.local?.get(["risk_rules", "risk_paused"], (data) => {
  if (data.risk_paused) return;
  const rules = data.risk_rules || [];
  for (const rule of rules) {
    if (!(rule.enabled ?? rule.active) || rule.type !== "script") continue;
    for (const snippet of rule.snippets || []) {
      if (!snippet.code) continue;
      if (snippet.language === "css") {
        if (snippet.when === "before") {
          const style = document.createElement("style");
          style.textContent = snippet.code;
          (document.head || document.documentElement).appendChild(style);
        } else {
          addEventListener("load", () => {
            const style = document.createElement("style");
            style.textContent = snippet.code;
            (document.head || document.documentElement).appendChild(style);
          }, { once: true });
        }
      } else {
        const inject = () => {
          const script = document.createElement("script");
          script.textContent = snippet.code;
          (document.head || document.documentElement).appendChild(script);
        };
        if (snippet.when === "before") inject();
        else addEventListener("load", inject, { once: true });
      }
    }
  }
});
