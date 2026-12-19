"use client";

import {
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Download,
  Folder,
  FolderInput,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Shuffle,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Menu, Modal, PromptDialog, useToast, type MenuItem } from "@/components/overlays";
import { Badge, Button, Card, EmptyState, PageHeader, RULE_VISUAL, RuleIcon, Segmented, Select, Switch, TextInput } from "@/components/ui";
import { OPERATOR_LABEL, TARGET_LABEL, activeRules, describeRule } from "@/lib/engine";
import {
  addGroup,
  applyImport,
  buildExport,
  deleteGroup,
  deleteRule,
  duplicateRule,
  getState,
  parseImport,
  patchGroup,
  patchRule,
  update,
  useStore,
} from "@/lib/store";
import { RULE_META, RULE_TYPES, type Rule, type RuleGroup, type RuleType } from "@/lib/types";
import { cx, downloadFile, isoDate, timeAgo } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "rules";
}

export function RulesPage() {
  const rules = useStore((s) => s.rules);
  const groups = useStore((s) => s.groups);
  const toast = useToast();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<RuleType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [renaming, setRenaming] = useState<RuleGroup | null>(null);

  const filtering = query.trim() !== "" || typeFilter !== "all" || statusFilter !== "all";
  const activeCount = useMemo(() => activeRules(rules, groups).length, [rules, groups]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rules.filter((rule) => {
      if (typeFilter !== "all" && rule.type !== typeFilter) return false;
      if (statusFilter === "active" && !rule.enabled) return false;
      if (statusFilter === "inactive" && rule.enabled) return false;
      if (!q) return true;
      return [rule.name, rule.description, rule.condition.value, rule.destination, RULE_META[rule.type].label]
        .join("\n")
        .toLowerCase()
        .includes(q);
    });
  }, [rules, query, typeFilter, statusFilter]);

  const sections = useMemo(() => {
    const groupIds = new Set(groups.map((g) => g.id));
    const grouped = groups.map((group) => ({ group, rules: filtered.filter((r) => r.groupId === group.id) }));
    const ungrouped = filtered.filter((r) => !r.groupId || !groupIds.has(r.groupId));
    return { grouped: filtering ? grouped.filter((s) => s.rules.length > 0) : grouped, ungrouped };
  }, [groups, filtered, filtering]);

  function exportRules(list: Rule[], groupList: RuleGroup[], name: string) {
    downloadFile(`risk-${slug(name)}-${isoDate()}.json`, buildExport("rules", { rules: list, groups: groupList }));
    toast({ tone: "success", message: `Exported ${list.length} rule${list.length === 1 ? "" : "s"}.` });
  }

  async function importFile(file: File) {
    try {
      const data = parseImport(await file.text());
      if (!data.rules.length) {
        toast({ tone: "error", message: "That file has no rules in it. To restore mocks or collections, use Settings → Backup." });
        return;
      }
      applyImport({ rules: data.rules, groups: data.groups, mocks: [], collections: [] }, "merge");
      const skipped = data.mocks.length + data.collections.length > 0;
      toast({
        tone: "success",
        message: `Imported ${data.rules.length} rule${data.rules.length === 1 ? "" : "s"}.${skipped ? " Mocks and collections in the file were skipped; restore those in Settings." : ""}`,
      });
    } catch (error) {
      toast({ tone: "error", message: error instanceof Error ? error.message : "That file could not be imported." });
    }
  }

  function removeRule(rule: Rule) {
    const index = getState().rules.findIndex((r) => r.id === rule.id);
    deleteRule(rule.id);
    toast({
      message: `Deleted “${rule.name}”.`,
      action: {
        label: "Undo",
        onClick: () => {
          const current = getState().rules;
          if (current.some((r) => r.id === rule.id)) return;
          const at = Math.min(Math.max(index, 0), current.length);
          update({ rules: [...current.slice(0, at), rule, ...current.slice(at)] });
        },
      },
    });
  }

  function removeGroup(group: RuleGroup) {
    const before = { groups: getState().groups, memberIds: getState().rules.filter((r) => r.groupId === group.id).map((r) => r.id) };
    deleteGroup(group.id);
    toast({
      message: `Deleted group “${group.name}”. Its rules were kept.`,
      action: {
        label: "Undo",
        onClick: () => {
          const members = new Set(before.memberIds);
          update({
            groups: before.groups,
            rules: getState().rules.map((r) => (members.has(r.id) ? { ...r, groupId: group.id } : r)),
          });
        },
      },
    });
  }

  function ruleMenu(rule: Rule): Array<MenuItem | "divider"> {
    const moves: MenuItem[] = groups
      .filter((g) => g.id !== rule.groupId)
      .map((g) => ({ label: `Move to “${g.name}”`, icon: FolderInput, onSelect: () => patchRule(rule.id, { groupId: g.id }) }));
    if (rule.groupId) moves.push({ label: "Remove from group", icon: FolderInput, onSelect: () => patchRule(rule.id, { groupId: null }) });
    return [
      { label: "Edit", icon: Pencil, onSelect: () => router.push(`/rules/${rule.id}`) },
      {
        label: "Duplicate",
        icon: CopyPlus,
        onSelect: () => {
          if (duplicateRule(rule.id)) toast({ message: "Rule duplicated." });
        },
      },
      ...(moves.length ? (["divider", ...moves] as Array<MenuItem | "divider">) : []),
      "divider",
      { label: "Export", icon: Download, onSelect: () => exportRules([rule], [], rule.name) },
      { label: "Delete", icon: Trash2, danger: true, onSelect: () => removeRule(rule) },
    ];
  }

  const hasRules = rules.length > 0;
  const nothingMatches = hasRules && filtered.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="HTTP Rules"
        description={
          <>
            Rules intercept every request sent through Risk, in the{" "}
            <Link href="/api-client" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
              API Client
            </Link>{" "}
            and the{" "}
            <Link href="/sessions" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
              Network Logs
            </Link>{" "}
            recorder.
          </>
        }
        actions={
          <>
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
                if (file) void importFile(file);
              }}
            />
            <Button icon={Upload} onClick={() => fileRef.current?.click()}>
              Import
            </Button>
            <Button icon={Download} disabled={!hasRules} onClick={() => exportRules(rules, groups, "rules")}>
              Export
            </Button>
            <Button icon={FolderPlus} onClick={() => setNewGroupOpen(true)}>
              New group
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setPickerOpen(true)}>
              New rule
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-64">
          <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <TextInput
            type="search"
            aria-label="Search rules"
            placeholder="Search by name, URL or type"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-9"
          />
        </div>
        <Select aria-label="Filter by rule type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as RuleType | "all")}>
          <option value="all">All types</option>
          {RULE_TYPES.map((type) => (
            <option key={type} value={type}>
              {RULE_META[type].label}
            </option>
          ))}
        </Select>
        <Segmented
          label="Filter by status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: "All" },
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ]}
        />
        <p className="ml-auto text-[13px] text-ink-2" aria-live="polite">
          {filtering ? `${filtered.length} of ${rules.length} shown` : `${activeCount} of ${rules.length} active`}
        </p>
      </div>

      {!hasRules && groups.length === 0 ? (
        <Card>
          <EmptyState
            icon={Shuffle}
            title="No rules yet"
            action={
              <Button variant="primary" icon={Plus} onClick={() => setPickerOpen(true)}>
                New rule
              </Button>
            }
          >
            Create a rule to redirect, modify, delay or block requests. You can also import rules from a JSON file.
          </EmptyState>
        </Card>
      ) : nothingMatches ? (
        <Card>
          <EmptyState
            icon={Search}
            title="No rules match these filters"
            action={
              <Button
                onClick={() => {
                  setQuery("");
                  setTypeFilter("all");
                  setStatusFilter("all");
                }}
              >
                Clear filters
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {sections.grouped.map(({ group, rules: members }) => {
            const allMembers = rules.filter((r) => r.groupId === group.id);
            return (
              <Card key={group.id}>
                <div className="flex h-12 items-center gap-1 pl-1.5 pr-2">
                  <button
                    type="button"
                    aria-expanded={!group.collapsed}
                    onClick={() => patchGroup(group.id, { collapsed: !group.collapsed })}
                    className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-left hover:bg-raised"
                  >
                    {group.collapsed ? (
                      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-3" />
                    ) : (
                      <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-ink-3" />
                    )}
                    <Folder size={16} aria-hidden="true" className="shrink-0 text-ink-2" />
                    <span className="truncate font-medium text-ink">{group.name}</span>
                    <span className="shrink-0 text-[13px] text-ink-3">
                      {allMembers.length} rule{allMembers.length === 1 ? "" : "s"}
                    </span>
                    {!group.enabled ? <Badge>Group off</Badge> : null}
                  </button>
                  <Switch
                    checked={group.enabled}
                    onChange={(enabled) => patchGroup(group.id, { enabled })}
                    label={`${group.enabled ? "Turn off" : "Turn on"} every rule in ${group.name}`}
                  />
                  <Menu
                    label={`Actions for group ${group.name}`}
                    items={[
                      { label: "Rename", icon: Pencil, onSelect: () => setRenaming(group) },
                      {
                        label: "Export group",
                        icon: Download,
                        disabled: allMembers.length === 0,
                        onSelect: () => exportRules(allMembers, [group], group.name),
                      },
                      "divider",
                      { label: "Delete group", icon: Trash2, danger: true, onSelect: () => removeGroup(group) },
                    ]}
                  />
                </div>
                {!group.collapsed ? (
                  members.length ? (
                    <ul>
                      {members.map((rule) => (
                        <RuleRow key={rule.id} rule={rule} groupOff={!group.enabled} menu={ruleMenu(rule)} />
                      ))}
                    </ul>
                  ) : (
                    <p className="border-t border-line px-4 py-4 text-[13px] text-ink-3">
                      This group is empty. Move a rule here from its ⋯ menu, or pick this group when editing a rule.
                    </p>
                  )
                ) : null}
              </Card>
            );
          })}

          {sections.ungrouped.length ? (
            <Card>
              {groups.length ? (
                <div className="flex h-12 items-center gap-2 px-4">
                  <span className="font-medium text-ink">Ungrouped</span>
                  <span className="text-[13px] text-ink-3">
                    {sections.ungrouped.length} rule{sections.ungrouped.length === 1 ? "" : "s"}
                  </span>
                </div>
              ) : null}
              <ul className={groups.length ? "" : "[&>li:first-child]:border-t-0"}>
                {sections.ungrouped.map((rule) => (
                  <RuleRow key={rule.id} rule={rule} groupOff={false} menu={ruleMenu(rule)} />
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      )}

      <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} title="What should the rule do?" wide>
        <ul className="grid gap-2 sm:grid-cols-2">
          {RULE_TYPES.map((type) => (
            <li key={type}>
              <Link
                href={`/rules/new/${type}`}
                className="flex h-full items-start gap-3 rounded-lg border border-line p-3 transition-colors hover:border-line-strong hover:bg-raised"
              >
                <RuleIcon type={type} size={36} />
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{RULE_META[type].label}</span>
                  <span className="mt-0.5 block text-[13px] leading-[18px] text-ink-2">{RULE_META[type].blurb}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Modal>

      <PromptDialog
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        title="New group"
        label="Group name"
        placeholder="e.g. Staging overrides"
        confirmLabel="Create group"
        onSubmit={(name) => {
          addGroup(name);
          toast({ tone: "success", message: `Created group “${name}”.` });
        }}
      />
      <PromptDialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename group"
        label="Group name"
        initialValue={renaming?.name ?? ""}
        confirmLabel="Rename"
        onSubmit={(name) => {
          if (renaming) patchGroup(renaming.id, { name });
        }}
      />
    </div>
  );
}

function RuleRow({ rule, groupOff, menu }: { rule: Rule; groupOff: boolean; menu: Array<MenuItem | "divider"> }) {
  const visual = RULE_VISUAL[rule.type];
  const effective = rule.enabled && !groupOff;
  return (
    <li className="flex items-center gap-1 border-t border-line pl-3 pr-2 transition-colors hover:bg-raised/50">
      <Link href={`/rules/${rule.id}`} className={cx("flex min-w-0 flex-1 items-center gap-3 rounded-md py-2.5", !effective && "opacity-60")}>
        <RuleIcon type={rule.type} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-ink">{rule.name}</span>
          <span className="block truncate font-mono text-[12px] text-ink-2">
            {TARGET_LABEL[rule.condition.target]} {OPERATOR_LABEL[rule.condition.operator]}{" "}
            <span className="text-ink">{rule.condition.value || "(not set)"}</span>
            <span className="text-ink-3"> · {describeRule(rule)}</span>
          </span>
        </span>
        <span className="hidden md:block">
          <Badge tone={visual.tone}>{RULE_META[rule.type].short}</Badge>
        </span>
        <span className="hidden w-20 shrink-0 text-right text-[12px] text-ink-3 lg:block">{timeAgo(rule.updatedAt)}</span>
      </Link>
      <Switch
        checked={rule.enabled}
        onChange={(enabled) => patchRule(rule.id, { enabled })}
        label={`${rule.enabled ? "Deactivate" : "Activate"} ${rule.name}`}
      />
      <Menu label={`Actions for ${rule.name}`} items={menu} />
    </li>
  );
}
