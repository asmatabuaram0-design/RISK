"use client";

import { ArrowLeft, CircleCheck, CircleX, Plus, Save, Shuffle, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { COMMON_HEADERS, CodeArea } from "@/components/code";
import { useToast } from "@/components/overlays";
import { Button, Card, EmptyState, Field, IconButton, RuleIcon, Segmented, Select, Switch, TextInput, inputCls } from "@/components/ui";
import { conditionError, describeRule, matchCondition, resolveDestination } from "@/lib/engine";
import { newHeaderMod, newQueryParamMod, newRule, newSnippet } from "@/lib/normalize";
import { deleteRule, getState, saveRule, update, useStore } from "@/lib/store";
import { MAX_RULE_DELAY_MS, RULE_META, type HeaderMod, type QueryParamMod, type Rule, type RuleType, type ScriptSnippet } from "@/lib/types";
import { cx } from "@/lib/utils";

const PLACEHOLDER: Record<Rule["condition"]["operator"], Record<Rule["condition"]["target"], string>> = {
  equals: { url: "https://api.example.com/v1/users", host: "api.example.com", path: "/v1/users" },
  contains: { url: "/v1/users", host: "example.com", path: "/users" },
  wildcard: { url: "https://api.example.com/v1/*", host: "*.example.com", path: "/v1/*/orders" },
  regex: { url: "/^https:\\/\\/api\\.example\\.com\\/v(\\d+)\\//", host: "/^(api|cdn)\\.example\\.com$/", path: "/^\\/users\\/(\\d+)$/" },
};

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Returns a message for the "Then" section, or null when the rule's action is valid. */
function actionError(rule: Rule): string | null {
  switch (rule.type) {
    case "redirect": {
      if (!rule.destination.trim()) return "Enter the URL to redirect to.";
      const probe = rule.destination.trim().replace(/\$\d/g, "x");
      return isHttpUrl(probe) ? null : "The destination must be a full URL starting with http:// or https://.";
    }
    case "headers":
      return rule.headerMods.some((m) => m.name.trim()) ? null : "Add at least one header and give it a name.";
    case "body": {
      if (rule.bodyMode === "find_replace") return rule.bodyFind ? null : "Enter the text to find.";
      if (rule.bodyMode === "programmatic") return rule.bodyScript.trim() ? null : "Enter JavaScript that exposes a modify(body, context) function.";
      if (rule.bodyMode !== "merge") return null;
      try {
        const parsed: unknown = JSON.parse(rule.bodyValue);
        return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
          ? null
          : "A merge patch must be a JSON object, for example { \"flag\": true }.";
      } catch {
        return "The fields to merge must be valid JSON.";
      }
    }
    case "delay":
      return rule.delayMs >= 1 && rule.delayMs <= MAX_RULE_DELAY_MS
        ? null
        : `Enter a delay between 1 and ${MAX_RULE_DELAY_MS.toLocaleString()} ms.`;
    case "script":
      return rule.snippets.some((s) => s.code.trim()) ? null : "Add at least one snippet with some code.";
    case "block":
      return null;
    case "query":
      return rule.queryParamMods.some((m) => m.name.trim()) ? null : "Add at least one query parameter.";
  }
}

export function RuleEditor({ ruleId, newType }: { ruleId?: string; newType?: RuleType }) {
  const router = useRouter();
  const toast = useToast();
  const groups = useStore((s) => s.groups);
  const nameId = useId();
  const valueId = useId();

  const [baseline, setBaseline] = useState<Rule | null>(() =>
    ruleId ? (getState().rules.find((r) => r.id === ruleId) ?? null) : newRule(newType ?? "redirect"),
  );
  const [draft, setDraft] = useState<Rule | null>(baseline);
  const [showErrors, setShowErrors] = useState(false);
  const [testUrl, setTestUrl] = useState("");

  const isNew = !ruleId;
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(baseline), [draft, baseline]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!draft) {
    return (
      <Card>
        <EmptyState
          icon={Shuffle}
          title="This rule no longer exists"
          action={
            <Link href="/rules" className="text-accent-text underline underline-offset-2">
              Back to all rules
            </Link>
          }
        >
          It may have been deleted in another tab.
        </EmptyState>
      </Card>
    );
  }

  const rule = draft;
  const set = (patch: Partial<Rule>) => setDraft({ ...rule, ...patch });
  const meta = RULE_META[rule.type];
  const condError = conditionError(rule.condition);
  const actError = actionError(rule);
  const liveRegexError = rule.condition.operator === "regex" && rule.condition.value.trim() ? condError : null;

  function save() {
    if (condError || actError) {
      setShowErrors(true);
      toast({ tone: "error", message: "Fix the highlighted fields, then save again." });
      return;
    }
    const name = rule.name.trim() || `${meta.short}: ${rule.condition.value.trim()}`.slice(0, 80);
    const saved: Rule = { ...rule, name, updatedAt: Date.now() };
    saveRule(saved);
    setBaseline(saved);
    setDraft(saved);
    setShowErrors(false);
    toast({ tone: "success", message: saved.enabled ? "Rule saved and active." : "Rule saved. It is currently inactive." });
    if (isNew) router.replace(`/rules/${saved.id}`);
  }

  function remove() {
    const index = getState().rules.findIndex((r) => r.id === rule.id);
    const original = getState().rules[index];
    deleteRule(rule.id);
    setBaseline(rule);
    router.push("/rules");
    if (!original) return;
    toast({
      message: `Deleted “${original.name}”.`,
      action: {
        label: "Undo",
        onClick: () => {
          const current = getState().rules;
          if (current.some((r) => r.id === original.id)) return;
          update({ rules: [...current.slice(0, index), original, ...current.slice(index)] });
        },
      },
    });
  }

  const test = testUrl.trim() ? matchCondition(rule.condition, testUrl.trim()) : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="sticky top-14 z-20 -mx-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg px-4 py-3 sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-8 lg:px-8">
        <Link
          href="/rules"
          aria-label="Back to all rules"
          title="Back to all rules"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-raised hover:text-ink"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <RuleIcon type={rule.type} />
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-ink-3">
            {isNew ? "New rule" : "Edit rule"} · {meta.label}
          </p>
          <label htmlFor={nameId} className="sr-only">
            Rule name
          </label>
          <input
            id={nameId}
            value={rule.name}
            maxLength={120}
            placeholder="Name this rule"
            onChange={(event) => set({ name: event.target.value })}
            className="-ml-1 block w-full rounded bg-transparent px-1 text-[18px] font-bold text-ink placeholder:font-normal placeholder:text-ink-3 hover:bg-raised focus:bg-raised"
          />
        </div>
        <div className="flex items-center gap-1">
          <span className={cx("text-[13px] font-medium", rule.enabled ? "text-ok" : "text-ink-3")}>
            {rule.enabled ? "Active" : "Inactive"}
          </span>
          <Switch checked={rule.enabled} onChange={(enabled) => set({ enabled })} label="Rule is active" />
        </div>
        {!isNew ? <IconButton label="Delete rule" icon={Trash2} tone="danger" onClick={remove} /> : null}
        <Button variant="primary" icon={Save} onClick={save} disabled={!isNew && !dirty}>
          {isNew ? "Create rule" : dirty ? "Save changes" : "Saved"}
        </Button>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="p-4 sm:p-5">
            <h2 className="mb-3 text-[13px] font-bold uppercase tracking-[0.06em] text-ink-2">When a request&rsquo;s</h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                aria-label="Part of the request to match"
                value={rule.condition.target}
                onChange={(event) => set({ condition: { ...rule.condition, target: event.target.value as Rule["condition"]["target"] } })}
              >
                <option value="url">URL</option>
                <option value="host">Host</option>
                <option value="path">Path</option>
              </Select>
              <Select
                aria-label="How to match"
                value={rule.condition.operator}
                onChange={(event) => set({ condition: { ...rule.condition, operator: event.target.value as Rule["condition"]["operator"] } })}
              >
                <option value="equals">Equals</option>
                <option value="contains">Contains</option>
                <option value="wildcard">Matches wildcard</option>
                <option value="regex">Matches regex</option>
              </Select>
              <TextInput
                id={valueId}
                mono
                aria-label="Value to match"
                className="sm:flex-1"
                value={rule.condition.value}
                invalid={!!liveRegexError || (showErrors && !!condError)}
                placeholder={PLACEHOLDER[rule.condition.operator][rule.condition.target]}
                spellCheck={false}
                autoCapitalize="off"
                onChange={(event) => set({ condition: { ...rule.condition, value: event.target.value } })}
              />
            </div>
            {liveRegexError || (showErrors && condError) ? (
              <p role="alert" className="mt-2 text-[13px] text-err">
                {liveRegexError ?? condError}
              </p>
            ) : (
              <p className="mt-2 text-[13px] text-ink-3">
                {rule.condition.operator === "wildcard"
                  ? "* matches any run of characters. Each * becomes $1, $2… for use in a redirect."
                  : rule.condition.operator === "regex"
                    ? "Write it as /pattern/flags or a bare pattern. Capture groups become $1, $2…"
                    : rule.condition.operator === "equals"
                      ? "The whole value must be identical, including any query string."
                      : "Matches when the value appears anywhere in it."}
              </p>
            )}
          </Card>

          <Card className="p-4 sm:p-5">
            <h2 className="mb-3 text-[13px] font-bold uppercase tracking-[0.06em] text-ink-2">Then</h2>
            <ActionEditor rule={rule} set={set} />
            {showErrors && actError ? (
              <p role="alert" className="mt-3 text-[13px] text-err">
                {actError}
              </p>
            ) : null}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Card className="p-4">
            <h2 className="text-[13px] font-bold uppercase tracking-[0.06em] text-ink-2">Test this rule</h2>
            <p className="mb-3 mt-1 text-[13px] text-ink-3">Paste a URL to check whether the rule would match it.</p>
            <TextInput
              mono
              type="url"
              aria-label="URL to test"
              placeholder="https://api.example.com/v1/users"
              value={testUrl}
              spellCheck={false}
              autoCapitalize="off"
              onChange={(event) => setTestUrl(event.target.value)}
            />
            <div aria-live="polite" className="mt-3 min-h-6 text-[13px]">
              {!test ? null : test.error || condError ? (
                <p className="flex items-start gap-2 text-err">
                  <CircleX size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  Can&rsquo;t test yet: {test.error ?? condError}
                </p>
              ) : test.matched ? (
                <div className="flex flex-col gap-2">
                  <p className="flex items-center gap-2 font-medium text-ok">
                    <CircleCheck size={16} aria-hidden="true" />
                    Matches
                  </p>
                  {test.captures.length ? (
                    <p className="break-all font-mono text-[12px] text-ink-2">
                      {test.captures.map((capture, index) => (
                        <span key={index} className="mr-3 inline-block">
                          <span className="text-ink-3">${index + 1} = </span>
                          {capture || "(empty)"}
                        </span>
                      ))}
                    </p>
                  ) : null}
                  <p className="break-all text-ink-2">
                    {rule.type === "redirect" ? (
                      <>
                        Redirects to <span className="font-mono text-[12px] text-ink">{resolveDestination(rule.destination, test.captures) || "(no destination yet)"}</span>
                      </>
                    ) : rule.type === "block" ? (
                      "The request is cancelled before it is sent."
                    ) : (
                      `Result: ${describeRule(rule).toLowerCase()}.`
                    )}
                  </p>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-ink-2">
                  <CircleX size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
                  No match. This rule would leave the request alone.
                </p>
              )}
            </div>
          </Card>

          <Card className="flex flex-col gap-4 p-4">
            <Field label="Group" htmlFor={`${nameId}-group`} hint={groups.length ? undefined : "Create groups from the rules list."}>
              <Select
                id={`${nameId}-group`}
                className="w-full"
                value={rule.groupId ?? ""}
                onChange={(event) => set({ groupId: event.target.value || null })}
              >
                <option value="">Ungrouped</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                    {group.enabled ? "" : " (group is off)"}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Notes (optional)" htmlFor={`${nameId}-notes`}>
              <textarea
                id={`${nameId}-notes`}
                rows={3}
                value={rule.description}
                maxLength={500}
                placeholder="Why this rule exists"
                onChange={(event) => set({ description: event.target.value })}
                className={cx(inputCls, "h-auto resize-y py-2 sm:h-auto")}
              />
            </Field>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ActionEditor({ rule, set }: { rule: Rule; set: (patch: Partial<Rule>) => void }) {
  const id = useId();
  switch (rule.type) {
    case "redirect":
      return (
        <Field
          label="Redirect to"
          htmlFor={`${id}-dest`}
          hint="Use $1, $2… to insert what a wildcard * or regex group captured. Other rules still match the original URL."
        >
          <TextInput
            id={`${id}-dest`}
            mono
            value={rule.destination}
            placeholder="https://staging.example.com/v1/$1"
            spellCheck={false}
            autoCapitalize="off"
            onChange={(event) => set({ destination: event.target.value })}
          />
        </Field>
      );

    case "headers": {
      const patch = (modId: string, change: Partial<HeaderMod>) =>
        set({ headerMods: rule.headerMods.map((m) => (m.id === modId ? { ...m, ...change } : m)) });
      return (
        <div className="flex flex-col gap-3">
          {rule.headerMods.length === 0 ? <p className="text-[13px] text-ink-3">No header changes yet.</p> : null}
          {rule.headerMods.map((mod, index) => (
            <div key={mod.id} className="flex flex-col gap-2 rounded-md border border-line p-2 sm:flex-row sm:items-center sm:border-0 sm:p-0">
              <div className="flex gap-2">
                <Select
                  aria-label={`Header change ${index + 1}: request or response`}
                  className="flex-1 sm:flex-none"
                  value={mod.target}
                  onChange={(event) => patch(mod.id, { target: event.target.value as HeaderMod["target"] })}
                >
                  <option value="request">Request</option>
                  <option value="response">Response</option>
                </Select>
                <Select
                  aria-label={`Header change ${index + 1}: operation`}
                  className="flex-1 sm:flex-none"
                  value={mod.op}
                  onChange={(event) => patch(mod.id, { op: event.target.value as HeaderMod["op"] })}
                >
                  <option value="add">Add</option>
                  <option value="override">Override</option>
                  <option value="remove">Remove</option>
                </Select>
              </div>
              <TextInput
                mono
                aria-label={`Header change ${index + 1}: header name`}
                className="sm:w-52 sm:flex-none"
                list={`${id}-headers`}
                value={mod.name}
                placeholder="Header name"
                spellCheck={false}
                autoCapitalize="off"
                onChange={(event) => patch(mod.id, { name: event.target.value })}
              />
              <div className="flex min-w-0 flex-1 gap-2">
                {mod.op === "remove" ? (
                  <p className="flex h-10 flex-1 items-center text-[13px] text-ink-3 sm:h-9">Header is stripped.</p>
                ) : (
                  <TextInput
                    mono
                    aria-label={`Header change ${index + 1}: value`}
                    value={mod.value}
                    placeholder="Value"
                    spellCheck={false}
                    autoCapitalize="off"
                    onChange={(event) => patch(mod.id, { value: event.target.value })}
                  />
                )}
                <IconButton
                  label={`Remove header change ${index + 1}`}
                  icon={Trash2}
                  tone="danger"
                  className="size-10 sm:size-9"
                  onClick={() => set({ headerMods: rule.headerMods.filter((m) => m.id !== mod.id) })}
                />
              </div>
            </div>
          ))}
          <datalist id={`${id}-headers`}>
            {COMMON_HEADERS.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => set({ headerMods: [...rule.headerMods, newHeaderMod("request")] })}>
              Add header change
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => set({
                headerMods: [
                  ...rule.headerMods,
                  { id: `preset-cors-${Date.now()}`, target: "response", op: "override", name: "Access-Control-Allow-Origin", value: "*" },
                ],
              })}
            >
              + CORS *
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => set({
                headerMods: [
                  ...rule.headerMods,
                  { id: `preset-csp-${Date.now()}`, target: "response", op: "remove", name: "Content-Security-Policy", value: "" },
                  { id: `preset-xframe-${Date.now()}`, target: "response", op: "remove", name: "X-Frame-Options", value: "" },
                ],
              })}
            >
              Remove CSP / X-Frame
            </Button>
            <p className="text-[13px] text-ink-3">Add appends to an existing value; Override replaces it.</p>
          </div>
        </div>
      );
    }

    case "body":
      return (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink-2">Which body</span>
              <Segmented
                label="Which body to modify"
                value={rule.bodyTarget}
                onChange={(bodyTarget) => set({ bodyTarget })}
                options={[
                  { value: "request", label: "Request" },
                  { value: "response", label: "Response" },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink-2">How</span>
              <Segmented
                label="How to modify the body"
                value={rule.bodyMode}
                onChange={(bodyMode) => set({ bodyMode })}
                options={[
                  { value: "replace", label: "Replace entirely" },
                  { value: "merge", label: "Merge JSON" },
                  { value: "find_replace", label: "Find & replace" },
                  { value: "programmatic", label: "JavaScript" },
                ]}
              />
            </div>
          </div>
          {rule.bodyMode === "find_replace" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Find">
                <TextInput mono value={rule.bodyFind} placeholder="old text or JSON string" onChange={(event) => set({ bodyFind: event.target.value })} />
              </Field>
              <Field label="Replace with">
                <TextInput mono value={rule.bodyReplace} placeholder="new text" onChange={(event) => set({ bodyReplace: event.target.value })} />
              </Field>
            </div>
          ) : rule.bodyMode === "programmatic" ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-body-script`} className="text-[13px] font-medium text-ink-2">JavaScript modifier</label>
              <CodeArea
                id={`${id}-body-script`}
                label="JavaScript modifier"
                value={rule.bodyScript}
                rows={12}
                placeholder={"function modify(body, context) {\\n  return body;\\n}"}
                onChange={(bodyScript) => set({ bodyScript })}
              />
              <p className="text-[13px] text-ink-3">Expose <span className="font-mono">modify(body, context)</span>. It runs in the page MAIN world before data reaches fetch or XMLHttpRequest.</p>
            </div>
          ) : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-body`} className="text-[13px] font-medium text-ink-2">
              {rule.bodyMode === "merge" ? "Fields to merge" : `New ${rule.bodyTarget} body`}
            </label>
            <CodeArea
              id={`${id}-body`}
              label={rule.bodyMode === "merge" ? "Fields to merge" : `New ${rule.bodyTarget} body`}
              json={rule.bodyMode === "merge" || /^\s*[\[{]/.test(rule.bodyValue)}
              value={rule.bodyValue}
              rows={12}
              placeholder={rule.bodyMode === "merge" ? '{\n  "flags": { "newCheckout": true }\n}' : "JSON or plain text"}
              onChange={(bodyValue) => set({ bodyValue })}
            />
            <p className="text-[13px] text-ink-3">
              {rule.bodyMode === "merge"
                ? "Fields are merged deeply into the original JSON. Set a field to null to delete it. Everything else is left as it was."
                : "The original body is discarded and this text is used instead."}
            </p>
          </div>
          )}
        </div>
      );

    case "delay":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Delay (milliseconds)" htmlFor={`${id}-delay`} hint="Added before the request is sent. Delays from several matching rules add up.">
            <TextInput
              id={`${id}-delay`}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_RULE_DELAY_MS}
              step={50}
              className="max-w-40 font-mono"
              value={Number.isFinite(rule.delayMs) ? rule.delayMs : 0}
              onChange={(event) => set({ delayMs: Math.max(0, Math.round(Number(event.target.value) || 0)) })}
            />
          </Field>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Delay presets">
            {[250, 500, 1000, 3000, 5000].map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => set({ delayMs: ms })}
                className={cx(
                  "h-8 rounded-md border px-2.5 font-mono text-[12px] transition-colors",
                  rule.delayMs === ms ? "border-accent-text bg-accent-soft text-accent-text" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
                )}
              >
                {ms >= 1000 ? `${ms / 1000} s` : `${ms} ms`}
              </button>
            ))}
          </div>
        </div>
      );

    case "script": {
      const patch = (snippetId: string, change: Partial<ScriptSnippet>) =>
        set({ snippets: rule.snippets.map((s) => (s.id === snippetId ? { ...s, ...change } : s)) });
      return (
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-ink-3">
            Snippets are injected into matching responses that are HTML pages. Open the response&rsquo;s Preview tab in the API Client to
            see them run.
          </p>
          {rule.snippets.map((snippet, index) => (
            <div key={snippet.id} className="flex flex-col gap-2 rounded-md border border-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-[13px] font-medium text-ink-2">Snippet {index + 1}</span>
                <Select
                  aria-label={`Snippet ${index + 1} language`}
                  value={snippet.language}
                  onChange={(event) => patch(snippet.id, { language: event.target.value as ScriptSnippet["language"] })}
                >
                  <option value="js">JavaScript</option>
                  <option value="css">CSS</option>
                </Select>
                {snippet.language === "js" ? (
                  <Select
                    aria-label={`Snippet ${index + 1} timing`}
                    value={snippet.when}
                    onChange={(event) => patch(snippet.id, { when: event.target.value as ScriptSnippet["when"] })}
                  >
                    <option value="after">After page load</option>
                    <option value="before">Before page load</option>
                  </Select>
                ) : null}
                <IconButton
                  label={`Remove snippet ${index + 1}`}
                  icon={Trash2}
                  tone="danger"
                  onClick={() => set({ snippets: rule.snippets.filter((s) => s.id !== snippet.id) })}
                />
              </div>
              <CodeArea
                label={`Snippet ${index + 1} code`}
                value={snippet.code}
                rows={7}
                placeholder={snippet.language === "css" ? "body { outline: 4px solid red; }" : "console.log('Injected by Risk');"}
                onChange={(code) => patch(snippet.id, { code })}
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={Plus} onClick={() => set({ snippets: [...rule.snippets, newSnippet("js")] })}>
              Add JavaScript
            </Button>
            <Button size="sm" icon={Plus} onClick={() => set({ snippets: [...rule.snippets, newSnippet("css")] })}>
              Add CSS
            </Button>
          </div>
        </div>
      );
    }

    case "block":
      return (
        <p className="text-ink-2">
          Matching requests are cancelled before they leave Risk. Nothing is sent to the server, and the request shows up as{" "}
          <span className="font-medium text-err">Blocked</span> in Network Logs. There is nothing else to configure.
        </p>
      );

    case "query":
      return (
        <div className="flex flex-col gap-3">
          {rule.queryParamMods.map((mod, index) => (
            <div key={mod.id} className="flex flex-col gap-2 rounded-md border border-line p-2 sm:flex-row sm:border-0 sm:p-0">
              <Select
                aria-label={`Query change ${index + 1}: operation`}
                value={mod.op}
                onChange={(event) => set({
                  queryParamMods: rule.queryParamMods.map((item) =>
                    item.id === mod.id ? { ...item, op: event.target.value as QueryParamMod["op"] } : item,
                  ),
                })}
              >
                <option value="add">Add</option>
                <option value="override">Override</option>
                <option value="remove">Remove</option>
              </Select>
              <TextInput
                mono
                aria-label={`Query change ${index + 1}: name`}
                value={mod.name}
                placeholder="Parameter name"
                onChange={(event) => set({
                  queryParamMods: rule.queryParamMods.map((item) => item.id === mod.id ? { ...item, name: event.target.value } : item),
                })}
              />
              {mod.op !== "remove" ? (
                <TextInput
                  mono
                  aria-label={`Query change ${index + 1}: value`}
                  value={mod.value}
                  placeholder="Parameter value"
                  onChange={(event) => set({
                    queryParamMods: rule.queryParamMods.map((item) => item.id === mod.id ? { ...item, value: event.target.value } : item),
                  })}
                />
              ) : null}
              <IconButton
                label={`Remove query change ${index + 1}`}
                icon={Trash2}
                tone="danger"
                onClick={() => set({ queryParamMods: rule.queryParamMods.filter((item) => item.id !== mod.id) })}
              />
            </div>
          ))}
          <Button size="sm" icon={Plus} onClick={() => set({ queryParamMods: [...rule.queryParamMods, newQueryParamMod()] })}>
            Add query change
          </Button>
        </div>
      );
  }
}
