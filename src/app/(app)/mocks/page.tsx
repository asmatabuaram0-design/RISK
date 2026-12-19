import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { MocksPage } from "@/components/mocks/mocks-page";

export const metadata: Metadata = { title: "Mock Server" };

export default function Page() {
  return (
    <Ready>
      <MocksPage />
    </Ready>
  );
}
