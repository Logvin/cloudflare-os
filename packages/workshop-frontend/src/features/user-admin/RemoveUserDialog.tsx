import { Dialog } from '@cloudflare/kumo'
import type { ManagedUser } from '@gadgets/workshop-shared/api'
import { WorkshopButton } from '../../components/WorkshopControls'

type Props = {
  user: ManagedUser | null
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}

/** Confirm removing a user, saying what happens to their sign-in and what is kept. */
export function RemoveUserDialog({ user, busy, onClose, onConfirm }: Props) {
  return (
    <Dialog.Root open={user !== null} onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <Dialog
        className="!z-[1000] !w-[min(440px,calc(100vw-32px))] overflow-hidden bg-kumo-base p-0 !top-[20%] !-translate-y-0"
        size="sm"
      >
        <div className="border-b border-kumo-line px-5 py-4">
          <Dialog.Title className="text-[15px] leading-5 font-medium text-kumo-default">
            Remove {user?.name ?? user?.email}?
          </Dialog.Title>
          <Dialog.Description className="mt-2 space-y-2 text-[13px] leading-5 text-kumo-subtle">
            <span className="block">
              They’ll be taken out of the Cloudflare Access policy, signed out, and refused by the
              OS right away.
            </span>
            <span className="block">
              Their workspaces and account are kept. Restore them any time to give everything back.
            </span>
          </Dialog.Description>
        </div>
        <div className="flex items-center justify-end gap-2 bg-kumo-base px-5 py-3">
          <WorkshopButton className="!h-9" onClick={onClose} disabled={busy}>Cancel</WorkshopButton>
          <WorkshopButton tone="danger" className="!h-9 min-w-[72px]" onClick={onConfirm} disabled={busy}>
            {busy ? 'Removing…' : 'Remove'}
          </WorkshopButton>
        </div>
      </Dialog>
    </Dialog.Root>
  )
}
