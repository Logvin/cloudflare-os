import { useNavigate } from '@tanstack/react-router'
import { DropdownMenu } from '@cloudflare/kumo'
import { useAuthenticatedApi } from '../AuthContext'
import { useAvatar } from '../useAvatar'
import { MENU_CONTENT, MENU_ITEM, MENU_ITEM_DANGER, MENU_POSITIONER_STYLE } from './menuStyles'
import { useUnseenUsageAlerts } from '../features/user-admin/useUnseenUsageAlerts'

export default function UserMenu() {
  const { authenticatedApi, logout, currentUser, isAdmin } = useAuthenticatedApi()
  const navigate = useNavigate()

  const avatarUrl = useAvatar(authenticatedApi, currentUser?.id)
  const { unseen, recheck } = useUnseenUsageAlerts()

  const initials = currentUser?.name
    ? currentUser.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
    : 'U'

  return (
    <DropdownMenu onOpenChange={(open: boolean) => { if (open) recheck() }}>
      <DropdownMenu.Trigger
        render={
          <button
            className="relative flex h-11 w-11 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-kumo-tint transition-colors hover:bg-kumo-fill md:h-7 md:w-7"
            title="Open profile menu"
            aria-label={unseen > 0 ? `Open profile menu (${unseen} usage alerts)` : 'Open profile menu'}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-xs font-medium text-kumo-strong">{initials}</span>
            )}
            {unseen > 0 && (
              <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full border-2 border-kumo-base bg-kumo-warning" aria-hidden />
            )}
          </button>
        }
      />
      <DropdownMenu.Content className={MENU_CONTENT} style={MENU_POSITIONER_STYLE}>
        <DropdownMenu.Item
          onClick={() => navigate({ to: '/profile' })}
          className={MENU_ITEM}
        >
          Profile
        </DropdownMenu.Item>
        <DropdownMenu.Item
          onClick={() => navigate({ to: '/providers' })}
          className={MENU_ITEM}
        >
          Providers
        </DropdownMenu.Item>
        {isAdmin && (
          <DropdownMenu.Item
            onClick={() => navigate({ to: '/admin' })}
            className={MENU_ITEM}
          >
            Admin
          </DropdownMenu.Item>
        )}
        {isAdmin && (
          <DropdownMenu.Item
            onClick={() => navigate({ to: '/users' })}
            className={MENU_ITEM}
          >
            <span className="flex w-full items-center justify-between gap-3">
              Users
              {unseen > 0 && (
                <span className="rounded-full bg-kumo-warning px-1.5 text-[11px] font-medium leading-4 text-kumo-inverse">
                  {unseen}
                </span>
              )}
            </span>
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Separator />
        <DropdownMenu.Item
          variant="danger"
          onClick={logout}
          className={MENU_ITEM_DANGER}
        >
          Sign out
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  )
}
