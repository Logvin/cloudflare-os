// Adding and removing users in the deployment's Cloudflare Access policy: the allow policy of the
// Access application whose audience is CF_ACCESS_AUD. Only that policy's `email` include rules are
// read or changed; every other rule (groups, domains, IdP rules) is kept as it is. A reusable
// policy may protect other applications too, which the Users page names (`sharedWith`).

import { CloudflareApiError, cloudflareRest, type AccessCredentials } from "./cloudflare-api.js";

type AccessRule = Record<string, unknown>;

type AccessPolicy = {
  id: string;
  name: string;
  decision: string;
  include: AccessRule[];
  exclude?: AccessRule[];
  require?: AccessRule[];
  session_duration?: string;
  approval_required?: boolean;
  approval_groups?: unknown[];
  isolation_required?: boolean;
  purpose_justification_required?: boolean;
  purpose_justification_prompt?: string;
};

type AccessApp = {
  id: string;
  name?: string;
  domain?: string;
  aud?: string;
  policies?: (Partial<AccessPolicy> & { id: string })[];
};

/** The Access policy the Users page edits, as it reads it. */
export type ManagedAccessPolicy = {
  policyId: string;
  policyName: string;
  /** The addresses its `email` include rules admit, lowercased. */
  emails: string[];
  /** The names of the Access applications this policy protects, this deployment's included. */
  sharedWith: string[];
};

// The address an include rule names, when it is an email rule.
function emailOf(rule: AccessRule): string | undefined {
  let email = (rule.email as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email.toLowerCase() : undefined;
}

// The allow policy of `app` the Users page edits: the first allow policy with an email rule, else
// the first allow policy.
function pickPolicy(app: AccessApp): { id: string } | undefined {
  let allows = (app.policies ?? []).filter(p => p.decision === "allow");
  return allows.find(p => (p.include ?? []).some(rule => emailOf(rule) !== undefined)) ?? allows[0];
}

// Every Access application in the account (the list is small; one page holds a deployment's).
async function listApps(creds: AccessCredentials): Promise<AccessApp[]> {
  return await cloudflareRest<AccessApp[]>(creds.token, "GET",
      `/accounts/${creds.accountId}/access/apps?per_page=1000`, "list Access applications");
}

async function getPolicy(creds: AccessCredentials, policyId: string): Promise<AccessPolicy> {
  return await cloudflareRest<AccessPolicy>(creds.token, "GET",
      `/accounts/${creds.accountId}/access/policies/${policyId}`, "read the Access policy");
}

// The policy and the applications that use it.
async function locatePolicy(creds: AccessCredentials)
    : Promise<{ policy: AccessPolicy; sharedWith: string[] }> {
  let apps = await listApps(creds);
  let app = apps.find(a => a.aud === creds.audience);
  if (!app) {
    throw new CloudflareApiError(
        "No Access application has this deployment's audience (CF_ACCESS_AUD).");
  }
  let picked = pickPolicy(app);
  if (!picked) {
    throw new CloudflareApiError(`The Access application "${app.name ?? app.id}" has no allow ` +
        "policy to add users to.");
  }
  let policy = await getPolicy(creds, picked.id);
  let sharedWith = apps
      .filter(a => (a.policies ?? []).some(p => p.id === picked.id))
      .map(a => a.name ?? a.domain ?? a.id);
  return { policy, sharedWith };
}

/** Read the policy the Users page edits. */
export async function readManagedAccessPolicy(creds: AccessCredentials)
    : Promise<ManagedAccessPolicy> {
  let { policy, sharedWith } = await locatePolicy(creds);
  let emails = [...new Set(policy.include.flatMap(rule => emailOf(rule) ?? []))];
  return { policyId: policy.id, policyName: policy.name, emails, sharedWith };
}

// The body of a PUT that changes only the include list: everything the GET returned (a PUT replaces
// the whole policy, so a field left out would be reset, such as MFA or connection rules), minus
// the fields the API sets itself.
const READ_ONLY_POLICY_FIELDS = new Set(["id", "uid", "created_at", "updated_at", "reusable",
                                          "app_count", "precedence"]);

function writableFields(policy: AccessPolicy, include: AccessRule[]) {
  let body: Record<string, unknown> = Object.fromEntries(
      Object.entries(policy).filter(([key]) => !READ_ONLY_POLICY_FIELDS.has(key)));
  body.include = include;
  body.exclude ??= [];
  body.require ??= [];
  return body;
}

/**
 * Change the policy's email rules for `email`: admit it when `admit`, else drop every email rule
 * naming it. Returns whether the policy changed. Throws CloudflareApiError when the policy can't be
 * read or written.
 */
export async function setAccessPolicyEmail(creds: AccessCredentials, email: string,
                                           admit: boolean): Promise<boolean> {
  let { policy } = await locatePolicy(creds);
  let present = policy.include.some(rule => emailOf(rule) === email);
  if (present === admit) return false;
  let include = admit
    ? [...policy.include, { email: { email } }]
    : policy.include.filter(rule => emailOf(rule) !== email);
  if (include.length === 0) {
    throw new CloudflareApiError("That would leave the Access policy admitting no one. Add " +
        "another user first.");
  }
  await cloudflareRest<AccessPolicy>(creds.token, "PUT",
      `/accounts/${creds.accountId}/access/policies/${policy.id}`, "update the Access policy",
      writableFields(policy, include));
  return true;
}

/** End `email`'s Cloudflare Access sessions, so its next request must sign in again. */
export async function revokeAccessSessions(creds: AccessCredentials, email: string)
    : Promise<void> {
  await cloudflareRest<unknown>(creds.token, "POST",
      `/accounts/${creds.accountId}/access/organizations/revoke_user`,
      "end the user's Access sessions", { email });
}
