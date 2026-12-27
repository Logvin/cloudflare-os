// What the Users page's AdminApi methods do, kept out of admin-settings.ts so that file stays close
// to upstream. AdminApiImpl checks that the caller is an admin (when it is minted) and passes in
// the stubs and the audit actor; everything here assumes an admin is calling.

import {
  ADMIN_LIST_MAX_LIMIT, isTimeZone, isUsageRange, normalizeManagedUserEmail, normalizeManagedUserId,
  type AdminUserRecord, type ManagedModel, type ManagedUser, type UsageAlert, type UsageRange,
  type UsageReport, type UserManagementView, type UserPolicy,
} from "@gadgets/workshop-shared/api";
import type { AdminSettingActor } from "../admin-access.js";
import type { AdminSettings } from "../admin-settings.js";
import { getGatewayModels } from "../ai-gateway.js";
import { isDeploymentAdmin } from "../auth/config.js";
import { createWorkshopLogger } from "../observability.js";
import type { UserDirectoryDurableObject } from "../user-directory.js";
import {
  readManagedAccessPolicy, revokeAccessSessions, setAccessPolicyEmail,
  type ManagedAccessPolicy,
} from "./access-policy.js";
import { accessCredentials, analyticsCredentials } from "./cloudflare-api.js";
import { isDefaultUserPolicy, isUserRemoved, userPolicyOf, validateUserPolicy } from "./policy.js";
import {
  cachedSpendByUser, clearSpendCache, fetchUsageReport, usagePeriods, type SpendByUser,
} from "./usage-analytics.js";

const logger = createWorkshopLogger("workshop.user-admin");

/** The most directory pages getUserManagement() reads: 10,000 accounts. */
const MAX_DIRECTORY_PAGES = 50;

/** What the service reaches: the deployment's settings object and user directory. */
export type UserAdminContext = {
  env: Cloudflare.Env;
  admin: DurableObjectStub<AdminSettings>;
  directories: DurableObjectNamespace<UserDirectoryDurableObject>;
  /** The id of the admin calling, lowercased. */
  adminUserId: string;
  /** The audit actor for a change made through `method`. */
  actor: (method: "addManagedUser" | "removeManagedUser" | "setUserPolicy" | "setUsageTimeZone")
      => AdminSettingActor;
};

// Every account in the directory.
async function listAllAccounts(ctx: UserAdminContext): Promise<AdminUserRecord[]> {
  let accounts: AdminUserRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_DIRECTORY_PAGES; page++) {
    let result = await ctx.directories.getByName("").listUsers(
        { ...(cursor !== undefined ? { cursor } : {}), limit: ADMIN_LIST_MAX_LIMIT });
    accounts.push(...result.users.map(user =>
        ({ ...user, isAdmin: isDeploymentAdmin(ctx.env, user.id) })));
    cursor = result.nextCursor;
    if (cursor === undefined) break;
  }
  return accounts;
}

// The language models the deployment offers, in picker order.
async function offeredModels(env: Cloudflare.Env): Promise<ManagedModel[]> {
  let models = await getGatewayModels(env);
  if (!models) return [];
  return models.list("language").map(model => ({
    id: model.id,
    name: model.name,
    provider: models.resolve(model.id)?.config.provider ?? "",
  }));
}

// Settled with a warning rather than failing the whole page.
async function attempt<T>(warnings: string[], what: string, run: () => Promise<T>)
    : Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    logger.warn(`couldn't ${what}`, { event: "user-admin.read.failed", operation: what, error });
    warnings.push(error instanceof Error ? error.message : `Couldn't ${what}.`);
    return null;
  }
}

/** Everything the User Management tab shows. */
export async function getUserManagement(ctx: UserAdminContext): Promise<UserManagementView> {
  // The committed config, not the KV mirror, so the page shows a change the moment it is made.
  let config = await ctx.admin.committedAdminConfig();
  let warnings: string[] = [];
  let access = accessCredentials(ctx.env);
  let analytics = analyticsCredentials(ctx.env);
  let now = new Date();

  let [accounts, policy, spend, models] = await Promise.all([
    listAllAccounts(ctx),
    access
      ? attempt<ManagedAccessPolicy>(warnings, "read the Access policy",
          () => readManagedAccessPolicy(access))
      : Promise.resolve(null),
    analytics
      ? attempt<SpendByUser>(warnings, "read spend from AI Gateway analytics",
          () => cachedSpendByUser(analytics, usagePeriods(now, config.usageTimeZone), now))
      : Promise.resolve(null),
    offeredModels(ctx.env),
  ]);

  let byEmail = new Map<string, AdminUserRecord>();
  for (let account of accounts) byEmail.set(account.id.toLowerCase(), account);
  let emails = new Set<string>([
    ...byEmail.keys(),
    ...(policy?.emails ?? []),
    ...config.removedUsers,
    ...Object.keys(config.userPolicies),
  ]);

  let users: ManagedUser[] = [...emails].toSorted().map(email => {
    let account = byEmail.get(email);
    let entry: ManagedUser = {
      email,
      // Unknown (null) when the policy could not be read, or there is none to read.
      inAccessPolicy: policy ? policy.emails.includes(email) : null,
      hasAccount: account !== undefined,
      isAdmin: account?.isAdmin ?? isDeploymentAdmin(ctx.env, email),
      removed: isUserRemoved(config, email),
      policy: userPolicyOf(config, email),
      spend: spend ? (spend.get(email) ?? { todayUsd: 0, monthUsd: 0 }) : null,
    };
    if (account?.name && account.name !== account.id) entry.name = account.name;
    if (account?.lastLogin) entry.lastLogin = account.lastLogin;
    return entry;
  });

  if (policy && policy.sharedWith.length > 1) {
    warnings.push(`The Access policy "${policy.policyName}" also protects ` +
        `${policy.sharedWith.length - 1} other application(s) (${policy.sharedWith.join(", ")}). ` +
        "Adding or removing a user changes who can reach all of them.");
  }

  return {
    users,
    models,
    timeZone: config.usageTimeZone,
    accessManagementAvailable: access !== null,
    analyticsAvailable: analytics !== null,
    warnings,
  };
}

/** Let `rawEmail` sign in: admit it to the Access policy and lift a removal. */
export async function addManagedUser(ctx: UserAdminContext, rawEmail: string): Promise<void> {
  let email = normalizeManagedUserEmail(rawEmail);
  let actor = ctx.actor("addManagedUser");
  let access = accessCredentials(ctx.env);
  if (!access) {
    throw new Error("This deployment can't edit its Access policy: set the " +
        "USER_ADMIN_ACCESS_TOKEN secret on the backend Worker.");
  }
  await ctx.admin.recordAccessPolicyChange(actor, email, true);
  await setAccessPolicyEmail(access, email, true);
  await ctx.admin.setUserRemoved(actor, email, false);
}

/**
 * Stop `rawId` using the deployment: refuse it in the app (new sessions on an Access deployment,
 * and every chat turn and model call on any deployment), then on an Access deployment take it out
 * of the Access policy and end its Access sessions. Their account and workspaces are kept.
 */
export async function removeManagedUser(ctx: UserAdminContext, rawId: string): Promise<void> {
  let email = normalizeManagedUserId(rawId);
  if (email === ctx.adminUserId) throw new Error("You can't remove yourself.");
  if (isDeploymentAdmin(ctx.env, email)) {
    throw new Error("Deployment admins are set in the ADMINS variable and can't be removed here.");
  }
  let actor = ctx.actor("removeManagedUser");
  // Refused in the app first, so that the user is out even if the Access calls fail.
  await ctx.admin.setUserRemoved(actor, email, true);
  // Without Cloudflare Access there is no policy to edit: the app's refusal is the removal.
  if (!ctx.env.CF_ACCESS_AUD) return;
  let access = accessCredentials(ctx.env);
  if (!access) {
    throw new Error("Blocked in the app (they can't chat or start a session), but this " +
        "deployment can't edit its Access policy: set the USER_ADMIN_ACCESS_TOKEN secret on the " +
        "backend Worker, or remove them in the Cloudflare dashboard.");
  }
  await ctx.admin.recordAccessPolicyChange(actor, email, false);
  await setAccessPolicyEmail(access, email, false);
  try {
    await revokeAccessSessions(access, email);
  } catch (error) {
    // The app already refuses them, and the policy no longer admits them.
    logger.warn("couldn't end a removed user's Access sessions", {
      event: "user-admin.revoke.failed", error,
    });
  }
}

/** Set `rawEmail`'s policy. */
export async function setUserPolicy(ctx: UserAdminContext, rawId: string, raw: UserPolicy)
    : Promise<void> {
  let userId = normalizeManagedUserId(rawId);
  let policy = validateUserPolicy(raw);
  await ctx.admin.setUserPolicyEntry(ctx.actor("setUserPolicy"), userId,
      isDefaultUserPolicy(policy) ? null : policy);
  clearSpendCache();
}

/** Set the time zone limits reset in. */
export async function setUsageTimeZone(ctx: UserAdminContext, timeZone: string): Promise<void> {
  if (!isTimeZone(timeZone)) throw new Error(`Unknown time zone: ${timeZone}`);
  await ctx.admin.updateAdminConfig({ usageTimeZone: timeZone }, ctx.actor("setUsageTimeZone"));
  clearSpendCache();
}

/** The Reporting tab's usage over `range`. */
export async function getUsageReport(ctx: UserAdminContext, range: UsageRange)
    : Promise<UsageReport> {
  if (!isUsageRange(range)) throw new Error(`Unknown range: ${String(range)}`);
  let analytics = analyticsCredentials(ctx.env);
  if (!analytics) {
    throw new Error("This deployment can't read AI Gateway analytics: set the " +
        "USER_ADMIN_ANALYTICS_TOKEN secret on the backend Worker.");
  }
  return await fetchUsageReport(analytics, range, new Date());
}

/** Every spend alert, newest first. */
export async function listUsageAlerts(ctx: UserAdminContext): Promise<UsageAlert[]> {
  return await ctx.admin.listUsageAlerts();
}

/** Mark every spend alert as seen. */
export async function acknowledgeUsageAlerts(ctx: UserAdminContext): Promise<void> {
  await ctx.admin.acknowledgeUsageAlerts();
}
