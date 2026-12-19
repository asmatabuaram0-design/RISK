chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "SYNC_RULES" && Array.isArray(msg.rules)) {
    chrome.storage.local.set({ risk_rules: msg.rules }, () => applyAllRules());
  }
  if (msg.type === "TOGGLE_PAUSE") {
    applyAllRules();
  }
});

async function applyAllRules() {
  const data = await chrome.storage.local.get(["risk_rules", "risk_paused"]);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map(r => r.id);
  if (data.risk_paused) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    return;
  }
  const rules = data.risk_rules || [];
  const addRules = [];
  let id = 1;
  for (const r of rules) {
    const isActive = r.active ?? r.enabled ?? false;
    const src = r.source || r.condition?.value || r.matchValue;
    const dst = r.destination || r.targetUrl || r.redirectUrl;
    if (!isActive || !src || !dst) continue;
    if (r.type === "redirect") {
      addRules.push({
        id: id++,
        priority: 1,
        action: { type: "redirect", redirect: { url: dst } },
        condition: { urlFilter: src.replace(/\*/g, ""), resourceTypes: ["main_frame", "sub_frame", "xmlhttprequest", "script"] }
      });
    }
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab.url && tab.url.startsWith("http")) {
    const data = await chrome.storage.local.get(["risk_rules", "risk_paused"]);
    if (data.risk_paused) return;
    const rules = data.risk_rules || [];
    for (const r of rules) {
      const isActive = r.active ?? r.enabled ?? false;
      const pattern = r.source || r.condition?.value || r.matchValue || "";
      if (!isActive || !pattern || !tab.url.includes(pattern)) continue;
      if (r.type === "script" || Array.isArray(r.snippets)) {
        const snippets = r.snippets || [{ code: r.script }];
        for (const s of snippets) {
          if (s && s.code) {
            chrome.scripting.executeScript({
              target: { tabId },
              world: "MAIN",
              func: (codeStr) => { new Function(codeStr)(); },
              args: [s.code]
            }).catch(() => {});
          }
        }
      }
    }
  }
});
