// A small client for the Cloudflare REST and GraphQL APIs the Users page calls: the Access policy
// (adding and removing users) and AI Gateway analytics (reporting and spend limits). Each uses its
// own secret, so a deployment can grant one without the other:
//   - USER_ADMIN_ACCESS_TOKEN: Access: Apps and Policies Edit (plus Revoke for ending sessions).
//   - USER_ADMIN_ANALYTICS_TOKEN: Account Analytics Read (or AI Gateway Read) on the gateway's
//     account.
// Tokens never leave the Worker: errors name the call and Cloudflare's message, not the token.

const API_BASE = "https://api.cloudflare.com/client/v4";

/** How long one Cloudflare API call may take before it is abandoned. */
const REQUEST_TIMEOUT_MS = 15_000;

/** A Cloudflare API call failed; `message` is safe to show an admin. */
export class CloudflareApiError extends Error {}

/** The account the Users page's API calls address. */
export function userAdminAccountId(env: Cloudflare.Env): string | undefined {
  return env.USER_ADMIN_ACCOUNT_ID || env.CF_AI_GATEWAY_ACCOUNT_ID || undefined;
}

/** What reading AI Gateway analytics needs, or null when the deployment lacks any of it. */
export type AnalyticsCredentials = { token: string; accountId: string; gateway: string };

/** The analytics credentials of `env`, or null when the deployment can't read analytics. */
export function analyticsCredentials(env: Cloudflare.Env): AnalyticsCredentials | null {
  let token = env.USER_ADMIN_ANALYTICS_TOKEN;
  let accountId = userAdminAccountId(env);
  let gateway = env.CF_AI_GATEWAY;
  return token && accountId && gateway ? { token, accountId, gateway } : null;
}

/** What editing the Access policy needs, or null when the deployment lacks any of it. */
export type AccessCredentials = { token: string; accountId: string; audience: string };

/** The Access credentials of `env`, or null when the deployment can't edit its Access policy. */
export function accessCredentials(env: Cloudflare.Env): AccessCredentials | null {
  let token = env.USER_ADMIN_ACCESS_TOKEN;
  let accountId = userAdminAccountId(env);
  let audience = env.CF_ACCESS_AUD;
  return token && accountId && audience ? { token, accountId, audience } : null;
}

type Envelope<T> = {
  success?: boolean;
  result?: T;
  errors?: { code?: number; message?: string }[];
};

// The first error message Cloudflare gave, or the status.
function describeFailure(status: number, body: Envelope<unknown> | null): string {
  let message = body?.errors?.find(e => e.message)?.message;
  return message ? `${message} (HTTP ${status})` : `HTTP ${status}`;
}

/** Call the REST API and return its `result`. Throws CloudflareApiError on any failure. */
export async function cloudflareRest<T>(token: string, method: "GET" | "POST" | "PUT",
                                        path: string, what: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        "Authorization": `Bearer ${token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new CloudflareApiError(`Couldn't reach Cloudflare to ${what}: ${String(err)}`);
  }
  let parsed: Envelope<T> | null = null;
  try {
    parsed = await response.json() as Envelope<T>;
  } catch {
    // Reported below with the status.
  }
  if (!response.ok || !parsed?.success || parsed.result === undefined) {
    throw new CloudflareApiError(
        `Cloudflare refused to ${what}: ${describeFailure(response.status, parsed)}`);
  }
  return parsed.result;
}

type GraphQlResponse<T> = { data?: T | null; errors?: { message?: string }[] | null };

/** Run a GraphQL Analytics API query. Throws CloudflareApiError on any failure. */
export async function cloudflareGraphQl<T>(token: string, query: string,
                                           variables: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/graphql`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new CloudflareApiError(`Couldn't reach Cloudflare analytics: ${String(err)}`);
  }
  let parsed: GraphQlResponse<T> | null = null;
  try {
    parsed = await response.json() as GraphQlResponse<T>;
  } catch {
    // Reported below with the status.
  }
  let message = parsed?.errors?.find(e => e.message)?.message;
  if (!response.ok || message || !parsed?.data) {
    throw new CloudflareApiError(
        `Cloudflare analytics refused the query: ${message ?? `HTTP ${response.status}`}`);
  }
  return parsed.data;
}
