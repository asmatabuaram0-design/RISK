import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { RuleEditor } from "@/components/rules/rule-editor";

export const metadata: Metadata = { title: "Edit rule" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Ready>
      <RuleEditor key={id} ruleId={id} />
    </Ready>
  );
}
