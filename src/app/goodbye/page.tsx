import type { Metadata } from "next";
import { GoodbyePage } from "@/components/standalone-pages";

export const metadata: Metadata = { title: "Goodbye", robots: { index: false } };

export default function Page() {
  return <GoodbyePage />;
}
