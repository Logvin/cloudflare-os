import { useNavigate, useSearch } from '@tanstack/react-router'
import { Loader, Tabs } from '@cloudflare/kumo'
import { ShieldWarning } from '@phosphor-icons/react'
import { useDocumentTitle } from './useDocumentTitle'
import { useAdminApi } from './features/user-admin/useAdminApi'
import { UserManagementPanel } from './features/user-admin/UserManagementPanel'
import { ReportingPanel } from './features/user-admin/ReportingPanel'
import { isUsersTab, type UsersTab } from './usersTab'

/**
 * The Users page, for deployment admins: who may sign in, which models each person may use and how
 * much they may spend (User Management), and how much the deployment is used (Reporting, from AI
 * Gateway). The menu shows it to admins only; the server refuses everyone else regardless.
 */
export default function UsersPage() {
  useDocumentTitle('Users')
  const admin = useAdminApi()
  const navigate = useNavigate()
  const { tab } = useSearch({ from: '/users' })
  const activeTab: UsersTab = tab ?? 'management'

  if (admin.status === 'denied') {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16 text-center">
        <ShieldWarning size={32} className="mx-auto text-kumo-subtle mb-3" />
        <p className="text-sm text-kumo-default">You don't have access to this page.</p>
      </div>
    )
  }

  if (admin.status === 'loading') {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[60vh]">
        <Loader size="lg" />
      </div>
    )
  }

  if (admin.status === 'error') {
    return (
      <div className="mx-auto w-full max-w-[1040px] px-4 sm:px-8 py-16 text-center">
        <p className="text-sm text-kumo-danger">Something went wrong loading the Users page.</p>
        <button onClick={() => window.location.reload()} className="text-kumo-brand mt-2 text-sm underline">
          Try again
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 sm:px-8 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-kumo-default">Users</h1>
        <p className="text-sm text-kumo-subtle mt-1">
          Who can sign in, which models they can use, what they can spend, and how much the OS is used.
        </p>
      </div>

      <Tabs
        variant="underline"
        value={activeTab}
        onValueChange={(next: string) => {
          if (isUsersTab(next)) void navigate({ to: '/users', search: { tab: next }, replace: true })
        }}
        tabs={[
          { value: 'management', label: 'User Management' },
          { value: 'reporting', label: 'Reporting' },
        ]}
      />

      {activeTab === 'management' && <UserManagementPanel admin={admin.api} />}
      {activeTab === 'reporting' && <ReportingPanel admin={admin.api} />}
    </div>
  )
}
