import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { RulesPage } from "@/components/rules/rules-page";

export const metadata: Metadata = { title: "HTTP Rules" };

export default function Page() {
  return (
    <Ready>
      <RulesPage />
    </Ready>
  );
}
