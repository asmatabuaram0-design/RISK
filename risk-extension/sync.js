document.documentElement.setAttribute("data-risk-extension", "installed");
function syncRules() {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.includes("rule") || key.includes("risk"))) {
      try {
        const parsed = JSON.parse(localStorage.getItem(key));
        const rulesList = Array.isArray(parsed) ? parsed : (parsed?.state?.rules || parsed?.rules);
        if (Array.isArray(rulesList)) {
          chrome.runtime.sendMessage({ type: "SYNC_RULES", rules: rulesList });
        }
      } catch (e) {}
    }
  }
}
syncRules();
setInterval(syncRules, 2000);
