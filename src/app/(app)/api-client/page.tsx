import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { ApiClientPage } from "@/components/api-client/api-client-page";

export const metadata: Metadata = { title: "API Client" };

export default function Page() {
  return (
    <Ready>
      <ApiClientPage />
    </Ready>
  );
}
