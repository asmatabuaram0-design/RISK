document.addEventListener("DOMContentLoaded", async () => {
  const masterToggle = document.getElementById("masterToggle");
  const statusText = document.getElementById("statusText");
  const rulesContainer = document.getElementById("rulesContainer");
  const countText = document.getElementById("countText");

  document.getElementById("openAppBtn").addEventListener("click", () => {
    chrome.tabs.create({ url: "http://localhost:3000/rules" });
  });

  const data = await chrome.storage.local.get(["risk_rules", "risk_paused"]);
  const isPaused = data.risk_paused === true;
  masterToggle.checked = !isPaused;
  statusText.textContent = isPaused ? "Risk paused" : "Risk active";

  masterToggle.addEventListener("change", async () => {
    const paused = !masterToggle.checked;
    statusText.textContent = paused ? "Risk paused" : "Risk active";
    await chrome.storage.local.set({ risk_paused: paused });
    chrome.runtime.sendMessage({ type: "TOGGLE_PAUSE", paused });
  });

  const rules = data.risk_rules || [];
  countText.textContent = `${rules.length} rules`;
  if (rules.length === 0) {
    rulesContainer.innerHTML = `<div class="empty">No rules synced yet.<br/>Click "Open app" to manage your rules.</div>`;
  } else {
    rulesContainer.innerHTML = rules.map(r => `
      <div class="rule-item">
        <div><span class="rule-type">${r.type || "rule"}</span><span class="rule-name">${r.name || "Untitled"}</span></div>
        <span style="color:${(r.active ?? r.enabled) ? "#4ade80" : "#71717a"}">${(r.active ?? r.enabled) ? "ON" : "OFF"}</span>
      </div>
    `).join("");
  }
});
