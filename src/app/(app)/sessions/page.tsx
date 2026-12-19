import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { SessionsPage } from "@/components/sessions/sessions-page";

export const metadata: Metadata = { title: "Network Logs" };

export default function Page() {
  return (
    <Ready>
      <SessionsPage />
    </Ready>
  );
}
