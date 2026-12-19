import { ArrowRight, Check, Infinity as InfinityIcon } from "lucide-react";
import Link from "next/link";

const INCLUDED = [
  { title: "Every rule type", body: "Redirect, modify headers, modify request and response bodies, delay, inject scripts, and block." },
  { title: "Groups and bulk control", body: "Organise rules into folders and switch a whole group on or off at once." },
  { title: "Live mock server", body: "Custom paths, methods, status codes, headers, delays and bodies, each with a real URL." },
  { title: "Full API client", body: "Query params, bearer, basic and API-key auth, headers, JSON, form-data and raw bodies." },
  { title: "Collections", body: "Save and organise as many requests as you like." },
  { title: "Network logs and sessions", body: "Inspect payloads and applied rules, save sessions, export HAR." },
  { title: "CORS-free requests", body: "A built-in server proxy sends requests that browsers would refuse." },
  { title: "Import, export and backup", body: "Move rules, mocks and collections between browsers or teammates as JSON." },
  { title: "No account", body: "Nothing to sign up for. Your data stays in your browser." },
];

const FAQ = [
  {
    q: "Is this a trial or a limited free tier?",
    a: "Neither. There is one plan, it costs $0 a month, and it contains everything. There are no upgrade prompts anywhere in the app because there is nothing to upgrade to.",
  },
  {
    q: "What does “unlimited team members” mean without accounts?",
    a: "There are no seats to buy or invite limits to hit. Anyone can open Risk and use all of it, and you share rules, mocks and collections with as many people as you want by exporting them as a JSON file.",
  },
  {
    q: "Are there really no limits?",
    a: "No plan limits. The only ceilings are technical ones: your rules and collections live in your browser’s storage, the live network log keeps the latest 300 requests, and a mock response can be delayed by at most 30 seconds.",
  },
  {
    q: "Where is my data?",
    a: "Rules, collections, logs and settings are stored in your browser. Mock endpoints are also published to the Risk server, which is what lets their URLs answer requests from other apps and devices.",
  },
];

export function PricingContent() {
  return (
    <div className="flex flex-col gap-10 pb-8">
      <header className="max-w-3xl">
        <p className="text-[12px] font-bold uppercase tracking-[0.1em] text-accent-text">Pricing</p>
        <h1 className="mt-2 text-[34px] font-black leading-[1.05] tracking-[-0.02em] text-ink sm:text-[48px]">
          Risk is 100% Free Forever.
        </h1>
        <p className="mt-4 text-[16px] leading-7 text-ink-2">
          No paywalls, no subscriptions, no usage limits. Everything that is normally sold as Pro or Enterprise is simply switched on, for
          everyone, by default.
        </p>
      </header>

      <section aria-label="The plan" className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="hazard h-2" aria-hidden="true" />
        <div className="grid gap-8 p-5 sm:p-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-12">
          <div className="flex flex-col">
            <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">Free, the only plan</p>
            <p className="mt-3 flex items-end gap-2">
              <span className="text-[96px] font-black leading-[0.85] tracking-[-0.04em] text-ink sm:text-[128px]">$0</span>
              <span className="pb-2 text-[18px] font-light text-ink-2">/month</span>
            </p>
            <p className="mt-4 text-[16px] font-medium text-ink">Forever. For any number of people.</p>
            <p className="mt-1 text-ink-2">No card, no trial clock, no seat count.</p>
            <div className="mt-6">
              <Link
                href="/rules"
                className="inline-flex h-11 items-center gap-2 rounded-md bg-accent px-5 text-[15px] font-medium text-accent-ink transition-colors hover:bg-accent-hover"
              >
                Start intercepting
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </div>
          <ul className="grid content-start gap-x-8 gap-y-3 sm:grid-cols-2 lg:content-center">
            {[
              "Unlimited rules",
              "Unlimited mock endpoints",
              "Unlimited team members",
              "Unlimited API collections",
              "Unlimited saved sessions",
              "All Pro features unlocked",
              "All Enterprise features unlocked",
              "No account required",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-[15px] text-ink">
                <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink">
                  <Check size={13} strokeWidth={3} aria-hidden="true" />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-label="Limits" className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Rules", note: "Create as many as you need." },
          { label: "Mocks", note: "Every endpoint gets a live URL." },
          { label: "Team members", note: "No seats. Share by JSON export." },
        ].map((stat) => (
          <div key={stat.label} className="rounded-lg border border-line bg-surface p-5">
            <InfinityIcon size={34} strokeWidth={2.5} className="text-accent-text" aria-hidden="true" />
            <p className="mt-2 text-[18px] font-bold text-ink">
              <span className="sr-only">Unlimited </span>
              {stat.label}
            </p>
            <p className="text-ink-2">{stat.note}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="included-heading">
        <h2 id="included-heading" className="text-[22px] font-bold tracking-[-0.01em] text-ink">
          Everything is included
        </h2>
        <p className="mt-1 max-w-2xl text-ink-2">Nothing in Risk is locked, greyed out, or waiting behind an upgrade button.</p>
        <ul className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {INCLUDED.map((feature) => (
            <li key={feature.title} className="border-t border-line pt-4">
              <p className="font-medium text-ink">{feature.title}</p>
              <p className="mt-1 text-ink-2">{feature.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="faq-heading" className="max-w-3xl">
        <h2 id="faq-heading" className="text-[22px] font-bold tracking-[-0.01em] text-ink">
          Questions
        </h2>
        <dl className="mt-4 flex flex-col">
          {FAQ.map((item) => (
            <div key={item.q} className="border-t border-line py-4">
              <dt className="font-medium text-ink">{item.q}</dt>
              <dd className="mt-1.5 leading-6 text-ink-2">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
