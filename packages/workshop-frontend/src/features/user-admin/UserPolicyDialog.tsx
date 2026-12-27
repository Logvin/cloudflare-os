import { useEffect, useState } from 'react'
import { Checkbox, Dialog, Input, Switch } from '@cloudflare/kumo'
import { X } from '@phosphor-icons/react'
import {
  MAX_USER_SPEND_LIMIT_USD, type ManagedModel, type ManagedUser, type UserPolicy,
} from '@gadgets/workshop-shared/api'
import { WorkshopButton, WorkshopIconButton } from '../../components/WorkshopControls'

type Props = {
  user: ManagedUser | null
  models: ManagedModel[]
  saving: boolean
  onClose: () => void
  onSave: (policy: UserPolicy) => void
}

// A limit as typed: blank is no limit; otherwise dollars, or an error to show.
function parseLimit(text: string): { value: number | null } | { error: string } {
  const trimmed = text.trim().replace(/^\$/, '')
  if (trimmed === '') return { value: null }
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0) return { error: 'Enter a dollar amount, or leave blank for no limit.' }
  if (value > MAX_USER_SPEND_LIMIT_USD) return { error: `At most $${MAX_USER_SPEND_LIMIT_USD.toLocaleString('en-US')}.` }
  return { value }
}

const limitText = (value: number | null) => (value === null ? '' : String(value))

/** Edit one user's model access and spend limits. */
export function UserPolicyDialog({ user, models, saving, onClose, onSave }: Props) {
  const [allModels, setAllModels] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [daily, setDaily] = useState('')
  const [monthly, setMonthly] = useState('')

  // Start from the user's policy each time the dialog opens for someone.
  // Reset the form when a different user's dialog opens, not on every refresh of the list.
  const userKey = user?.email ?? null
  useEffect(() => {
    if (!user) return
    setAllModels(user.policy.allowedModels === null)
    setSelected(new Set(user.policy.allowedModels ?? models.map((m) => m.id)))
    setDaily(limitText(user.policy.dailyLimitUsd))
    setMonthly(limitText(user.policy.monthlyLimitUsd))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the user's identity on purpose
  }, [userKey])

  const dailyParsed = parseLimit(daily)
  const monthlyParsed = parseLimit(monthly)
  const invalid = 'error' in dailyParsed || 'error' in monthlyParsed
  const noModels = !allModels && selected.size === 0

  const toggle = (id: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const save = () => {
    if ('error' in dailyParsed || 'error' in monthlyParsed) return
    onSave({
      // Kept in the deployment's model order.
      allowedModels: allModels ? null : models.map((m) => m.id).filter((id) => selected.has(id)),
      dailyLimitUsd: dailyParsed.value,
      monthlyLimitUsd: monthlyParsed.value,
    })
  }

  return (
    <Dialog.Root open={user !== null} onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <Dialog
        className="responsive-dialog !z-[1000] !top-[clamp(24px,8vh,72px)] !-translate-y-0 !flex !max-h-[calc(100vh-clamp(24px,8vh,72px)-24px)] !w-[min(560px,calc(100vw-32px))] flex-col overflow-hidden bg-kumo-base p-0"
        size="lg"
      >
        <div className="flex items-start justify-between gap-4 border-b border-kumo-line px-5 py-4">
          <div className="min-w-0">
            <Dialog.Title className="text-[15px] leading-5 font-medium text-kumo-default">
              Access & limits
            </Dialog.Title>
            <Dialog.Description className="mt-1 truncate text-[12px] leading-4 text-kumo-subtle">
              {user?.name ? `${user.name} · ${user.email}` : user?.email}
            </Dialog.Description>
          </div>
          <Dialog.Close
            render={(props) => (
              <WorkshopIconButton {...props} className="!h-7 !w-7" disabled={saving} aria-label="Close">
                <X size={16} />
              </WorkshopIconButton>
            )}
          />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-medium text-kumo-default">Models</h3>
                <p className="text-xs text-kumo-subtle">
                  {allModels
                    ? 'Every model the deployment offers, including ones you add later.'
                    : 'Only the models checked below. Their model picker hides the rest.'}
                </p>
              </div>
              <Switch
                label="All models"
                checked={allModels}
                onCheckedChange={(on: boolean) => setAllModels(on)}
                disabled={saving}
              />
            </div>
            {!allModels && (
              <div className="grid gap-2 sm:grid-cols-2 rounded-lg border border-kumo-line p-3">
                {models.map((model) => (
                  <Checkbox
                    key={model.id}
                    label={(
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[13px] text-kumo-default">{model.name}</span>
                        <span className="truncate text-[11px] text-kumo-subtle">{model.provider}</span>
                      </span>
                    )}
                    checked={selected.has(model.id)}
                    onCheckedChange={(checked) => toggle(model.id, checked === true)}
                    disabled={saving}
                  />
                ))}
                {models.length === 0 && (
                  <p className="text-xs text-kumo-subtle">This deployment offers no gateway models.</p>
                )}
              </div>
            )}
            {noModels && (
              <p className="text-xs text-kumo-warning">With no models checked, this user can't chat at all.</p>
            )}
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-medium text-kumo-default">Spend limits</h3>
              <p className="text-xs text-kumo-subtle">
                In US dollars, as AI Gateway prices each request. You get an alert at 80%, and new
                chat turns are refused at 100% until the period resets. Leave blank for no limit.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Daily limit"
                placeholder="No limit"
                inputMode="decimal"
                value={daily}
                onChange={(e) => setDaily(e.target.value)}
                disabled={saving}
                error={'error' in dailyParsed ? dailyParsed.error : undefined}
              />
              <Input
                label="Monthly limit"
                placeholder="No limit"
                inputMode="decimal"
                value={monthly}
                onChange={(e) => setMonthly(e.target.value)}
                disabled={saving}
                error={'error' in monthlyParsed ? monthlyParsed.error : undefined}
              />
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-kumo-line bg-kumo-base px-5 py-3">
          <WorkshopButton className="!h-9" onClick={onClose} disabled={saving}>Cancel</WorkshopButton>
          <WorkshopButton tone="primary" className="!h-9 min-w-[72px]" onClick={save} disabled={saving || invalid}>
            {saving ? 'Saving…' : 'Save'}
          </WorkshopButton>
        </div>
      </Dialog>
    </Dialog.Root>
  )
}
