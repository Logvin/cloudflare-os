// Reading usage from the deployment's AI Gateway analytics (the GraphQL dataset
// aiGatewayRequestsAdaptiveGroups). Every request the Workshop sends through the gateway carries
// `cf-aig-metadata` with `user` set to the requesting user's id (see buildMetadata() in
// ai-models.ts), which the queries group by. Counts and cost are AI Gateway's: cost is its
// estimate from token counts, and the analytics trail live traffic by a minute or two.

import type {
  UsageBreakdown, UsagePoint, UsageRange, UsageReport, UsageTotals,
} from "@gadgets/workshop-shared/api";
import { cloudflareGraphQl, type AnalyticsCredentials } from "./cloudflare-api.js";

/** The most groups one breakdown asks for. */
const GROUP_LIMIT = 5000;

/** How long a spend reading is reused before analytics are asked again. */
export const SPEND_CACHE_TTL_MS = 60_000;

// --- Periods in the deployment's time zone ---

// The wall-clock fields of `at` in `timeZone`.
function zonedParts(at: number, timeZone: string) {
  let parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at).map(p => [p.type, p.value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  };
}

// How far `timeZone`'s wall clock is ahead of UTC at `at`, in milliseconds.
function zoneOffset(at: number, timeZone: string): number {
  let p = zonedParts(at, timeZone);
  let wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(at / 1000) * 1000;
}

// The instant the wall clock in `timeZone` reads midnight of the given date. Corrected once for a
// daylight-saving change between the guess and the answer.
function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
  let wall = Date.UTC(year, month - 1, day);
  let guess = wall - zoneOffset(wall, timeZone);
  return new Date(wall - zoneOffset(guess, timeZone));
}

/** The day and month containing `now` in `timeZone`: their starts and their keys. */
export type UsagePeriods = { dayStart: Date; monthStart: Date; dayKey: string; monthKey: string };

/** The periods daily and monthly limits cover at `now`, in `timeZone`. */
export function usagePeriods(now: Date, timeZone: string): UsagePeriods {
  let p = zonedParts(now.getTime(), timeZone);
  let mm = String(p.month).padStart(2, "0");
  let dd = String(p.day).padStart(2, "0");
  return {
    dayStart: zonedMidnight(p.year, p.month, p.day, timeZone),
    monthStart: zonedMidnight(p.year, p.month, 1, timeZone),
    dayKey: `${p.year}-${mm}-${dd}`,
    monthKey: `${p.year}-${mm}`,
  };
}

// --- Spend per user ---

type SpendGroup = { sum: { cost: number | null } | null; dimensions: { user: string } };

type SpendResponse = {
  viewer: { accounts: { today: SpendGroup[]; month: SpendGroup[] }[] };
};

const SPEND_QUERY = `query UserSpend($account: string!, $gateway: string!, $day: Time!,
    $month: Time!, $now: Time!, $limit: uint64!) {
  viewer { accounts(filter: { accountTag: $account }) {
    today: aiGatewayRequestsAdaptiveGroups(limit: $limit,
        filter: { gateway: $gateway, datetime_geq: $day, datetime_leq: $now }) {
      sum { cost } dimensions { user: metadataValue(key: "user") }
    }
    month: aiGatewayRequestsAdaptiveGroups(limit: $limit,
        filter: { gateway: $gateway, datetime_geq: $month, datetime_leq: $now }) {
      sum { cost } dimensions { user: metadataValue(key: "user") }
    }
  } }
}`;

/** What each user spent today and this month, in US dollars, by lowercased user id. */
export type SpendByUser = Map<string, { todayUsd: number; monthUsd: number }>;

function addSpend(into: SpendByUser, groups: SpendGroup[], field: "todayUsd" | "monthUsd") {
  for (let group of groups) {
    let user = group.dimensions.user.toLowerCase();
    if (!user) continue;
    let entry = into.get(user) ?? { todayUsd: 0, monthUsd: 0 };
    into.set(user, { ...entry, [field]: entry[field] + (group.sum?.cost ?? 0) });
  }
}

/** Read what every user spent in `periods` (up to `now`) from AI Gateway analytics. */
export async function fetchSpendByUser(creds: AnalyticsCredentials, periods: UsagePeriods,
                                       now: Date): Promise<SpendByUser> {
  let data = await cloudflareGraphQl<SpendResponse>(creds.token, SPEND_QUERY, {
    account: creds.accountId, gateway: creds.gateway, limit: GROUP_LIMIT,
    day: periods.dayStart.toISOString(), month: periods.monthStart.toISOString(),
    now: now.toISOString(),
  });
  let account = data.viewer.accounts[0];
  let spend: SpendByUser = new Map();
  if (!account) return spend;
  addSpend(spend, account.today, "todayUsd");
  addSpend(spend, account.month, "monthUsd");
  return spend;
}

// Spend readings by account, gateway and periods, so that the chat turns of one isolate share a
// reading for SPEND_CACHE_TTL_MS. A failed reading is not kept.
const spendCache = new Map<string, { at: number; spend: Promise<SpendByUser> }>();

/** fetchSpendByUser(), reusing a reading made in the last SPEND_CACHE_TTL_MS. */
export function cachedSpendByUser(creds: AnalyticsCredentials, periods: UsagePeriods, now: Date)
    : Promise<SpendByUser> {
  let key = `${creds.accountId}\u0000${creds.gateway}\u0000${periods.dayKey}\u0000` +
      periods.dayStart.toISOString();
  let hit = spendCache.get(key);
  if (hit && now.getTime() - hit.at < SPEND_CACHE_TTL_MS) return hit.spend;
  let spend = fetchSpendByUser(creds, periods, now);
  spendCache.set(key, { at: now.getTime(), spend });
  spend.catch(() => {
    if (spendCache.get(key)?.spend === spend) spendCache.delete(key);
  });
  // Keep the cache to the current periods.
  for (let stale of spendCache.keys()) if (stale !== key) spendCache.delete(stale);
  return spend;
}

/** Forget every cached reading (tests, and after an admin changes a limit). */
export function clearSpendCache(): void {
  spendCache.clear();
}

// --- The Reporting tab ---

type Sums = {
  cost: number | null; tokensIn: number | null; tokensOut: number | null;
  cachedRequests: number | null; erroredRequests: number | null;
};

type ReportResponse = {
  viewer: { accounts: {
    series: { count: number; sum: { cost: number | null } | null;
              dimensions: { at: string; user: string } }[];
    users: { count: number; sum: Sums | null; dimensions: { user: string } }[];
    models: { count: number; sum: Sums | null; dimensions: { model: string; provider: string } }[];
    userModels: { count: number; sum: { cost: number | null } | null;
                  dimensions: { user: string; model: string } }[];
  }[] };
};

const RANGE_MS: Record<UsageRange, number> = {
  "24h": 24 * 3600_000,
  "7d": 7 * 24 * 3600_000,
  "30d": 30 * 24 * 3600_000,
};

function reportQuery(bucket: "hour" | "day"): string {
  let at = bucket === "hour" ? "datetimeHour" : "date";
  let sums = "sum { cost tokensIn tokensOut cachedRequests erroredRequests }";
  return `query UsageReport($account: string!, $gateway: string!, $start: Time!, $end: Time!,
      $limit: uint64!) {
    viewer { accounts(filter: { accountTag: $account }) {
      series: aiGatewayRequestsAdaptiveGroups(limit: $limit, orderBy: [${at}_ASC],
          filter: { gateway: $gateway, datetime_geq: $start, datetime_leq: $end }) {
        count sum { cost } dimensions { at: ${at} user: metadataValue(key: "user") }
      }
      users: aiGatewayRequestsAdaptiveGroups(limit: $limit, orderBy: [sum_cost_DESC],
          filter: { gateway: $gateway, datetime_geq: $start, datetime_leq: $end }) {
        count ${sums} dimensions { user: metadataValue(key: "user") }
      }
      models: aiGatewayRequestsAdaptiveGroups(limit: $limit, orderBy: [sum_cost_DESC],
          filter: { gateway: $gateway, datetime_geq: $start, datetime_leq: $end }) {
        count ${sums} dimensions { model provider }
      }
      userModels: aiGatewayRequestsAdaptiveGroups(limit: $limit, orderBy: [sum_cost_DESC],
          filter: { gateway: $gateway, datetime_geq: $start, datetime_leq: $end }) {
        count sum { cost } dimensions { user: metadataValue(key: "user") model }
      }
    } }
  }`;
}

function breakdown(key: string, count: number, sum: Sums | null, provider?: string)
    : UsageBreakdown {
  return {
    key,
    ...(provider !== undefined ? { provider } : {}),
    requests: count,
    costUsd: sum?.cost ?? 0,
    tokensIn: sum?.tokensIn ?? 0,
    tokensOut: sum?.tokensOut ?? 0,
    cachedRequests: sum?.cachedRequests ?? 0,
    erroredRequests: sum?.erroredRequests ?? 0,
  };
}

// A bucket's start in epoch milliseconds: a "date" is a UTC day.
function bucketStart(at: string, bucket: "hour" | "day"): number {
  return Date.parse(bucket === "day" ? `${at}T00:00:00Z` : at);
}

/** Read the Reporting tab's usage over `range`, ending at `now`. */
export async function fetchUsageReport(creds: AnalyticsCredentials, range: UsageRange, now: Date)
    : Promise<UsageReport> {
  let bucket: "hour" | "day" = range === "30d" ? "day" : "hour";
  let end = now;
  let start = new Date(now.getTime() - RANGE_MS[range]);
  let data = await cloudflareGraphQl<ReportResponse>(creds.token, reportQuery(bucket), {
    account: creds.accountId, gateway: creds.gateway, limit: GROUP_LIMIT,
    start: start.toISOString(), end: end.toISOString(),
  });
  let account = data.viewer.accounts[0];
  let byUser = (account?.users ?? []).map(g => breakdown(g.dimensions.user, g.count, g.sum));
  let byModel = (account?.models ?? []).map(g =>
      breakdown(g.dimensions.model, g.count, g.sum, g.dimensions.provider));
  let totals: UsageTotals = byModel.reduce<UsageTotals>((t, m) => ({
    requests: t.requests + m.requests,
    costUsd: t.costUsd + m.costUsd,
    tokensIn: t.tokensIn + m.tokensIn,
    tokensOut: t.tokensOut + m.tokensOut,
    cachedRequests: t.cachedRequests + m.cachedRequests,
    erroredRequests: t.erroredRequests + m.erroredRequests,
  }), { requests: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, cachedRequests: 0,
        erroredRequests: 0 });
  let series: UsagePoint[] = (account?.series ?? []).map(g => ({
    at: bucketStart(g.dimensions.at, bucket),
    user: g.dimensions.user,
    requests: g.count,
    costUsd: g.sum?.cost ?? 0,
  }));
  let byUserModel = (account?.userModels ?? []).map(g => ({
    user: g.dimensions.user, model: g.dimensions.model, requests: g.count,
    costUsd: g.sum?.cost ?? 0,
  }));
  return { range, bucket, start, end, totals, series, byUser, byModel, byUserModel };
}
