import { useCallback, useEffect, useMemo, useState } from 'react'
import type { RpcStub } from 'capnweb'
import { Badge, Banner, Input, Loader, Select, useKumoToastManager } from '@cloudflare/kumo'
import { UserPlus } from '@phosphor-icons/react'
import type {
  AdminApi, ManagedUser, UsageAlert, UserManagementView, UserPolicy,
} from '@gadgets/workshop-shared/api'
import { WorkshopButton } from '../../components/WorkshopControls'
import { formatAgo } from './format'
import { RemoveUserDialog } from './RemoveUserDialog'
import { SpendCell } from './SpendCell'
import { UsageAlertsCard } from './UsageAlertsCard'
import { UserPolicyDialog } from './UserPolicyDialog'

// The zones offered for limit resets, plus the browser's own and the current one.
const COMMON_ZONES = [
  'UTC', 'America/Phoenix', 'America/Los_Angeles', 'America/Denver', 'America/Chicago',
  'America/New_York', 'Europe/London', 'Europe/Berlin', 'Asia/Tokyo', 'Australia/Sydney',
]

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

function modelsLabel(user: ManagedUser, total: number): string {
  const allowed = user.policy.allowedModels
  if (allowed === null) return 'All models'
  if (allowed.length === 0) return 'No models'
  return `${allowed.length} of ${total}`
}

function StatusBadges({ user }: { user: ManagedUser }) {
  return (
    <span className="flex flex-wrap gap-1">
      {user.isAdmin && <Badge variant="primary">Admin</Badge>}
      {user.removed && <Badge variant="destructive">Removed</Badge>}
      {!user.removed && user.inAccessPolicy === true && !user.hasAccount && <Badge variant="outline">Invited</Badge>}
      {!user.removed && user.inAccessPolicy === false && user.hasAccount && !user.isAdmin && (
        <Badge variant="secondary">Not in Access policy</Badge>
      )}
    </span>
  )
}

/** The User Management tab: add and remove users, set their models and limits, and see alerts. */
export function UserManagementPanel({ admin }: { admin: RpcStub<AdminApi> }) {
  const toasts = useKumoToastManager()
  const [view, setView] = useState<UserManagementView | null>(null)
  const [alerts, setAlerts] = useState<UsageAlert[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [newEmail, setNewEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<ManagedUser | null>(null)
  const [removing, setRemoving] = useState<ManagedUser | null>(null)

  const reload = useCallback(async () => {
    try {
      const [next, nextAlerts] = await Promise.all([admin.getUserManagement(), admin.listUsageAlerts()])
      setView(next)
      setAlerts(nextAlerts)
      setLoadError(null)
    } catch (err) {
      console.error('Failed to load users:', err)
      setLoadError(errorText(err, 'Failed to load users.'))
    }
  }, [admin])

  useEffect(() => { void reload() }, [reload])

  // Run an admin action with `key` marked busy, then re-read the page.
  const act = async (key: string, run: () => Promise<void>, success: string) => {
    setBusy(key)
    try {
      await run()
      toasts.add({ title: success, variant: 'success' })
      await reload()
      return true
    } catch (err) {
      toasts.add({ title: errorText(err, 'That didn’t work.'), variant: 'error' })
      return false
    } finally {
      setBusy(null)
    }
  }

  const zones = useMemo(() => {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone
    return [...new Set([...(view ? [view.timeZone] : []), browser, ...COMMON_ZONES])]
  }, [view])

  if (loadError && !view) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-kumo-danger">{loadError}</p>
        <button onClick={() => void reload()} className="text-kumo-brand mt-2 text-sm underline">Try again</button>
      </div>
    )
  }
  if (!view) {
    return <div className="flex justify-center py-16"><Loader size="lg" /></div>
  }

  const addUser = async () => {
    const email = newEmail.trim()
    if (!email) return
    if (await act('add', () => admin.addManagedUser(email), `${email} can now sign in`)) setNewEmail('')
  }

  const savePolicy = async (user: ManagedUser, policy: UserPolicy) => {
    if (await act(`policy:${user.email}`, () => admin.setUserPolicy(user.email, policy), `Saved ${user.email}`)) {
      setEditing(null)
    }
  }

  const active = view.users.filter((u) => !u.removed)
  const removed = view.users.filter((u) => u.removed)

  return (
    <div className="space-y-6">
      {!view.accessManagementAvailable && (
        <Banner variant="alert">
          Adding and removing users needs the USER_ADMIN_ACCESS_TOKEN secret on the backend Worker.
        </Banner>
      )}
      {!view.analyticsAvailable && (
        <Banner variant="alert">
          Spend and limits need the USER_ADMIN_ANALYTICS_TOKEN secret on the backend Worker. Until
          then limits aren’t enforced.
        </Banner>
      )}
      {view.warnings.map((warning) => <Banner key={warning} variant="default">{warning}</Banner>)}

      <UsageAlertsCard
        alerts={alerts}
        busy={busy === 'ack'}
        onAcknowledge={() => void act('ack', () => admin.acknowledgeUsageAlerts(), 'Alerts marked as seen')}
      />

      <div className="bg-kumo-elevated border border-kumo-line rounded-xl p-5 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <form
            className="flex flex-1 items-end gap-2"
            onSubmit={(e) => { e.preventDefault(); void addUser() }}
          >
            <div className="flex-1">
              <Input
                label="Add a user"
                placeholder="name@example.com"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                disabled={!view.accessManagementAvailable || busy !== null}
              />
            </div>
            <WorkshopButton
              tone="primary"
              type="submit"
              className="!h-9"
              disabled={!view.accessManagementAvailable || busy !== null || newEmail.trim() === ''}
            >
              <UserPlus size={16} /> {busy === 'add' ? 'Adding…' : 'Add'}
            </WorkshopButton>
          </form>
          <div className="sm:w-60">
            <Select<string>
              label="Limits reset in"
              className="w-full"
              value={view.timeZone}
              disabled={busy !== null}
              onValueChange={(zone, { reason }) => {
                if (reason !== 'item-press' || !zone || zone === view.timeZone) return
                void act('zone', () => admin.setUsageTimeZone(zone), `Limits now reset at midnight ${zone}`)
              }}
            >
              {zones.map((zone) => <Select.Option key={zone} value={zone}>{zone}</Select.Option>)}
            </Select>
          </div>
        </div>
        <p className="text-xs text-kumo-subtle">
          Adding someone lets their Google sign-in through Cloudflare Access. Their account appears
          once they sign in, with every model and no limits until you set some.
        </p>
      </div>

      <div className="overflow-x-auto bg-kumo-elevated border border-kumo-line rounded-xl">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-kumo-line text-xs text-kumo-subtle">
              <th className="px-4 py-2 font-medium">User</th>
              <th className="px-4 py-2 font-medium">Models</th>
              <th className="px-4 py-2 font-medium">Today</th>
              <th className="px-4 py-2 font-medium">This month</th>
              <th className="px-4 py-2 font-medium">Last sign-in</th>
              <th className="px-4 py-2" aria-label="Actions" />
            </tr>
          </thead>
          <tbody className="divide-y divide-kumo-line">
            {[...active, ...removed].map((user) => (
              <tr key={user.email} className={user.removed ? 'opacity-60' : ''}>
                <td className="px-4 py-3 align-top">
                  <div className="min-w-0 space-y-1">
                    <p className="truncate font-medium text-kumo-default">{user.name ?? user.email}</p>
                    {user.name && <p className="truncate text-xs text-kumo-subtle">{user.email}</p>}
                    <StatusBadges user={user} />
                  </div>
                </td>
                <td className="px-4 py-3 align-top text-kumo-default">{modelsLabel(user, view.models.length)}</td>
                <td className="px-4 py-3 align-top">
                  <SpendCell label="Daily" spent={user.spend?.todayUsd ?? null} limit={user.policy.dailyLimitUsd} />
                </td>
                <td className="px-4 py-3 align-top">
                  <SpendCell label="Monthly" spent={user.spend?.monthUsd ?? null} limit={user.policy.monthlyLimitUsd} />
                </td>
                <td className="px-4 py-3 align-top text-xs text-kumo-subtle">
                  {user.lastLogin ? formatAgo(new Date(user.lastLogin)) : user.hasAccount ? 'Unknown' : 'Never'}
                </td>
                <td className="px-4 py-3 align-top">
                  <div className="flex justify-end gap-2">
                    {user.removed ? (
                      <WorkshopButton
                        className="!h-8"
                        disabled={!view.accessManagementAvailable || busy !== null}
                        onClick={() => void act(`add:${user.email}`, () => admin.addManagedUser(user.email), `${user.email} can sign in again`)}
                      >
                        Restore
                      </WorkshopButton>
                    ) : (
                      <>
                        <WorkshopButton className="!h-8" disabled={busy !== null} onClick={() => setEditing(user)}>
                          Edit
                        </WorkshopButton>
                        {!user.isAdmin && (
                          <WorkshopButton className="!h-8" disabled={busy !== null} onClick={() => setRemoving(user)}>
                            Remove
                          </WorkshopButton>
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <UserPolicyDialog
        user={editing}
        models={view.models}
        saving={editing !== null && busy === `policy:${editing.email}`}
        onClose={() => setEditing(null)}
        onSave={(policy) => { if (editing) void savePolicy(editing, policy) }}
      />
      <RemoveUserDialog
        user={removing}
        busy={removing !== null && busy === `remove:${removing.email}`}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return
          const ok = await act(`remove:${removing.email}`, () => admin.removeManagedUser(removing.email), `${removing.email} was removed`)
          if (ok) setRemoving(null)
        }}
      />
    </div>
  )
}
