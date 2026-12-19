import { newAuth, newKV, newRequest, newRule } from "./normalize";
import type { ApiRequest, Collection, Draft, MockEndpoint, Rule, RuleGroup } from "./types";

/**
 * First-run sample data. It tells one coherent story so everything can be
 * tried immediately: a storefront app calls https://api.example.com/v1/* (a
 * host that does not exist), and Risk rules redirect those calls to the live
 * mock endpoints below, then modify, delay, inject into or block them.
 */

const STOREFRONT_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Northwind Outfitters</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 0; padding: 32px; background: #fff; color: #1a1a1a; }
      h1 { margin: 0 0 8px; }
      .card { border: 1px solid #ddd; border-radius: 10px; padding: 16px; margin-top: 16px; max-width: 420px; }
    </style>
  </head>
  <body>
    <h1>Northwind Outfitters</h1>
    <p>Trail gear for people who would rather be outside.</p>
    <div class="card">
      <strong>Summit 2 Tent</strong>
      <p id="price">$289.00</p>
    </div>
  </body>
</html>
`;

const json = (value: unknown) => JSON.stringify(value, null, 2);

function mock(
  id: string,
  name: string,
  method: string,
  path: string,
  status: number,
  body: string,
  extra: Partial<MockEndpoint> = {},
): MockEndpoint {
  const now = Date.now();
  return {
    id,
    name,
    method,
    path,
    status,
    contentType: "application/json",
    headers: [],
    body,
    delayMs: 0,
    enabled: true,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

function rule(id: string, base: Partial<Rule> & Pick<Rule, "type" | "name" | "condition">): Rule {
  return { ...newRule(base.type), headerMods: [], snippets: [], bodyValue: "", delayMs: 0, ...base, id };
}

function request(id: string, base: Partial<ApiRequest>): ApiRequest {
  return { ...newRequest(), ...base, id };
}

export interface SampleData {
  rules: Rule[];
  groups: RuleGroup[];
  mocks: MockEndpoint[];
  collections: Collection[];
  draft: Draft;
}

export function buildSamples(mockBase: string): SampleData {
  const groups: RuleGroup[] = [
    { id: "grp-storefront", name: "Demo storefront", enabled: true, collapsed: false },
    { id: "grp-privacy", name: "Privacy", enabled: true, collapsed: false },
  ];

  const rules: Rule[] = [
    rule("rule-redirect-api", {
      type: "redirect",
      name: "Point the storefront API at Risk mocks",
      description: "api.example.com does not exist. Every /v1/* call is served by the mock server instead.",
      groupId: "grp-storefront",
      condition: { target: "url", operator: "wildcard", value: "https://api.example.com/v1/*" },
      destination: `${mockBase}/$1`,
    }),
    rule("rule-headers-auth", {
      type: "headers",
      name: "Add auth token and CORS headers",
      description: "Sends a bearer token with every API call and opens up CORS on the way back.",
      groupId: "grp-storefront",
      condition: { target: "host", operator: "equals", value: "api.example.com" },
      headerMods: [
        { id: "hm-1", target: "request", op: "override", name: "Authorization", value: "Bearer demo-token-7f3a91" },
        { id: "hm-2", target: "response", op: "override", name: "Access-Control-Allow-Origin", value: "*" },
        { id: "hm-3", target: "response", op: "add", name: "X-Intercepted-By", value: "Risk" },
        { id: "hm-4", target: "response", op: "remove", name: "X-Powered-By", value: "" },
      ],
    }),
    rule("rule-body-flags", {
      type: "body",
      name: "Force the new checkout flag on",
      description: "Merges one field into the feature-flags response and leaves the rest untouched.",
      groupId: "grp-storefront",
      condition: { target: "path", operator: "equals", value: "/v1/feature-flags" },
      bodyTarget: "response",
      bodyMode: "merge",
      bodyValue: json({ flags: { newCheckout: true } }),
    }),
    rule("rule-body-coupon", {
      type: "body",
      name: "Attach a test coupon to every order",
      groupId: "grp-storefront",
      condition: { target: "url", operator: "contains", value: "/v1/orders" },
      bodyTarget: "request",
      bodyMode: "merge",
      bodyValue: json({ coupon: "RISK100" }),
    }),
    rule("rule-delay-orders", {
      type: "delay",
      name: "Slow checkout (1.2 s)",
      description: "Check that the pay button shows a spinner on a slow connection.",
      groupId: "grp-storefront",
      condition: { target: "url", operator: "contains", value: "/v1/orders" },
      delayMs: 1200,
    }),
    rule("rule-script-banner", {
      type: "script",
      name: "Sale banner on the storefront page",
      groupId: "grp-storefront",
      condition: { target: "url", operator: "contains", value: "/v1/storefront" },
      snippets: [
        {
          id: "sn-1",
          language: "css",
          when: "after",
          code: "body { background: #111; color: #f5f5f0; }\n.card { border-color: #ffd60a; }\n.risk-banner { background: #ffd60a; color: #111; padding: 10px 16px; border-radius: 8px; font-weight: 700; margin-bottom: 20px; }",
        },
        {
          id: "sn-2",
          language: "js",
          when: "after",
          code: "const banner = document.createElement('div');\nbanner.className = 'risk-banner';\nbanner.textContent = 'Injected by Risk: 20% off everything today';\ndocument.body.prepend(banner);\ndocument.getElementById('price').textContent = '$231.20';",
        },
      ],
    }),
    rule("rule-block-ga", {
      type: "block",
      name: "Block Google Analytics",
      groupId: "grp-privacy",
      condition: { target: "host", operator: "contains", value: "google-analytics.com" },
    }),
    rule("rule-block-hotjar", {
      type: "block",
      name: "Block Hotjar recordings",
      groupId: "grp-privacy",
      enabled: false,
      condition: { target: "url", operator: "regex", value: "/^https?:\\/\\/[^/]*hotjar\\.com\\//" },
    }),
  ];

  const mocks: MockEndpoint[] = [
    mock(
      "mock-users",
      "List users",
      "GET",
      "/users",
      200,
      json({
        data: [
          { id: 1, name: "Amara Okafor", email: "amara@northwind.test", role: "admin" },
          { id: 2, name: "Jonas Lindqvist", email: "jonas@northwind.test", role: "editor" },
          { id: 3, name: "Mei Tanaka", email: "mei@northwind.test", role: "viewer" },
        ],
        total: 3,
      }),
    ),
    mock(
      "mock-user",
      "Get one user",
      "GET",
      "/users/:id",
      200,
      json({ id: 1, name: "Amara Okafor", email: "amara@northwind.test", role: "admin", lastLogin: "2025-03-14T09:26:53Z" }),
    ),
    mock(
      "mock-products",
      "List products",
      "GET",
      "/products",
      200,
      json({
        data: [
          { sku: "TENT-SUM-2", name: "Summit 2 Tent", price: 289, currency: "USD", inStock: true },
          { sku: "PACK-RDG-45", name: "Ridgeline 45L Pack", price: 174.5, currency: "USD", inStock: true },
          { sku: "STOVE-EMB", name: "Ember Pocket Stove", price: 49, currency: "USD", inStock: false },
        ],
      }),
      { headers: [newKV("Cache-Control", "public, max-age=60")] },
    ),
    mock(
      "mock-orders",
      "Create order",
      "POST",
      "/orders",
      201,
      json({ orderId: "ord_8Kq2Zx", status: "confirmed", total: 289, currency: "USD", estimatedDelivery: "2025-03-21" }),
      { headers: [newKV("Location", "/orders/ord_8Kq2Zx")] },
    ),
    mock(
      "mock-flags",
      "Feature flags",
      "GET",
      "/feature-flags",
      200,
      json({ flags: { newCheckout: false, darkMode: true, giftCards: false }, environment: "production" }),
    ),
    mock("mock-storefront", "Storefront page (HTML)", "GET", "/storefront", 200, STOREFRONT_HTML, {
      contentType: "text/html; charset=utf-8",
    }),
    mock(
      "mock-session",
      "Expired session",
      "GET",
      "/session",
      401,
      json({ error: "token_expired", message: "Your session has expired. Sign in again." }),
      { headers: [newKV("WWW-Authenticate", 'Bearer error="invalid_token"')] },
    ),
    mock("mock-cart-delete", "Remove cart item", "DELETE", "/cart/:itemId", 200, json({ removed: true, itemsLeft: 2 })),
    mock(
      "mock-inventory",
      "Inventory outage",
      "GET",
      "/inventory",
      500,
      json({ error: "internal_error", message: "Inventory service is unavailable.", requestId: "req_5cT1mV" }),
    ),
  ];

  const listUsers = request("req-list-users", {
    name: "List users",
    method: "GET",
    url: "https://api.example.com/v1/users",
    headers: [newKV("Accept", "application/json")],
  });

  const collections: Collection[] = [
    {
      id: "col-storefront",
      name: "Demo storefront API",
      createdAt: Date.now(),
      requests: [
        listUsers,
        request("req-get-user", {
          name: "Get user 1",
          method: "GET",
          url: "https://api.example.com/v1/users/1",
        }),
        request("req-create-order", {
          name: "Create order",
          method: "POST",
          url: "https://api.example.com/v1/orders",
          bodyType: "json",
          bodyJson: json({ items: [{ sku: "TENT-SUM-2", quantity: 1 }], shipping: "standard" }),
        }),
        request("req-flags", {
          name: "Feature flags",
          method: "GET",
          url: "https://api.example.com/v1/feature-flags",
        }),
        request("req-storefront", {
          name: "Storefront page",
          method: "GET",
          url: "https://api.example.com/v1/storefront",
        }),
        request("req-session", {
          name: "Expired session (401)",
          method: "GET",
          url: "https://api.example.com/v1/session",
          auth: { ...newAuth(), type: "bearer", token: "expired-token" },
        }),
      ],
    },
    {
      id: "col-public",
      name: "Public APIs",
      createdAt: Date.now(),
      requests: [
        request("req-httpbin", {
          name: "httpbin: echo my request",
          method: "POST",
          url: "https://httpbin.org/anything?source=risk",
          params: [newKV("source", "risk")],
          bodyType: "json",
          bodyJson: json({ hello: "world" }),
        }),
        request("req-todo", {
          name: "JSONPlaceholder: todo #1",
          method: "GET",
          url: "https://jsonplaceholder.typicode.com/todos/1",
        }),
      ],
    },
  ];

  return {
    rules,
    groups,
    mocks,
    collections,
    draft: { request: { ...listUsers }, collectionId: "col-storefront", savedId: listUsers.id },
  };
}

/** Requests replayed by "Simulate traffic" in Network Logs. They are sent for real through the rules engine. */
export const SIMULATED_TRAFFIC: Array<{ method: string; url: string; headers?: Record<string, string>; body?: string }> = [
  { method: "GET", url: "https://api.example.com/v1/storefront", headers: { Accept: "text/html" } },
  { method: "GET", url: "https://api.example.com/v1/users", headers: { Accept: "application/json" } },
  { method: "GET", url: "https://api.example.com/v1/products", headers: { Accept: "application/json" } },
  { method: "GET", url: "https://api.example.com/v1/feature-flags", headers: { Accept: "application/json" } },
  { method: "GET", url: "https://www.google-analytics.com/collect?v=1&t=pageview&dp=%2Fcheckout" },
  {
    method: "POST",
    url: "https://api.example.com/v1/orders",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: [{ sku: "TENT-SUM-2", quantity: 1 }], shipping: "standard" }, null, 2),
  },
  { method: "GET", url: "https://api.example.com/v1/session", headers: { Accept: "application/json" } },
  { method: "DELETE", url: "https://api.example.com/v1/cart/42" },
];
