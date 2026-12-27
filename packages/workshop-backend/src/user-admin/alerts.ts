// The Users page's spend alerts: kept by the AdminSettings Durable Object, newest first. One
// crossing of one threshold alerts once: an alert's id names its user, limit, level and period.

import { MAX_USAGE_ALERTS, type UsageAlert } from "@gadgets/workshop-shared/api";

/** An alert as raised, before it is kept. */
export type NewUsageAlert = Omit<UsageAlert, "id" | "acknowledged">;

/** The id of `alert`: one per user, limit, level and period. */
export function usageAlertId(alert: Pick<UsageAlert, "user" | "limit" | "level" | "period">)
    : string {
  return `${alert.user}|${alert.limit}|${alert.level}|${alert.period}`;
}

/**
 * The list with `alert` added at the front, or null when an alert with its id is already kept.
 * Drops the oldest past MAX_USAGE_ALERTS.
 */
export function withUsageAlert(alerts: readonly UsageAlert[], alert: NewUsageAlert)
    : UsageAlert[] | null {
  let id = usageAlertId(alert);
  if (alerts.some(kept => kept.id === id)) return null;
  return [{ ...alert, id, acknowledged: false }, ...alerts].slice(0, MAX_USAGE_ALERTS);
}

/** The list with every alert acknowledged. */
export function acknowledgedUsageAlerts(alerts: readonly UsageAlert[]): UsageAlert[] {
  return alerts.map(alert => alert.acknowledged ? alert : { ...alert, acknowledged: true });
}
