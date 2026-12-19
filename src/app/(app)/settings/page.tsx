import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { SettingsPage } from "@/components/settings/settings-page";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return (
    <Ready>
      <SettingsPage />
    </Ready>
  );
}
