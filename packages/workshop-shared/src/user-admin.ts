// Types for the Users page: managing who may sign in, which models each person may use, how much
// they may spend, and reporting usage from the deployment's AI Gateway. Served by the AdminApi
// methods getUserManagement() through acknowledgeUsageAlerts().

/** The most a daily or monthly spend limit may be, in US dollars. */
export const MAX_USER_SPEND_LIMIT_USD = 100_000;

/** The share of a spend limit at which an alert warns that a user is close to it. */
export const USAGE_WARNING_RATIO = 0.8;

/** The most usage alerts the deployment keeps; older ones are dropped first. */
export const MAX_USAGE_ALERTS = 200;

/** The longest email address the Users page accepts. */
export const MAX_MANAGED_USER_EMAIL_LENGTH = 254;

/** The time zone limits reset in when none is chosen. */
export const DEFAULT_USAGE_TIME_ZONE = "UTC";

/**
 * What one person may do, as an admin set it on the Users page. A user with no policy has the
 * default: every model the deployment offers, and no spend limits.
 */
export type UserPolicy = {
  /** The ids of the models the user may chat with, or null for every model the deployment offers. */
  allowedModels: string[] | null;
  /** The most the user may spend in one day, in US dollars, or null for no daily limit. */
  dailyLimitUsd: number | null;
  /** The most the user may spend in one month, in US dollars, or null for no monthly limit. */
  monthlyLimitUsd: number | null;
};

/** The policy of a user no admin has set one for. */
export const DEFAULT_USER_POLICY: UserPolicy = {
  allowedModels: null,
  dailyLimitUsd: null,
  monthlyLimitUsd: null,
};

/** One person on the Users page: someone the Access policy admits, who has signed in, or both. */
export type ManagedUser = {
  /** The email address, lowercased: the user's id on a Cloudflare Access deployment. */
  email: string;
  /** The display name the directory last saw, when they have signed in. */
  name?: string;
  /** Whether the Access policy lets this address sign in; null when that is unknown. */
  inAccessPolicy: boolean | null;
  /** Whether they have signed in at least once. */
  hasAccount: boolean;
  /** When they last started a session, to within an hour. */
  lastLogin?: Date;
  /** Whether they are a deployment admin (named in the ADMINS variable). */
  isAdmin: boolean;
  /** Whether an admin removed them: the app refuses them even with a valid Access session. */
  removed: boolean;
  /** What they may do. */
  policy: UserPolicy;
  /** What AI Gateway says they spent today and this month, or null when it can't be read. */
  spend: { todayUsd: number; monthUsd: number } | null;
};

/** A model an admin may grant on the Users page. */
export type ManagedModel = {
  id: string;
  name: string;
  provider: string;
};

/** Everything the User Management tab shows. */
export type UserManagementView = {
  users: ManagedUser[];
  /** The language models the deployment offers, in the order the model picker shows them. */
  models: ManagedModel[];
  /** The IANA time zone daily and monthly limits reset in. */
  timeZone: string;
  /** Whether the Worker can edit the Access policy (USER_ADMIN_ACCESS_TOKEN and Access are set). */
  accessManagementAvailable: boolean;
  /** Whether the Worker can read AI Gateway analytics (USER_ADMIN_ANALYTICS_TOKEN is set). */
  analyticsAvailable: boolean;
  /** Why the Access policy or the analytics could not be read, when one of them failed. */
  warnings: string[];
};

/** The periods the Reporting tab offers. */
export const USAGE_RANGES = ["24h", "7d", "30d"] as const;

/** One of USAGE_RANGES. */
export type UsageRange = typeof USAGE_RANGES[number];

/** Whether `value` is one of USAGE_RANGES. */
export function isUsageRange(value: unknown): value is UsageRange {
  return (USAGE_RANGES as readonly unknown[]).includes(value);
}

/** Usage totals over some set of AI Gateway requests. */
export type UsageTotals = {
  requests: number;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  cachedRequests: number;
  erroredRequests: number;
};

/** One user's or one model's share of the usage in a report. */
export type UsageBreakdown = UsageTotals & {
  /** The user's id, or "" for requests that carried no user (such as an admin's model test). */
  key: string;
  /** For a model: its provider as AI Gateway names it. */
  provider?: string;
};

/** One time bucket of one user's usage. */
export type UsagePoint = {
  /** The bucket's start, in epoch milliseconds. */
  at: number;
  /** The user's id, or "" for requests that carried none. */
  user: string;
  requests: number;
  costUsd: number;
};

/** The Reporting tab's data, read from the deployment's AI Gateway analytics. */
export type UsageReport = {
  range: UsageRange;
  /** The size of one point of `series`. */
  bucket: "hour" | "day";
  start: Date;
  end: Date;
  totals: UsageTotals;
  series: UsagePoint[];
  byUser: UsageBreakdown[];
  byModel: UsageBreakdown[];
  /** Cost by user and model together, for the user/model matrix. */
  byUserModel: { user: string; model: string; requests: number; costUsd: number }[];
};

/** An alert that a user neared or reached a spend limit. */
export type UsageAlert = {
  /** Stable for one user, limit, level and period, so one crossing alerts once. */
  id: string;
  user: string;
  limit: "daily" | "monthly";
  /** "warning" at USAGE_WARNING_RATIO of the limit, "reached" at the limit. */
  level: "warning" | "reached";
  spentUsd: number;
  limitUsd: number;
  /** The day (YYYY-MM-DD) or month (YYYY-MM) the limit covers, in the deployment's time zone. */
  period: string;
  at: Date;
  acknowledged: boolean;
};

/**
 * Normalize an email address an admin typed: trimmed and lowercased. Throws unless it looks like
 * one address (one "@", something on each side, a dot in the domain, no spaces or commas).
 */
export function normalizeManagedUserEmail(raw: string): string {
  let email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > MAX_MANAGED_USER_EMAIL_LENGTH ||
      !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) {
    throw new Error(`"${raw}" is not an email address.`);
  }
  return email;
}

/**
 * Normalize the id of a user the Users page already lists: an email on a Cloudflare Access
 * deployment, a username on a password one. Trimmed and lowercased; throws for one that is empty,
 * too long, or holds whitespace or control characters.
 */
export function normalizeManagedUserId(raw: string): string {
  let id = raw.trim().toLowerCase();
  if (id.length === 0 || id.length > MAX_MANAGED_USER_EMAIL_LENGTH || /[\s\p{Cc}]/u.test(id)) {
    throw new Error(`"${raw}" is not a user id.`);
  }
  return id;
}

/** Whether `zone` is an IANA time zone this runtime knows. */
export function isTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone.length === 0 || zone.length > 64) return false;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone !== "";
  } catch {
    return false;
  }
}
