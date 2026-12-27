// The Users page's per-user policies: validating what an admin sets, reading what is stored, and
// answering what one user may do. Pure functions over the admin config, so the hot paths (the
// model picker, a chat turn, the /api session) can use them with the config they already read.

import {
  DEFAULT_USAGE_TIME_ZONE, DEFAULT_USER_POLICY, MAX_USER_SPEND_LIMIT_USD, isTimeZone,
  type UserPolicy,
} from "@gadgets/workshop-shared/api";

/** The most models one policy may list: far more than any deployment offers. */
const MAX_ALLOWED_MODELS = 500;

/** The longest model id a policy may list. */
const MAX_MODEL_ID_LENGTH = 256;

// A spend limit as stored: a finite, non-negative number of dollars no larger than the maximum,
// rounded to the cent, or null for none.
function parseLimit(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 ||
      value > MAX_USER_SPEND_LIMIT_USD) {
    return undefined;
  }
  return Math.round(value * 100) / 100;
}

/**
 * The policy `raw` holds, or undefined when it is not one. Model ids are deduplicated and kept in
 * the order given.
 */
export function parseUserPolicy(raw: unknown): UserPolicy | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  let { allowedModels, dailyLimitUsd, monthlyLimitUsd } = raw as Partial<UserPolicy>;
  let models: string[] | null;
  if (allowedModels === null || allowedModels === undefined) {
    models = null;
  } else if (Array.isArray(allowedModels) && allowedModels.length <= MAX_ALLOWED_MODELS &&
      allowedModels.every(id => typeof id === "string" && id.length > 0 &&
          id.length <= MAX_MODEL_ID_LENGTH)) {
    models = [...new Set(allowedModels)];
  } else {
    return undefined;
  }
  let daily = parseLimit(dailyLimitUsd ?? null);
  let monthly = parseLimit(monthlyLimitUsd ?? null);
  if (daily === undefined || monthly === undefined) return undefined;
  return { allowedModels: models, dailyLimitUsd: daily, monthlyLimitUsd: monthly };
}

/** The policy an admin sets, validated. Throws with a message the admin can act on. */
export function validateUserPolicy(raw: UserPolicy): UserPolicy {
  let policy = parseUserPolicy(raw);
  if (!policy) {
    throw new Error("Invalid user policy: limits must be dollar amounts from 0 to " +
        `${MAX_USER_SPEND_LIMIT_USD.toLocaleString("en-US")}, and models a list of model ids.`);
  }
  return policy;
}

/** Whether `policy` is the default one, which need not be stored. */
export function isDefaultUserPolicy(policy: UserPolicy): boolean {
  return policy.allowedModels === null && policy.dailyLimitUsd === null &&
      policy.monthlyLimitUsd === null;
}

/** The stored policies of a config as read, dropping any entry that is not a policy. */
export function parseUserPolicies(raw: unknown): Record<string, UserPolicy> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  // Object.fromEntries defines own properties, so a stored "__proto__" key stays an ordinary entry.
  return Object.fromEntries(Object.entries(raw).flatMap(([user, stored]) => {
    let policy = parseUserPolicy(stored);
    return policy && !isDefaultUserPolicy(policy) ? [[user.toLowerCase(), policy]] : [];
  }));
}

/** The removed users of a config as read: lowercased, deduplicated strings. */
export function parseRemovedUsers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((v): v is string => typeof v === "string" && v.length > 0)
      .map(v => v.toLowerCase()))];
}

/** The usage time zone of a config as read. */
export function parseUsageTimeZone(raw: unknown): string {
  return isTimeZone(raw) ? raw : DEFAULT_USAGE_TIME_ZONE;
}

/** What the Users page settings of a config need: a subset, so tests can pass a literal. */
export type UserAdminConfig = {
  userPolicies: Record<string, UserPolicy>;
  removedUsers: string[];
  usageTimeZone: string;
};

/** The policy of `userId`, DEFAULT_USER_POLICY when no admin set one. */
export function userPolicyOf(config: Pick<UserAdminConfig, "userPolicies">, userId: string)
    : UserPolicy {
  return Object.hasOwn(config.userPolicies, userId.toLowerCase())
    ? config.userPolicies[userId.toLowerCase()]
    : DEFAULT_USER_POLICY;
}

/** Whether an admin removed `userId` on the Users page. */
export function isUserRemoved(config: Pick<UserAdminConfig, "removedUsers">, userId: string)
    : boolean {
  return config.removedUsers.includes(userId.toLowerCase());
}

/** Whether `userId` may chat with model `modelId`. */
export function isModelAllowed(config: Pick<UserAdminConfig, "userPolicies">, userId: string,
                               modelId: string): boolean {
  let allowed = userPolicyOf(config, userId).allowedModels;
  return allowed === null || allowed.includes(modelId);
}
