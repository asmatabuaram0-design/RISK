import type { Metadata } from "next";
import { PricingContent } from "@/components/pricing-content";
import { PRICING_DESCRIPTION } from "@/lib/types";

// Pricing routes get their own meta description: Risk is 100% Free Forever.
export const metadata: Metadata = {
  title: "Pricing: 100% Free Forever",
  description: PRICING_DESCRIPTION,
  openGraph: { title: "Risk Pricing: 100% Free Forever", description: PRICING_DESCRIPTION },
};

export default function Page() {
  return <PricingContent />;
}
