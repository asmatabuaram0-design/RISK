import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Ready } from "@/components/app-shell";
import { RuleEditor } from "@/components/rules/rule-editor";
import { RULE_TYPES, type RuleType } from "@/lib/types";

export const metadata: Metadata = { title: "New rule" };

export default async function Page({ params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  if (!(RULE_TYPES as string[]).includes(type)) notFound();
  return (
    <Ready>
      <RuleEditor key={type} newType={type as RuleType} />
    </Ready>
  );
}
