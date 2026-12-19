import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { MockEditor } from "@/components/mocks/mock-editor";

export const metadata: Metadata = { title: "New mock endpoint" };

export default function Page() {
  return (
    <Ready>
      <MockEditor />
    </Ready>
  );
}
