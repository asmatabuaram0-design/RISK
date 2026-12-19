import type { Metadata } from "next";
import { Ready } from "@/components/app-shell";
import { MockEditor } from "@/components/mocks/mock-editor";

export const metadata: Metadata = { title: "Edit mock endpoint" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Ready>
      <MockEditor key={id} mockId={id} />
    </Ready>
  );
}
