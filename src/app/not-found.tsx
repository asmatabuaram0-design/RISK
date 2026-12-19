import Link from "next/link";
import { LogoMark } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-10 text-center">
      <LogoMark size={40} />
      <p className="mt-6 font-mono text-[13px] text-ink-3">404</p>
      <h1 className="mt-1 text-[28px] font-black tracking-[-0.02em] text-ink">This page does not exist</h1>
      <p className="mt-2 max-w-sm text-ink-2">The link may be old, or the address was mistyped.</p>
      <Link
        href="/rules"
        className="mt-6 inline-flex h-10 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:bg-accent-hover"
      >
        Go to HTTP Rules
      </Link>
    </main>
  );
}
