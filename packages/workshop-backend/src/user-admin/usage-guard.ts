// The spend check a chat turn makes before it starts: whether the requesting user is within the
// daily and monthly limits an admin set on the Users page, raising an alert when they near or reach
// one. Spend is what AI Gateway's analytics say (see usage-analytics.ts), so a limit holds to
// within the analytics' delay plus SPEND_CACHE_TTL_MS: a turn already running finishes, and one
// started in that window can pass a limit by its own cost.
//
// The check fails open: when analytics can't be read (no token, or Cloudflare refuses or is
// unreachable) the turn proceeds and the failure is logged, so an analytics outage doesn't lock
// everyone out. The Users page says when analytics are unavailable.

import { USAGE_WARNING_RATIO, type UsageAlert } from "@gadgets/workshop-shared/api";
import type { AdminConfig } from "../storage-schema/admin-settings-storage.js";
import { createWorkshopLogger } from "../observability.js";
import { usageAlertId, type NewUsageAlert } from "./alerts.js";
import { analyticsCredentials } from "./cloudflare-api.js";
import { userPolicyOf } from "./policy.js";
import { cachedSpendByUser, usagePeriods } from "./usage-analytics.js";

const logger = createWorkshopLogger("workshop.user-admin.spend");

/** Where the check records the alerts it raises: AdminSettings.recordUsageAlert(). */
export type UsageAlertSink = (alert: NewUsageAlert) => Promise<unknown>;

/** The check's answer. `reason` is shown to the user whose turn it refuses. */
export type SpendCheck = { allowed: true } | { allowed: false; reason: string };

// The ids of the alerts this isolate has recorded, so that a user over a threshold doesn't cost a
// call to the AdminSettings object on every turn. Bounded: cleared when it grows large.
const recordedAlerts = new Set<string>();
const MAX_RECORDED_ALERTS = 1000;

function dollars(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

// The alert a spend of `spent` against `limit` raises, if any.
function alertLevel(spent: number, limit: number): UsageAlert["level"] | null {
  if (spent >= limit) return "reached";
  if (spent >= limit * USAGE_WARNING_RATIO) return "warning";
  return null;
}

/**
 * Check `userId`'s spend against their limits in `config`. Refuses when a limit is reached (a $0
 * limit refuses every turn), and records an alert through `sink` for each limit the spend has
 * neared or reached. A failure to record an alert is logged and does not change the answer.
 */
export async function checkUserSpend(env: Cloudflare.Env, config: AdminConfig, userId: string,
                                     sink: UsageAlertSink, now: Date = new Date())
    : Promise<SpendCheck> {
  let policy = userPolicyOf(config, userId);
  let limits = ([
    ["daily", policy.dailyLimitUsd],
    ["monthly", policy.monthlyLimitUsd],
  ] as const).filter((entry): entry is ["daily" | "monthly", number] => entry[1] !== null);
  if (limits.length === 0) return { allowed: true };

  let creds = analyticsCredentials(env);
  if (!creds) {
    logger.warn("spend limits are set but analytics can't be read; allowing the turn", {
      event: "user-admin.spend.unavailable", operation: "no-credentials",
    });
    return { allowed: true };
  }

  let periods = usagePeriods(now, config.usageTimeZone);
  let spend;
  try {
    spend = (await cachedSpendByUser(creds, periods, now)).get(userId.toLowerCase());
  } catch (error) {
    logger.warn("couldn't read spend from AI Gateway analytics; allowing the turn", {
      event: "user-admin.spend.unavailable", operation: "analytics-error", error,
    });
    return { allowed: true };
  }

  let refusal: string | undefined;
  for (let [limit, limitUsd] of limits) {
    let spentUsd = limit === "daily" ? spend?.todayUsd ?? 0 : spend?.monthUsd ?? 0;
    let level = alertLevel(spentUsd, limitUsd);
    if (!level) continue;
    let period = limit === "daily" ? periods.dayKey : periods.monthKey;
    let alert: NewUsageAlert =
        { user: userId.toLowerCase(), limit, level, spentUsd, limitUsd, period, at: now };
    let id = usageAlertId(alert);
    try {
      if (!recordedAlerts.has(id)) {
        await sink(alert);
        if (recordedAlerts.size >= MAX_RECORDED_ALERTS) recordedAlerts.clear();
        recordedAlerts.add(id);
      }
    } catch (error) {
      logger.warn("couldn't record a usage alert", {
        event: "user-admin.alert.record.failed", error,
      });
    }
    if (level === "reached" && refusal === undefined) {
      let resets = limit === "daily" ? "at midnight" : "at the start of next month";
      refusal = `You've reached your ${limit} usage limit of ${dollars(limitUsd)} ` +
          `(${dollars(spentUsd)} used). It resets ${resets} (${config.usageTimeZone}). ` +
          "Ask an admin if you need it raised.";
    }
  }
  return refusal === undefined ? { allowed: true } : { allowed: false, reason: refusal };
}
