import type { Metadata } from "next";
import { DesktopAuthPage } from "@/components/standalone-pages";

export const metadata: Metadata = { title: "Desktop sign-in", robots: { index: false } };

export default function Page() {
  return <DesktopAuthPage />;
}
