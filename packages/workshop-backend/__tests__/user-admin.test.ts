import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_USER_POLICY, MAX_USAGE_ALERTS, normalizeManagedUserEmail, type UsageAlert } from "@gadgets/workshop-shared/api";
import { normalizeAdminConfig } from "../src/admin-config.js";
import { DEFAULT_ADMIN_CONFIG, type AdminConfig } from "../src/storage-schema/admin-settings-storage.js";
import { acknowledgedUsageAlerts, usageAlertId, withUsageAlert, type NewUsageAlert } from "../src/user-admin/alerts.js";
import { readManagedAccessPolicy, setAccessPolicyEmail } from "../src/user-admin/access-policy.js";
import { isModelAllowed, isUserRemoved, parseUserPolicy, userPolicyOf, validateUserPolicy } from "../src/user-admin/policy.js";
import { checkUserSpend } from "../src/user-admin/usage-guard.js";
import { clearSpendCache, usagePeriods } from "../src/user-admin/usage-analytics.js";

function config(patch: Partial<AdminConfig> = {}): AdminConfig {
  return normalizeAdminConfig({ ...DEFAULT_ADMIN_CONFIG, ...patch });
}

describe("user policies", () => {
  it("parses a valid policy, deduplicating models and rounding limits to the cent", () => {
    expect(parseUserPolicy({ allowedModels: ["a", "b", "a"], dailyLimitUsd: 1.256, monthlyLimitUsd: null }))
        .toEqual({ allowedModels: ["a", "b"], dailyLimitUsd: 1.26, monthlyLimitUsd: null });
  });

  it("rejects negative, non-finite and oversized limits and malformed model lists", () => {
    expect(parseUserPolicy({ allowedModels: null, dailyLimitUsd: -1, monthlyLimitUsd: null })).toBeUndefined();
    expect(parseUserPolicy({ allowedModels: null, dailyLimitUsd: Infinity, monthlyLimitUsd: null })).toBeUndefined();
    expect(parseUserPolicy({ allowedModels: null, dailyLimitUsd: null, monthlyLimitUsd: 1e9 })).toBeUndefined();
    expect(parseUserPolicy({ allowedModels: [""], dailyLimitUsd: null, monthlyLimitUsd: null })).toBeUndefined();
    expect(parseUserPolicy({ allowedModels: "a", dailyLimitUsd: null, monthlyLimitUsd: null })).toBeUndefined();
    expect(() => validateUserPolicy({ allowedModels: null, dailyLimitUsd: -5, monthlyLimitUsd: null }))
        .toThrow(/Invalid user policy/);
  });

  it("normalizes stored policies: lowercased keys, default policies and junk dropped", () => {
    let normalized = config({
      userPolicies: {
        "Kid@Example.com": { allowedModels: ["m1"], dailyLimitUsd: 2, monthlyLimitUsd: 20 },
        "default@example.com": { ...DEFAULT_USER_POLICY },
        "junk@example.com": "nope" as never,
      },
      removedUsers: ["Gone@Example.com", "gone@example.com", 7 as never],
      usageTimeZone: "Not/AZone",
    });
    expect(Object.keys(normalized.userPolicies)).toEqual(["kid@example.com"]);
    expect(normalized.removedUsers).toEqual(["gone@example.com"]);
    expect(normalized.usageTimeZone).toBe("UTC");
  });

  it("answers per user: the default policy, model access and removal, case-insensitively", () => {
    let c = config({ userPolicies: { "kid@example.com": { allowedModels: ["cheap"], dailyLimitUsd: null, monthlyLimitUsd: null } },
                     removedUsers: ["gone@example.com"] });
    expect(userPolicyOf(c, "someone@example.com")).toEqual(DEFAULT_USER_POLICY);
    expect(isModelAllowed(c, "Kid@Example.com", "cheap")).toBe(true);
    expect(isModelAllowed(c, "kid@example.com", "pricey")).toBe(false);
    expect(isModelAllowed(c, "someone@example.com", "pricey")).toBe(true);
    expect(isUserRemoved(c, "GONE@example.com")).toBe(true);
    expect(isUserRemoved(c, "kid@example.com")).toBe(false);
  });

  it("normalizes typed email addresses and refuses anything else", () => {
    expect(normalizeManagedUserEmail("  Kid@Example.COM ")).toBe("kid@example.com");
    for (let bad of ["", "nope", "a@b", "a b@c.d", "a@b.c, d@e.f"]) {
      expect(() => normalizeManagedUserEmail(bad), bad).toThrow(/not an email/);
    }
  });
});

describe("usage alerts", () => {
  let alert: NewUsageAlert = {
    user: "kid@example.com", limit: "daily", level: "warning", spentUsd: 4, limitUsd: 5,
    period: "2026-12-27", at: new Date("2026-12-27T20:00:00Z"),
  };

  it("adds an alert once per user, limit, level and period", () => {
    let once = withUsageAlert([], alert)!;
    expect(once).toHaveLength(1);
    expect(once[0]).toMatchObject({ id: usageAlertId(alert), acknowledged: false });
    expect(withUsageAlert(once, { ...alert, spentUsd: 4.5 })).toBeNull();
    expect(withUsageAlert(once, { ...alert, level: "reached" })).toHaveLength(2);
    expect(withUsageAlert(once, { ...alert, period: "2026-12-28" })).toHaveLength(2);
  });

  it("keeps the newest MAX_USAGE_ALERTS and acknowledges them all", () => {
    let list: UsageAlert[] = [];
    for (let day = 0; day < MAX_USAGE_ALERTS + 5; day++) {
      list = withUsageAlert(list, { ...alert, period: `p${day}` })!;
    }
    expect(list).toHaveLength(MAX_USAGE_ALERTS);
    expect(list[0].period).toBe(`p${MAX_USAGE_ALERTS + 4}`);
    expect(acknowledgedUsageAlerts(list).every(a => a.acknowledged)).toBe(true);
  });
});

describe("usage periods", () => {
  it("starts the day and month at local midnight in the deployment's zone", () => {
    let p = usagePeriods(new Date("2026-12-27T20:00:00Z"), "America/Phoenix");
    expect(p.dayStart.toISOString()).toBe("2026-12-27T07:00:00.000Z");
    expect(p.monthStart.toISOString()).toBe("2026-12-01T07:00:00.000Z");
    expect(p.dayKey).toBe("2026-12-27");
    expect(p.monthKey).toBe("2026-12");
  });

  it("uses the local date, not UTC's, late in the evening", () => {
    // 2026-12-28T05:00Z is still the evening of the 27th in Phoenix.
    let p = usagePeriods(new Date("2026-12-28T05:00:00Z"), "America/Phoenix");
    expect(p.dayKey).toBe("2026-12-27");
  });

  it("handles a daylight-saving change between the month's start and today", () => {
    // New York is on EST (UTC-5) on November 1st 2026 at midnight? DST ends Nov 1 at 2am, so the
    // month starts at EDT (UTC-4) and the 15th starts at EST (UTC-5).
    let p = usagePeriods(new Date("2026-11-15T15:00:00Z"), "America/New_York");
    expect(p.monthStart.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(p.dayStart.toISOString()).toBe("2026-11-15T05:00:00.000Z");
  });
});

describe("checkUserSpend", () => {
  let env = {
    USER_ADMIN_ANALYTICS_TOKEN: "token", CF_AI_GATEWAY_ACCOUNT_ID: "acct", CF_AI_GATEWAY: "gw",
  } as unknown as Cloudflare.Env;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  function analyticsAnswer(today: number, month: number) {
    return new Response(JSON.stringify({ data: { viewer: { accounts: [{
      today: [{ sum: { cost: today }, dimensions: { user: "kid@example.com" } }],
      month: [{ sum: { cost: month }, dimensions: { user: "kid@example.com" } }],
    }] } } }));
  }

  beforeEach(() => {
    clearSpendCache();
    fetchSpy = vi.spyOn(globalThis, "fetch");
  });
  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("allows a user with no limits without reading analytics", async () => {
    let sink = vi.fn();
    expect(await checkUserSpend(env, config(), "kid@example.com", sink)).toEqual({ allowed: true });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(sink).not.toHaveBeenCalled();
  });

  it("warns at 80% and refuses at the limit, alerting for each", async () => {
    let c = config({ userPolicies: { "kid@example.com": { allowedModels: null, dailyLimitUsd: 1, monthlyLimitUsd: 10 } } });
    fetchSpy.mockResolvedValueOnce(analyticsAnswer(0.85, 3));
    let sink = vi.fn().mockResolvedValue(true);
    expect(await checkUserSpend(env, c, "kid@example.com", sink, new Date("2026-12-27T20:00:00Z")))
        .toEqual({ allowed: true });
    expect(sink).toHaveBeenCalledWith(expect.objectContaining({ limit: "daily", level: "warning" }));

    clearSpendCache();
    fetchSpy.mockResolvedValueOnce(analyticsAnswer(0.5, 10.2));
    let result = await checkUserSpend(env, c, "kid@example.com", sink, new Date("2026-12-27T20:01:00Z"));
    expect(result.allowed).toBe(false);
    expect(!result.allowed && result.reason).toMatch(/monthly usage limit of \$10\.00/);
    expect(sink).toHaveBeenCalledWith(expect.objectContaining({ limit: "monthly", level: "reached" }));
  });

  it("refuses every turn under a $0 limit", async () => {
    let c = config({ userPolicies: { "kid@example.com": { allowedModels: null, dailyLimitUsd: 0, monthlyLimitUsd: null } } });
    fetchSpy.mockResolvedValueOnce(analyticsAnswer(0, 0));
    let result = await checkUserSpend(env, c, "kid@example.com", vi.fn().mockResolvedValue(true));
    expect(result.allowed).toBe(false);
  });

  it("fails open when analytics can't be read or aren't configured", async () => {
    let c = config({ userPolicies: { "kid@example.com": { allowedModels: null, dailyLimitUsd: 0, monthlyLimitUsd: null } } });
    fetchSpy.mockResolvedValueOnce(new Response("nope", { status: 500 }));
    expect(await checkUserSpend(env, c, "kid@example.com", vi.fn())).toEqual({ allowed: true });
    expect(await checkUserSpend({} as Cloudflare.Env, c, "kid@example.com", vi.fn()))
        .toEqual({ allowed: true });
  });
});

describe("the Access policy", () => {
  let creds = { token: "t", accountId: "acct", audience: "aud-1" };
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  let policy = {
    id: "pol-1", name: "OS users", decision: "allow", session_duration: "24h",
    include: [{ email: { email: "Alex@Example.com" } }, { email_domain: { domain: "example.org" } }],
    exclude: [], require: [], app_count: 2, reusable: true, created_at: "2026-01-01T00:00:00Z",
    mfa_config: { allowed_authenticators: ["totp"], session_duration: "12h" },
    connection_rules: { ssh: { usernames: ["root"] } },
  };
  let apps = [
    { id: "app-1", name: "OS", aud: "aud-1", policies: [{ ...policy }] },
    { id: "app-2", name: "Gateway", aud: "aud-2", policies: [{ id: "pol-1", decision: "allow", include: [] }] },
    { id: "app-3", name: "Other", aud: "aud-3", policies: [{ id: "pol-9", decision: "allow", include: [] }] },
  ];
  let ok = (result: unknown) => new Response(JSON.stringify({ success: true, result }));

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      let url = String(input);
      if (url.endsWith("/access/apps?per_page=1000")) return ok(apps);
      if (url.endsWith("/access/policies/pol-1") && (init?.method ?? "GET") === "GET") return ok(policy);
      if (url.endsWith("/access/policies/pol-1") && init?.method === "PUT") return ok(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ success: false, errors: [{ message: "unexpected" }] }), { status: 404 });
    });
  });
  afterEach(() => fetchSpy.mockRestore());

  it("reads the email rules and every app sharing the policy", async () => {
    let read = await readManagedAccessPolicy(creds);
    expect(read).toEqual({ policyId: "pol-1", policyName: "OS users", emails: ["alex@example.com"], sharedWith: ["OS", "Gateway"] });
  });

  it("adds an email, keeping every other rule and setting", async () => {
    expect(await setAccessPolicyEmail(creds, "kid@example.com", true)).toBe(true);
    let put = fetchSpy.mock.calls.find(([, init]) => init?.method === "PUT")!;
    let body = JSON.parse(String(put[1]!.body));
    expect(body.include).toEqual([...policy.include, { email: { email: "kid@example.com" } }]);
    expect(body).toMatchObject({ name: "OS users", decision: "allow", session_duration: "24h",
                                 mfa_config: policy.mfa_config, connection_rules: policy.connection_rules });
    for (let readOnly of ["id", "app_count", "reusable", "created_at"]) expect(body).not.toHaveProperty(readOnly);
  });

  it("changes nothing for an email already admitted, or one already absent", async () => {
    expect(await setAccessPolicyEmail(creds, "alex@example.com", true)).toBe(false);
    expect(await setAccessPolicyEmail(creds, "nobody@example.com", false)).toBe(false);
    expect(fetchSpy.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  });

  it("removes an email's rule and refuses to leave the policy admitting no one", async () => {
    expect(await setAccessPolicyEmail(creds, "alex@example.com", false)).toBe(true);
    let body = JSON.parse(String(fetchSpy.mock.calls.find(([, init]) => init?.method === "PUT")![1]!.body));
    expect(body.include).toEqual([{ email_domain: { domain: "example.org" } }]);

    let lonely = { ...policy, include: [{ email: { email: "alex@example.com" } }] };
    fetchSpy.mockImplementation(async (input, init) => {
      let url = String(input);
      if (url.includes("/access/apps")) return ok([{ ...apps[0], policies: [lonely] }]);
      if ((init?.method ?? "GET") === "GET") return ok(lonely);
      return ok({});
    });
    await expect(setAccessPolicyEmail(creds, "alex@example.com", false)).rejects.toThrow(/admitting no one/);
  });

  it("says which application is missing when the audience matches none", async () => {
    await expect(readManagedAccessPolicy({ ...creds, audience: "nope" })).rejects.toThrow(/CF_ACCESS_AUD/);
  });
});
